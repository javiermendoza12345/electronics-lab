import { emptyChannel, sliceChannel, transitions, type Annotation, type LogicTrace } from '@elab/arduino';
import { formatEngineering } from '@elab/component-sdk';
import { useEffect, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { t } from '../../app/i18n';
import { annotationText, pulseAt, type DecoderSettings } from './analysis/logic';

const LABEL_W = 52;
const AXIS_H = 18;
const ROW_H = 26;
const BUS_H = 20;
const DIVISIONS = 10;
const COLORS = ['#facc15', '#22d3ee', '#4ade80', '#fb923c', '#f472b6', '#a78bfa', '#38bdf8', '#e2e8f0'] as const;
const BOX: Readonly<Record<Annotation['kind'], string>> = { start: '#16a34a', stop: '#dc2626', address: '#7c3aed', data: '#1d4ed8', error: '#b91c1c' };

export interface LogicScreenProps {
  readonly trace: LogicTrace;
  /** Cambia cuando la captura crece: la captura en sí es siempre el mismo objeto. */
  readonly version: number;
  readonly channels: readonly string[];
  readonly start: number;
  readonly span: number;
  readonly annotations: readonly Annotation[];
  readonly protocol: DecoderSettings['protocol'];
  /** Desplaza la ventana (s) o cambia su duración un paso (+1, −1). */
  readonly onPan: (seconds: number) => void;
  readonly onZoom: (step: 1 | -1) => void;
}

function drawAxis(ctx: CanvasRenderingContext2D, p: LogicScreenProps, width: number, height: number): void {
  const plot = width - LABEL_W;
  ctx.strokeStyle = '#1e293b';
  ctx.fillStyle = '#94a3b8';
  for (let i = 0; i <= DIVISIONS; i++) {
    const x = Math.round(LABEL_W + (i * plot) / DIVISIONS) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, AXIS_H - 4);
    ctx.lineTo(x, height);
    ctx.stroke();
    // Tiempos desde el comienzo de la ventana: caben y se leen mejor que los absolutos.
    if (i % 2 === 0 && i < DIVISIONS) ctx.fillText(formatEngineering((i * p.span) / DIVISIONS, 's', 3), x + 3, 11);
  }
}

function drawChannel(ctx: CanvasRenderingContext2D, p: LogicScreenProps, index: number, width: number): void {
  const pin = p.channels[index] ?? '';
  const top = AXIS_H + index * ROW_H;
  const color = COLORS[index % COLORS.length] ?? '#e2e8f0';
  ctx.fillStyle = color;
  ctx.fillText(pin, 6, top + ROW_H / 2 + 4);
  const channel = sliceChannel(p.trace.channels.get(pin) ?? emptyChannel(), p.start, Math.min(p.start + p.span, p.trace.end));
  const first = channel.times[0];
  if (first === undefined) return;
  const x = (time: number): number => LABEL_W + ((time - p.start) / p.span) * (width - LABEL_W);
  const y = (high: boolean): number => top + (high ? 5 : ROW_H - 5);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  let high = channel.levels[0] === 1;
  ctx.moveTo(x(first), y(high));
  for (const e of transitions(channel)) {
    ctx.lineTo(x(e.time), y(high));
    high = e.high;
    ctx.lineTo(x(e.time), y(high));
  }
  ctx.lineTo(x(Math.min(p.start + p.span, Math.max(p.trace.end, first))), y(high));
  ctx.stroke();
}

function drawAnnotation(ctx: CanvasRenderingContext2D, p: LogicScreenProps, a: Annotation, width: number): void {
  const plot = width - LABEL_W;
  const top = AXIS_H + p.channels.length * ROW_H + a.row * BUS_H + 2;
  const x0 = Math.max(LABEL_W, LABEL_W + ((a.start - p.start) / p.span) * plot);
  const x1 = Math.min(width, LABEL_W + ((a.end - p.start) / p.span) * plot);
  const w = Math.max(a.start === a.end ? 2 : 1, x1 - x0 - 1);
  ctx.fillStyle = BOX[a.kind];
  ctx.fillRect(x0, top, w, BUS_H - 4);
  const label = annotationText(a, p.protocol);
  if (w > 7 * label.length + 2) {
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x0 + (w - 6.6 * label.length) / 2, top + 12);
  }
}

/** Pantalla del analizador: un canal por fila, las tramas decodificadas debajo y las medidas del cursor. */
export function LogicScreen(props: LogicScreenProps) {
  const { trace, version, channels, start, span, annotations, protocol, onPan, onZoom } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(600);
  const [cursor, setCursor] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const drag = useRef<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(240, Math.floor(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = protocol === 'none' ? 0 : protocol === 'spi' ? 2 : 1;
  const height = AXIS_H + Math.max(1, channels.length) * ROW_H + rows * BUS_H + 4;

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, height);
    ctx.font = '11px ui-monospace, monospace';
    const view: LogicScreenProps = { trace, version, channels, start, span, annotations, protocol, onPan, onZoom };
    drawAxis(ctx, view, width, height);
    channels.forEach((_, i) => drawChannel(ctx, view, i, width));
    for (const a of annotations) drawAnnotation(ctx, view, a, width);
    if (rows > 0) {
      ctx.fillStyle = '#94a3b8';
      const names = protocol === 'spi' ? ['MOSI', 'MISO'] : [protocol.toUpperCase()];
      names.forEach((name, i) => ctx.fillText(name, 6, AXIS_H + channels.length * ROW_H + i * BUS_H + 14));
    }
    if (cursor) {
      ctx.strokeStyle = '#f8fafc';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cursor.x + 0.5, AXIS_H);
      ctx.lineTo(cursor.x + 0.5, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [trace, version, channels, start, span, annotations, protocol, onPan, onZoom, width, height, rows, cursor]);

  const at = cursor ? start + ((cursor.x - LABEL_W) / (width - LABEL_W)) * span : null;
  const pin = cursor ? channels[Math.floor((cursor.y - AXIS_H) / ROW_H)] : undefined;
  const channel = pin === undefined ? undefined : trace.channels.get(pin);
  const pulse = at !== null && channel ? pulseAt(channel, at) : null;

  const move = (e: MouseEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - box.left;
    if (drag.current !== null && e.buttons === 1) onPan(((drag.current - x) / (width - LABEL_W)) * span);
    drag.current = e.buttons === 1 ? x : null;
    setCursor(x < LABEL_W ? null : { x: Math.round(x), y: e.clientY - box.top });
  };
  const wheel = (e: WheelEvent<HTMLCanvasElement>) => {
    if (e.deltaY !== 0) onZoom(e.deltaY > 0 ? 1 : -1);
  };

  return (
    <div ref={wrap} className="min-w-0">
      <canvas
        ref={canvas}
        style={{ width, height }}
        className="block cursor-crosshair rounded bg-console"
        aria-label={t('Pantalla del analizador lógico')}
        onMouseMove={move}
        onMouseLeave={() => setCursor(null)}
        onWheel={wheel}
      />
      <p className="h-4 font-mono text-[11px] text-slate-500">
        {at === null ? t('Rueda: ampliar o reducir. Arrastrar: moverse por la captura.') : `t = ${formatEngineering(at, 's', 6)}`}
        {pulse ? ` · ${pin}: ${t('pulso de {0}', { 0: formatEngineering(pulse.width, 's', 4) })}` : ''}
        {pulse?.period ? ` · ${formatEngineering(1 / pulse.period, 'Hz', 4)} · ${t('{0} % del periodo', { 0: Math.round((pulse.width / pulse.period) * 100) })}` : ''}
      </p>
    </div>
  );
}
