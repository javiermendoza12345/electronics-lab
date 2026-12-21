import { interpolate, measure } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { Crosshair, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { SimulationOutput } from '../../../stores/editor-store';
import { signalValues, type Signal } from '../../../stores/simulation';
import { ListenButton } from './ListenButton';
import { DIVS_X, DIVS_Y, TIME_STEPS, TRIGGER_DIV, VOLT_STEPS, autoSettings, columns, findSweep, type ChannelSettings, type ScopeSettings } from './scope';
import { t } from '../../../app/i18n';

const EMPTY = new Float64Array();

/** Colores clásicos de los canales: amarillo y cian sobre pantalla oscura. */
export const CHANNEL_COLORS = ['#facc15', '#22d3ee'] as const;
const HEIGHT = 280;

interface Props {
  readonly output: SimulationOutput;
  readonly signals: readonly Signal[];
  /** Señales de los canales al abrir el osciloscopio. */
  readonly initial: readonly [string | null, string | null];
}

/**
 * Osciloscopio virtual sobre el resultado del transitorio: dos canales con V/div y
 * posición, base de tiempos, disparo por nivel y flanco, medidas automáticas y dos
 * cursores (clic: cursor A; Mayús + clic: cursor B).
 */
export function ScopeView({ output, signals, initial }: Props) {
  const axis = output.result.axis ?? EMPTY;
  const valuesOf = (id: string | null): Float64Array | undefined => (id ? signalValues(output.circuit, output.result, id) : undefined);
  const [settings, setSettings] = useState<ScopeSettings>(() => autoSettings(axis, initial.map(valuesOf), initial));
  const [cursors, setCursors] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });

  const ch = settings.channels;
  const data = ch.map((c) => valuesOf(c.signal));
  const trigData = data[settings.trigger.channel];
  const sweep = useMemo(() => findSweep(axis, trigData, settings), [axis, trigData, settings]);
  const span = settings.timePerDiv * DIVS_X;

  const setChannel = (i: 0 | 1, patch: Partial<ChannelSettings>) => {
    const next = [...ch] as [ChannelSettings, ChannelSettings];
    next[i] = { ...next[i], ...patch };
    setSettings({ ...settings, channels: next });
  };
  const auto = () => setSettings(autoSettings(axis, ch.map((c) => valuesOf(c.signal)), [ch[0].signal, ch[1].signal]));
  const labelOf = (id: string | null): string => signals.find((s) => s.id === id)?.label ?? '—';
  const unitOf = (id: string | null): string => signals.find((s) => s.id === id)?.unit ?? 'V';

  return (
    <div className="flex flex-col gap-2 lg:flex-row" data-testid="scope">
      <div className="min-w-0 flex-1">
        <ScopeScreen axis={axis} data={data} settings={settings} start={sweep.start} waiting={sweep.waiting} triggered={sweep.triggerAt !== null} cursors={cursors} onCursor={setCursors} />
        <p className="mt-1 text-[11px] text-slate-500">
          <Crosshair size={11} className="mr-0.5 inline" /> {t('Clic: cursor A · Mayús + clic: cursor B.')}{' '}
          {cursors.a !== null || cursors.b !== null ? (
            <button type="button" className="underline" onClick={() => setCursors({ a: null, b: null })}>
              {t('Quitar cursores')}
            </button>
          ) : null}
        </p>
      </div>
      <div className="w-full shrink-0 space-y-2 text-xs lg:w-72">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-secondary px-2 py-1 text-xs" onClick={auto} title={t('Ajustar escalas y disparo a las señales')}>
            <Wand2 size={13} /> {t('Autoajuste')}
          </button>
          <label className="flex items-center gap-1">
            {t('Tiempo/div')}
            <ScaleSelect steps={TIME_STEPS} value={settings.timePerDiv} unit="s" label={t('Base de tiempos')} onChange={(timePerDiv) => setSettings({ ...settings, timePerDiv })} />
          </label>
        </div>
        {([0, 1] as const).map((i) => (
          <fieldset key={i} className="rounded border border-slate-200 px-2 py-1">
            <legend className="px-1 font-semibold" style={{ color: i === 0 ? '#a16207' : '#0e7490' }}>
              {t('CH')}{i + 1}
            </legend>
            <div className="flex flex-wrap items-center gap-1.5">
              <select aria-label={t('Señal del canal {0}', { 0: i + 1 })} value={ch[i].signal ?? ''} onChange={(e) => setChannel(i, { signal: e.target.value || null })} className="min-w-0 max-w-36 rounded border border-slate-300 bg-surface px-1 py-0.5">
                <option value="">{t('Apagado')}</option>
                {signals.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <ScaleSelect steps={VOLT_STEPS} value={ch[i].voltsPerDiv} unit={`${unitOf(ch[i].signal)}/div`} label={t('Escala del canal {0}', { 0: i + 1 })} onChange={(voltsPerDiv) => setChannel(i, { voltsPerDiv })} />
              <label className="flex items-center gap-0.5" title={t('Posición vertical del cero (divisiones)')}>
                <span>{t('Pos')}</span>
                <input type="number" step={0.5} value={ch[i].position} onChange={(e) => setChannel(i, { position: Number(e.target.value) || 0 })} className="w-12 rounded border border-slate-300 bg-surface px-1 py-0.5" aria-label={t('Posición del canal {0}', { 0: i + 1 })} />
              </label>
              {ch[i].signal && data[i] ? <ListenButton id={`scope:${ch[i].signal}`} axis={axis} values={data[i]} label={labelOf(ch[i].signal)} compact /> : null}
            </div>
            {data[i] ? <ChannelMeasures axis={axis} values={data[i]} start={sweep.start} span={span} unit={unitOf(ch[i].signal)} /> : null}
          </fieldset>
        ))}
        <fieldset className="rounded border border-slate-200 px-2 py-1">
          <legend className="px-1 font-semibold">{t('Disparo')}</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            <select aria-label={t('Canal de disparo')} value={settings.trigger.channel} onChange={(e) => setSettings({ ...settings, trigger: { ...settings.trigger, channel: e.target.value === '1' ? 1 : 0 } })} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
              <option value={0}>{t('CH1')}</option>
              <option value={1}>{t('CH2')}</option>
            </select>
            <select aria-label={t('Flanco de disparo')} value={settings.trigger.edge} onChange={(e) => setSettings({ ...settings, trigger: { ...settings.trigger, edge: e.target.value === 'falling' ? 'falling' : 'rising' } })} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
              <option value="rising">{t('↑ Subida')}</option>
              <option value="falling">{t('↓ Bajada')}</option>
            </select>
            <label className="flex items-center gap-0.5">
              <span>{t('Nivel')}</span>
              <input type="number" step="any" value={settings.trigger.level} onChange={(e) => setSettings({ ...settings, trigger: { ...settings.trigger, level: Number(e.target.value) || 0 } })} className="w-16 rounded border border-slate-300 bg-surface px-1 py-0.5" aria-label={t('Nivel de disparo')} />
            </label>
            <select aria-label={t('Modo de disparo')} value={settings.trigger.mode} onChange={(e) => setSettings({ ...settings, trigger: { ...settings.trigger, mode: e.target.value === 'normal' ? 'normal' : 'auto' } })} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
              <option value="auto">{t('Auto')}</option>
              <option value="normal">{t('Normal')}</option>
            </select>
          </div>
        </fieldset>
        <CursorReadout axis={axis} data={data} channels={ch} units={[unitOf(ch[0].signal), unitOf(ch[1].signal)]} cursors={cursors} start={sweep.start} />
      </div>
    </div>
  );
}

