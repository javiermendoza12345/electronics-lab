import { formatEngineering } from '@elab/component-sdk';
import { L0, L1, LX, busValue, valueAt, type DigitalSignal, type Logic, type Wave } from '@elab/digital';
import { useEffect, useRef, useState } from 'react';
import { niceTicks } from './Plot';

export interface TimingDiagramProps {
  readonly signals: readonly DigitalSignal[];
  readonly waves: Readonly<Record<string, Wave>>;
  /** Fin del cronograma, en ns. */
  readonly stop: number;
  readonly label: string;
}

const ROW = 30;
const PAD = { left: 70, right: 12, top: 6, bottom: 24 };
const COLORS = { line: '#047857', unknown: '#dc2626', z: '#7c3aed', grid: '#e2e8f0', text: '#334155', bus: '#2563eb' };

/** Instantes de cambio de una señal (de un bit o de cualquiera de los bits de un bus). */
export function changes(signal: DigitalSignal, waves: Readonly<Record<string, Wave>>): number[] {
  const set = new Set<number>([0]);
  for (const net of signal.nets) if (net) for (const t of waves[net]?.t ?? []) set.add(t);
  return [...set].sort((a, b) => a - b);
}

export function busText(signal: DigitalSignal, waves: Readonly<Record<string, Wave>>, t: number): string {
  const v = busValue(signal.nets.map((n) => (n ? valueAt(waves[n], t) : LX)));
  return v === null ? 'X' : v.toString(16).toUpperCase();
}

/** Valor de una señal en el instante t: dígito hexadecimal de un bus o valor de un bit. */
function signalText(s: DigitalSignal, waves: Readonly<Record<string, Wave>>, t: number): string {
  if (s.bus) return busText(s, waves, t);
  const net = s.nets[0];
  return bitText(net ? valueAt(waves[net], t) : LX);
}

function bitText(v: Logic): string {
  if (v === L0) return '0';
  if (v === L1) return '1';
  return v === LX ? 'X' : 'Z';
}

/** Cronograma: una fila por señal; los buses se dibujan como cajas con su valor hexadecimal. */
export function TimingDiagram({ signals, waves, stop, label }: TimingDiagramProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  const height = PAD.top + PAD.bottom + ROW * Math.max(1, signals.length);
  const span = Math.max(1, stop);
  const fx = (t: number): number => PAD.left + (Math.min(t, span) / span) * (width - PAD.left - PAD.right);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(240, e.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';

    ctx.strokeStyle = COLORS.grid;
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    for (const t of niceTicks(0, span / 1e9)) {
      const px = fx(t * 1e9);
      ctx.beginPath();
      ctx.moveTo(px, PAD.top);
      ctx.lineTo(px, height - PAD.bottom);
      ctx.stroke();
      ctx.fillText(formatEngineering(t, 's', 3), px, height - 8);
    }

    signals.forEach((s, row) => {
      const top = PAD.top + row * ROW + 6;
      const bottom = top + ROW - 12;
      ctx.fillStyle = COLORS.text;
      ctx.textAlign = 'right';
      ctx.fillText(s.label, PAD.left - 8, (top + bottom) / 2 + 4);
      const times = changes(s, waves);
      for (let i = 0; i < times.length; i++) {
        const t = times[i] ?? 0;
        const next = times[i + 1] ?? span;
        if (t > span) break;
        if (s.bus) drawBus(ctx, fx(t), fx(next), top, bottom, busText(s, waves, t));
        else drawBit(ctx, fx(t), fx(next), top, bottom, s.nets[0] ? valueAt(waves[s.nets[0]], t) : LX, i > 0);
      }
    });

    if (hover !== null) {
      ctx.strokeStyle = '#334155';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(fx(hover), PAD.top);
      ctx.lineTo(fx(hover), height - PAD.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  const readout = hover === null ? null : signals.map((s) => ({ label: s.label, text: signalText(s, waves, hover) }));

  return (
    <div ref={wrap} className="paper relative w-full rounded-md bg-surface" aria-label={label} role="img">
      <canvas
        ref={canvas}
        style={{ width, height }}
        onMouseMove={(e) => {
          const px = e.nativeEvent.offsetX;
          setHover(px >= PAD.left && px <= width - PAD.right ? ((px - PAD.left) / (width - PAD.left - PAD.right)) * span : null);
        }}
        onMouseLeave={() => setHover(null)}
      />
      {readout ? (
        <div className="pointer-events-none absolute right-3 top-1 rounded bg-surface/95 px-2 py-1 font-mono text-[11px] shadow">
          <div className="text-slate-500">{formatEngineering((hover ?? 0) / 1e9, 's', 5)}</div>
          {readout.map((r) => (
            <div key={r.label}>
              {r.label}: {r.text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function drawBit(ctx: CanvasRenderingContext2D, x0: number, x1: number, top: number, bottom: number, v: Logic, edge: boolean): void {
  const mid = (top + bottom) / 2;
  if (v === L0 || v === L1) {
    const y = v === L1 ? top : bottom;
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (edge) {
      ctx.moveTo(x0, top);
      ctx.lineTo(x0, bottom);
    }
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
    return;
  }
  // X: banda roja; Z: línea a media altura.
  if (v === LX) {
    ctx.fillStyle = 'rgba(220,38,38,0.18)';
    ctx.fillRect(x0, top, Math.max(1, x1 - x0), bottom - top);
    ctx.strokeStyle = COLORS.unknown;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, top, Math.max(1, x1 - x0), bottom - top);
    return;
  }
  ctx.strokeStyle = COLORS.z;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0, mid);
  ctx.lineTo(x1, mid);
  ctx.stroke();
}

function drawBus(ctx: CanvasRenderingContext2D, x0: number, x1: number, top: number, bottom: number, text: string): void {
  const mid = (top + bottom) / 2;
  const slant = Math.min(3, (x1 - x0) / 2);
  ctx.strokeStyle = text === 'X' ? COLORS.unknown : COLORS.bus;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0, mid);
  ctx.lineTo(x0 + slant, top);
  ctx.lineTo(x1 - slant, top);
  ctx.lineTo(x1, mid);
  ctx.lineTo(x1 - slant, bottom);
  ctx.lineTo(x0 + slant, bottom);
  ctx.closePath();
  ctx.stroke();
  if (x1 - x0 > 14) {
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = 'center';
    ctx.fillText(text, (x0 + x1) / 2, mid + 4);
  }
}
