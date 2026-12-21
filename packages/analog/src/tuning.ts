import { resampleUniform } from './dsp.js';
import type { AnalogCircuit } from './ir.js';

/**
 * Qué emisora se oye: separa en una señal (la del auricular) el tono de audio de cada
 * emisora de las antenas del circuito y lo que queda, que es ruido y distorsión.
 */

export interface StationLevel {
  readonly componentId: string;
  readonly band: 'AM' | 'FM';
  readonly carrier: number;
  readonly audio: number;
  /** Amplitud de pico de su tono en la señal. */
  readonly level: number;
}

export interface TuningReport {
  /** De la más fuerte a la más débil. */
  readonly stations: readonly StationLevel[];
  /** Diferencia entre las dos más fuertes (dB); null con una sola emisora. */
  readonly separationDb: number | null;
  /** Tonos frente a lo demás que hay en la banda de audio (dB). */
  readonly signalToNoiseDb: number;
}

/** Muestras por periodo del tono más agudo: lo que oscila más deprisa (la portadora) se promedia. */
const SAMPLES_PER_CYCLE = 16;
const MAX_SAMPLES = 20_000;
/** Parte inicial de la simulación que se descarta: el arranque del circuito. */
const SETTLE = 0.3;

export type TuningProblem = 'no-stations' | 'too-short' | 'same-tone';

/** Emisoras que recibe el circuito, en el orden de las antenas. */
export function stationsOf(circuit: AnalogCircuit): Omit<StationLevel, 'level'>[] {
  return circuit.elements.flatMap((e) => {
    if (e.kind !== 'V') return [];
    const of = (band: 'AM' | 'FM', list: readonly { readonly carrier: number; readonly audio: number }[] = []) => list.map((s) => ({ componentId: e.componentId, band, carrier: s.carrier, audio: s.audio }));
    return [...of('AM', e.am), ...of('FM', e.fm)];
  });
}

export function tuningReport(circuit: AnalogCircuit, axis: Float64Array, values: Float64Array): TuningReport | TuningProblem {
  const stations = stationsOf(circuit);
  if (stations.length === 0) return 'no-stations';
  const tones = stations.map((s) => s.audio);
  if (new Set(tones).size < tones.length) return 'same-tone';
  const t1 = axis[axis.length - 1] ?? 0;
  const t0 = t1 * SETTLE;
  // Dos tonos solo se distinguen si la ventana abarca al menos un ciclo de su diferencia.
  const sorted = [0, ...tones].sort((a, b) => a - b);
  const closest = Math.min(...sorted.slice(1).map((f, i) => f - (sorted[i] ?? 0)));
  // El margen evita rechazar por redondeo una ventana de un ciclo justo.
  if ((t1 - t0) * closest < 0.999) return 'too-short';

  const n = Math.min(MAX_SAMPLES, Math.ceil((t1 - t0) * Math.max(...tones) * SAMPLES_PER_CYCLE));
  const y = resampleUniform(axis, values, t0, t1, n);
  const dt = (t1 - t0) / n;
  // Ajuste por mínimos cuadrados: nivel, deriva lenta y un seno y un coseno por tono.
  const columns: Float64Array[] = [new Float64Array(n).fill(1), Float64Array.from({ length: n }, (_, i) => (2 * i) / n - 1)];
  for (const f of tones) {
    const w = 2 * Math.PI * f * dt;
    columns.push(Float64Array.from({ length: n }, (_, i) => Math.sin(w * (i + 0.5))), Float64Array.from({ length: n }, (_, i) => Math.cos(w * (i + 0.5))));
  }
  const coef = leastSquares(columns, y);
  const levels = stations.map((s, i): StationLevel => {
    // Promediar cada muestra atenúa el tono como sinc(f·dt): se deshace.
    const x = Math.PI * s.audio * dt;
    return { ...s, level: (Math.hypot(coef[2 + 2 * i] ?? 0, coef[3 + 2 * i] ?? 0) * x) / Math.sin(x) };
  });
  let rest = 0;
  let signal = 0;
  for (let i = 0; i < n; i++) {
    let fit = 0;
    let tone = 0;
    columns.forEach((c, k) => {
      const v = (coef[k] ?? 0) * (c[i] ?? 0);
      fit += v;
      if (k >= 2) tone += v;
    });
    rest += ((y[i] ?? 0) - fit) ** 2;
    signal += tone * tone;
  }
  levels.sort((a, b) => b.level - a.level);
  const [first, second] = levels;
  return {
    stations: levels,
    separationDb: first && second ? 20 * Math.log10(first.level / second.level) : null,
    signalToNoiseDb: 10 * Math.log10(signal / rest),
  };
}

/** Resuelve min‖Ac − y‖ por las ecuaciones normales (pocas columnas y casi ortogonales). */
function leastSquares(columns: readonly Float64Array[], y: Float64Array): number[] {
  const dot = (a: Float64Array, b: Float64Array): number => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] ?? 0) * (b[i] ?? 0);
    return s;
  };
  const m = columns.length;
  const rows = columns.map((c) => [...columns.map((d) => dot(c, d)), dot(c, y)]);
  for (let k = 0; k < m; k++) {
    let best = k;
    for (let r = k + 1; r < m; r++) if (Math.abs(rows[r]?.[k] ?? 0) > Math.abs(rows[best]?.[k] ?? 0)) best = r;
    const pivot = rows[best] ?? [];
    rows[best] = rows[k] ?? [];
    rows[k] = pivot;
    for (let r = 0; r < m; r++) {
      const row = rows[r];
      if (r === k || !row) continue;
      const f = (row[k] ?? 0) / (pivot[k] ?? 1);
      for (let j = k; j <= m; j++) row[j] = (row[j] ?? 0) - f * (pivot[j] ?? 0);
    }
  }
  return rows.map((row, k) => (row[m] ?? 0) / (row[k] ?? 1));
}