function ScaleSelect({ steps, value, unit, label, onChange }: { readonly steps: readonly number[]; readonly value: number; readonly unit: string; readonly label: string; readonly onChange: (v: number) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
      {steps.map((s) => (
        <option key={s} value={s}>
          {formatEngineering(s, unit, 3)}
        </option>
      ))}
    </select>
  );
}

function ChannelMeasures({ axis, values, start, span, unit }: { readonly axis: Float64Array; readonly values: Float64Array; readonly start: number; readonly span: number; readonly unit: string }) {
  const m = measure(axis, values, start, start + span);
  const f = (v: number, u = unit) => (Number.isFinite(v) ? formatEngineering(v, u, 3) : '—');
  return (
    <dl className="mt-1 grid grid-cols-4 gap-x-1 font-mono text-[11px]" data-scope-measures>
      <dt className="text-slate-500">{t('Vpp')}</dt>
      <dd>{f(m.peakToPeak)}</dd>
      <dt className="text-slate-500">{t('Media')}</dt>
      <dd>{f(m.mean)}</dd>
      <dt className="text-slate-500">{t('RMS~')}</dt>
      <dd>{f(m.acRms)}</dd>
      <dt className="text-slate-500">{t('Frec.')}</dt>
      <dd data-scope-frequency>{f(m.frequency, 'Hz')}</dd>
    </dl>
  );
}

