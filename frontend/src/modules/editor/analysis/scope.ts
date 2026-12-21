import { lowerBound, measure, triggerTimes, type TriggerEdge } from '@elab/analog';

/**
 * Lógica del osciloscopio virtual (sin React, para poder probarla): escalas 1-2-5,
 * ajuste automático y búsqueda del disparo dentro del transitorio.
 */

/** Divisiones de la pantalla, como en un osciloscopio de banco. */
export const DIVS_X = 10;
export const DIVS_Y = 8;
/** El punto de disparo queda a una división del borde izquierdo. */
export const TRIGGER_DIV = 1;

/** Valores 1-2-5 entre 10^from y 10^to. */
export function steps125(from: number, to: number): number[] {
  const out: number[] = [];
  for (let e = from; e <= to; e++) for (const m of [1, 2, 5]) out.push(Number((m * 10 ** e).toPrecision(3)));
  return out;
}

export const TIME_STEPS = steps125(-9, 1);
export const VOLT_STEPS = steps125(-3, 2);

/** El menor valor de la escala que es mayor o igual que `x` (el último si ninguno lo es). */
export function ceilStep(steps: readonly number[], x: number): number {
  return steps.find((s) => s >= x * (1 - 1e-9)) ?? steps[steps.length - 1] ?? x;
}

export type TriggerMode = 'auto' | 'normal';

export interface ChannelSettings {
  /** Id de la señal (ver signalsOf) o null si el canal está apagado. */
  readonly signal: string | null;
  readonly voltsPerDiv: number;
  /** Desplazamiento vertical del cero, en divisiones desde el centro. */
  readonly position: number;
}

export interface ScopeSettings {
  readonly channels: readonly [ChannelSettings, ChannelSettings];
  readonly timePerDiv: number;
  readonly trigger: { readonly channel: 0 | 1; readonly level: number; readonly edge: TriggerEdge; readonly mode: TriggerMode };
}

/** Ajuste automático (como el botón AUTO): unos 2,5 periodos en pantalla y la señal ocupando ~6 divisiones. */
export function autoSettings(axis: Float64Array, values: readonly (Float64Array | undefined)[], signals: readonly [string | null, string | null]): ScopeSettings {
  const end = axis[axis.length - 1] ?? 0;
  const from = end / 2;
  const ms = values.map((v) => (v ? measure(axis, v, from) : undefined));
  const first = ms[0] ?? ms[1];
  const period = first && Number.isFinite(first.frequency) ? 1 / first.frequency : Number.NaN;
  const timePerDiv = ceilStep(TIME_STEPS, Number.isFinite(period) ? (period * 2.5) / DIVS_X : end / DIVS_X);
  const channel = (i: 0 | 1): ChannelSettings => {
    const m = ms[i];
    if (!m) return { signal: signals[i], voltsPerDiv: 1, position: i === 0 ? 1 : -2 };
    const span = Math.max(Math.abs(m.max), Math.abs(m.min), m.peakToPeak);
    const vdiv = ceilStep(VOLT_STEPS, span / 3 || 1e-3);
    // Si hay dos canales, uno arriba y otro abajo; si uno, centrado en su media.
    const both = ms[0] !== undefined && ms[1] !== undefined;
    const position = (both ? (i === 0 ? 2 : -2) : 0) - m.mean / vdiv;
    return { signal: signals[i], voltsPerDiv: vdiv, position: Math.round(position * 2) / 2 };
  };
  const trigChannel: 0 | 1 = ms[0] ? 0 : 1;
  return {
    channels: [channel(0), channel(1)],
    timePerDiv,
    trigger: { channel: trigChannel, level: Number((ms[trigChannel]?.mean ?? 0).toPrecision(3)), edge: 'rising', mode: 'auto' },
  };
}

export interface Sweep {
  /** Instante del borde izquierdo de la pantalla. */
  readonly start: number;
  /** Instante del disparo, o null si la pantalla no está disparada (modo automático sin flanco). */
  readonly triggerAt: number | null;
  /** En modo normal sin flanco no se dibuja nada. */
  readonly waiting: boolean;
}

/**
 * Elige qué trozo del transitorio se ve: el último disparo cuya pantalla cabe entera
 * (régimen permanente). Sin disparo, en automático se ve el final del transitorio.
 */
export function findSweep(axis: Float64Array, trig: Float64Array | undefined, s: ScopeSettings): Sweep {
  const t0 = axis[0] ?? 0;
  const end = axis[axis.length - 1] ?? 0;
  const span = s.timePerDiv * DIVS_X;
  const pre = s.timePerDiv * TRIGGER_DIV;
  if (trig) {
    const m = measure(axis, trig);
    const times = triggerTimes(axis, trig, s.trigger.level, s.trigger.edge, m.peakToPeak * 0.02, t0 + pre, end - (span - pre));
    const last = times[times.length - 1];
    if (last !== undefined) return { start: last - pre, triggerAt: last, waiting: false };
  }
  if (s.trigger.mode === 'normal') return { start: t0, triggerAt: null, waiting: true };
  return { start: Math.max(t0, end - span), triggerAt: null, waiting: false };
}

/**
 * Envolvente de la señal por columnas de píxeles entre `start` y `start + span`: mínimo y
 * máximo de cada columna, para que una señal rápida se vea como una banda y no desaparezca.
 */
export function columns(axis: Float64Array, y: Float64Array, start: number, span: number, width: number): { min: Float64Array; max: Float64Array } {
  const min = new Float64Array(width).fill(Number.NaN);
  const max = new Float64Array(width).fill(Number.NaN);
  const end = start + span;
  if (axis.length === 0) return { min, max };
  const at = (tq: number): number => {
    const i = lowerBound(axis, tq);
    if (i <= 0) return y[0] ?? Number.NaN;
    if (i >= axis.length) return y[axis.length - 1] ?? Number.NaN;
    const ta = axis[i - 1] ?? 0;
    const tb = axis[i] ?? 0;
    const ya = y[i - 1] ?? 0;
    const yb = y[i] ?? 0;
    return tb > ta ? ya + ((yb - ya) * (tq - ta)) / (tb - ta) : yb;
  };
  const first = axis[0] ?? 0;
  const lastT = axis[axis.length - 1] ?? 0;
  for (let c = 0; c < width; c++) {
    const a = start + (span * c) / width;
    const b = start + (span * (c + 1)) / width;
    if (b < first || a > lastT || a > end) continue;
    let lo = Math.min(at(a), at(b));
    let hi = Math.max(at(a), at(b));
    for (let i = lowerBound(axis, a); i < axis.length && (axis[i] ?? 0) < b; i++) {
      const v = y[i] ?? Number.NaN;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[c] = lo;
    max[c] = hi;
  }
  return { min, max };
}
