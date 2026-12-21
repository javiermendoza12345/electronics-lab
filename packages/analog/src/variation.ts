import { lowerBound } from './dsp.js';
import type { AnalogCircuit, Element } from './ir.js';

/**
 * Piezas para repetir un análisis variando el circuito: barrido de un valor y Monte Carlo
 * con las tolerancias de las piezas. Aquí solo se preparan los circuitos y se resumen los
 * resultados; cada simulación la hace el motor de siempre.
 */

/** Generador reproducible (mulberry32) de números uniformes en [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Normal estándar recortada a ±3 (Box-Muller, repitiendo lo que se sale). */
function clippedNormal(random: () => number): number {
  for (;;) {
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    if (Math.abs(z) <= 3) return z;
  }
}

/** Tolerancia de una pieza: el valor se reparte en ± fraction (3σ), nunca más allá. */
export interface Tolerance {
  readonly componentId: string;
  readonly fraction: number;
}

/** Por cuánto se multiplica el valor de cada pieza (id de componente → factor). */
export type Factors = ReadonlyMap<string, number>;

export function drawFactors(tolerances: readonly Tolerance[], random: () => number): Factors {
  // Se sortea aunque la tolerancia sea 0: cambiar una no altera los valores de las demás.
  return new Map(tolerances.map((t) => [t.componentId, Math.max(1e-3, 1 + (t.fraction * clippedNormal(random)) / 3)]));
}

/** El circuito con el valor de cada pieza (R, C, L o ganancia del transistor) multiplicado por su factor. */
export function applyFactors(circuit: AnalogCircuit, factors: Factors): AnalogCircuit {
  return { ...circuit, elements: circuit.elements.map((e) => scaled(e, factors.get(e.componentId))) };
}

function scaled(e: Element, factor: number | undefined): Element {
  if (factor === undefined || factor === 1) return e;
  switch (e.kind) {
    case 'R':
    case 'C':
    case 'L':
      return { ...e, value: e.value * factor };
    case 'Q':
      // Un modelo por transistor: en la netlist SPICE los modelos se distinguen por su nombre.
      return { ...e, model: { ...e.model, name: `${e.model.name}_${e.name}`, bf: e.model.bf * factor } };
    default:
      return e;
  }
}

/** Valores de un barrido, extremos incluidos, a pasos iguales o en progresión geométrica. */
export function sweepValues(from: number, to: number, steps: number, scale: 'lin' | 'log'): number[] {
  return Array.from({ length: steps }, (_, i) => {
    if (i === 0) return from;
    if (i === steps - 1) return to;
    const x = i / (steps - 1);
    return scale === 'log' ? from * (to / from) ** x : from + (to - from) * x;
  });
}

export interface Statistics {
  readonly count: number;
  readonly mean: number;
  readonly deviation: number;
  readonly min: number;
  readonly max: number;
  /** Entre estos dos valores cae el 90 % central de los circuitos. */
  readonly p5: number;
  readonly p95: number;
}

/** Resumen de una medida; los valores no finitos (sin frecuencia, sin corte) no cuentan. */
export function statistics(values: readonly number[]): Statistics {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = v.length;
  const mean = v.reduce((s, x) => s + x, 0) / n;
  const variance = n > 1 ? v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0;
  const quantile = (q: number): number => {
    const pos = q * (n - 1);
    const lo = v[Math.floor(pos)] ?? Number.NaN;
    const hi = v[Math.ceil(pos)] ?? Number.NaN;
    return lo + (hi - lo) * (pos - Math.floor(pos));
  };
  return { count: n, mean, deviation: Math.sqrt(variance), min: v[0] ?? Number.NaN, max: v[n - 1] ?? Number.NaN, p5: quantile(0.05), p95: quantile(0.95) };
}

export interface Histogram {
  readonly from: number;
  readonly width: number;
  readonly counts: readonly number[];
}

export function histogram(values: readonly number[], bins: number): Histogram {
  const s = statistics(values);
  if (s.count === 0) return { from: 0, width: 0, counts: [] };
  // Medidas iguales salvo redondeo: una sola barra.
  if (s.max - s.min <= 1e-9 * Math.max(Math.abs(s.min), Math.abs(s.max))) return { from: s.min, width: 0, counts: [s.count] };
  const width = (s.max - s.min) / bins;
  const counts = new Array<number>(bins).fill(0);
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const i = Math.min(bins - 1, Math.floor((v - s.min) / width));
    counts[i] = (counts[i] ?? 0) + 1;
  }
  return { from: s.min, width, counts };
}

/** Correlación lineal (de −1 a 1) entre dos series; 0 si alguna no varía. */
export function correlation(x: readonly number[], y: readonly number[]): number {
  const pairs = x.map((v, i) => [v, y[i] ?? Number.NaN] as const).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  const mx = pairs.reduce((s, [a]) => s + a, 0) / pairs.length;
  const my = pairs.reduce((s, [, b]) => s + b, 0) / pairs.length;
  let [xy, xx, yy] = [0, 0, 0];
  for (const [a, b] of pairs) {
    xy += (a - mx) * (b - my);
    xx += (a - mx) ** 2;
    yy += (b - my) ** 2;
  }
  return xx > 0 && yy > 0 ? xy / Math.sqrt(xx * yy) : 0;
}

/**
 * Reduce una curva a unos `points` puntos sin perder picos: de cada tramo guarda el mínimo
 * y el máximo, en su orden. Con pocos puntos la devuelve tal cual.
 */
export function envelope(x: Float64Array, y: Float64Array, points: number, logX = false): { x: Float64Array; y: Float64Array } {
  const n = Math.min(x.length, y.length);
  if (n <= points) return { x, y };
  const buckets = Math.max(1, Math.floor(points / 2));
  const [x0, x1] = [x[0] ?? 0, x[n - 1] ?? 0];
  const log = logX && x0 > 0;
  const edge = (k: number): number => (log ? x0 * (x1 / x0) ** (k / buckets) : x0 + ((x1 - x0) * k) / buckets);
  const keep: number[] = [];
  let from = 0;
  for (let k = 1; k <= buckets; k++) {
    const to = k === buckets ? n : lowerBound(x, edge(k));
    if (to <= from) continue;
    let lo = from;
    let hi = from;
    for (let i = from; i < to; i++) {
      if ((y[i] ?? 0) < (y[lo] ?? 0)) lo = i;
      if ((y[i] ?? 0) > (y[hi] ?? 0)) hi = i;
    }
    keep.push(Math.min(lo, hi));
    if (lo !== hi) keep.push(Math.max(lo, hi));
    from = to;
  }
  return { x: Float64Array.from(keep, (i) => x[i] ?? 0), y: Float64Array.from(keep, (i) => y[i] ?? 0) };
}