function CursorReadout({ axis, data, channels, units, cursors, start }: { readonly axis: Float64Array; readonly data: readonly (Float64Array | undefined)[]; readonly channels: readonly ChannelSettings[]; readonly units: readonly string[]; readonly cursors: { a: number | null; b: number | null }; readonly start: number }) {
  if (cursors.a === null && cursors.b === null) return null;
  const at = (offset: number | null, i: number): string => {
    const v = data[i];
    if (offset === null || !v || !channels[i]?.signal) return '—';
    return formatEngineering(interpolate(axis, v, start + offset), units[i] ?? 'V', 4);
  };
  const dt = cursors.a !== null && cursors.b !== null ? Math.abs(cursors.b - cursors.a) : null;
  return (
    <table className="w-full font-mono text-[11px]" aria-label={t('Lecturas de los cursores')}>
      <thead>
        <tr className="text-slate-500">
          <th className="text-left font-normal" />
          <th className="text-right font-normal">A</th>
          <th className="text-right font-normal">B</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="text-slate-500">t</td>
          <td className="text-right">{cursors.a === null ? '—' : formatEngineering(cursors.a, 's', 4)}</td>
          <td className="text-right">{cursors.b === null ? '—' : formatEngineering(cursors.b, 's', 4)}</td>
        </tr>
        {[0, 1].map((i) => (
          <tr key={i}>
            <td style={{ color: i === 0 ? '#a16207' : '#0e7490' }}>{t('CH')}{i + 1}</td>
            <td className="text-right">{at(cursors.a, i)}</td>
            <td className="text-right">{at(cursors.b, i)}</td>
          </tr>
        ))}
        {dt !== null ? (
          <tr>
            <td className="text-slate-500">Δt</td>
            <td className="text-right" data-cursor-dt>
              {formatEngineering(dt, 's', 4)}
            </td>
            <td className="text-right">{dt > 0 ? formatEngineering(1 / dt, 'Hz', 4) : '—'}</td>
          </tr>
        ) : null}
      </tbody>
    </table>
  );
}

interface ScreenProps {
  readonly axis: Float64Array;
  readonly data: readonly (Float64Array | undefined)[];
  readonly settings: ScopeSettings;
  readonly start: number;
  readonly waiting: boolean;
  readonly triggered: boolean;
  readonly cursors: { a: number | null; b: number | null };
  readonly onCursor: (c: { a: number | null; b: number | null }) => void;
}

/** Pantalla del osciloscopio en canvas: retícula de 10 × 8, trazas, disparo y cursores. */
function ScopeScreen({ axis, data, settings, start, waiting, triggered, cursors, onCursor }: ScreenProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(560);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(240, Math.floor(e.contentRect.width)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const span = settings.timePerDiv * DIVS_X;

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(HEIGHT * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, width, HEIGHT);
    const dx = width / DIVS_X;
    const dy = HEIGHT / DIVS_Y;
    // Retícula con marcas finas en los ejes centrales.
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 1;
    for (let i = 1; i < DIVS_X; i++) line(ctx, i * dx, 0, i * dx, HEIGHT);
    for (let j = 1; j < DIVS_Y; j++) line(ctx, 0, j * dy, width, j * dy);
    ctx.strokeStyle = '#335a85';
    for (let k = 0; k < DIVS_X * 5; k++) line(ctx, (k * dx) / 5, HEIGHT / 2 - 3, (k * dx) / 5, HEIGHT / 2 + 3);
    for (let k = 0; k < DIVS_Y * 5; k++) line(ctx, width / 2 - 3, (k * dy) / 5, width / 2 + 3, (k * dy) / 5);
    ctx.font = '11px ui-monospace, monospace';
    if (waiting) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(t('Esperando disparo…'), 10, 18);
      return;
    }
    // Trazas.
    data.forEach((values, i) => {
      const chs = settings.channels[i];
      if (!values || !chs?.signal) return;
      const { min, max } = columns(axis, values, start, span, Math.round(width));
      const yOf = (v: number) => HEIGHT / 2 - (v / chs.voltsPerDiv + chs.position) * dy;
      ctx.strokeStyle = CHANNEL_COLORS[i] ?? '#fff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      let prev = 0;
      for (let x = 0; x < min.length; x++) {
        const lo = min[x] ?? Number.NaN;
        const hi = max[x] ?? Number.NaN;
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
          started = false;
          continue;
        }
        // Primero el extremo más cercano al punto anterior: así una rampa no deja dientes.
        const [p, q] = Math.abs(prev - lo) <= Math.abs(prev - hi) ? [lo, hi] : [hi, lo];
        if (started) ctx.lineTo(x + 0.5, yOf(p));
        else ctx.moveTo(x + 0.5, yOf(p));
        if (hi !== lo) ctx.lineTo(x + 0.5, yOf(q));
        prev = q;
        started = true;
      }
      ctx.stroke();
      // Marca del cero del canal en el borde izquierdo.
      ctx.fillStyle = CHANNEL_COLORS[i] ?? '#fff';
      const y0 = yOf(0);
      ctx.beginPath();
      ctx.moveTo(0, y0 - 5);
      ctx.lineTo(7, y0);
      ctx.lineTo(0, y0 + 5);
      ctx.fill();
      ctx.fillText(t('CH{0} {1}/div', { 0: i + 1, 1: formatEngineering(chs.voltsPerDiv, 'V', 3) }), 10 + i * 130, HEIGHT - 8);
    });
    // Disparo: posición en el tiempo (arriba) y nivel (derecha).
    const trig = settings.channels[settings.trigger.channel];
    ctx.fillStyle = '#f97316';
    const tx = TRIGGER_DIV * dx;
    ctx.beginPath();
    ctx.moveTo(tx - 5, 0);
    ctx.lineTo(tx + 5, 0);
    ctx.lineTo(tx, 7);
    ctx.fill();
    if (trig?.signal) {
      const ly = HEIGHT / 2 - (settings.trigger.level / trig.voltsPerDiv + trig.position) * dy;
      ctx.beginPath();
      ctx.moveTo(width, ly - 5);
      ctx.lineTo(width - 7, ly);
      ctx.lineTo(width, ly + 5);
      ctx.fill();
    }
    ctx.fillStyle = triggered ? '#4ade80' : '#f59e0b';
    ctx.textAlign = 'right';
    ctx.fillText(t('{0}/div  {1}', { 0: formatEngineering(settings.timePerDiv, 's', 3), 1: triggered ? 'Trig ✓' : 'Sin disparo' }), width - 10, 16);
    ctx.textAlign = 'left';
    // Cursores.
    (['a', 'b'] as const).forEach((k) => {
      const v = cursors[k];
      if (v === null) return;
      const x = (v / span) * width;
      ctx.strokeStyle = k === 'a' ? '#e879f9' : '#a3e635';
      ctx.setLineDash([5, 4]);
      line(ctx, x, 0, x, HEIGHT);
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(k.toUpperCase(), x + 3, 30);
    });
  }, [axis, data, settings, start, span, width, waiting, triggered, cursors]);

  /** Clic: cursor A; Mayús+clic: cursor B. Con el teclado (Intro/Espacio) va al centro. */
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    const rect = (canvas.current ?? e.currentTarget).getBoundingClientRect();
    const fraction = e.detail === 0 ? 0.5 : (e.clientX - rect.left) / rect.width;
    const offset = Math.min(1, Math.max(0, fraction)) * span;
    onCursor(e.shiftKey ? { ...cursors, b: offset } : { ...cursors, a: offset });
  };

  return (
    <div ref={wrap} className="w-full overflow-hidden rounded-md border border-slate-700 bg-slate-950">
      <button type="button" aria-label={t('Pantalla del osciloscopio')} onClick={onClick} className="block cursor-crosshair p-0">
        <canvas ref={canvas} style={{ width, height: HEIGHT }} aria-hidden="true" className="block" />
      </button>
    </div>
  );
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}
