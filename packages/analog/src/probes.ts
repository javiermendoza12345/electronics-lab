import type { AnalogResult, Probe } from './ir.js';

/** Serie temporal (o valor único en `op`) de una sonda; undefined si falta algún vector. */
export function probeValues(result: AnalogResult, probe: Probe): Float64Array | undefined {
  if (probe.kind === 'current') return result.currents[probe.element];
  const plus = result.voltages[probe.plus];
  const minus = result.voltages[probe.minus];
  if (!plus || !minus) return undefined;
  return Float64Array.from(plus, (v, i) => v - (minus[i] ?? 0));
}

/** Interpolación lineal de una serie en el instante `t` (los ejes son crecientes). */
export function sampleAt(axis: Float64Array, values: Float64Array, t: number): number {
  const n = axis.length;
  if (n === 0) return Number.NaN;
  if (t <= (axis[0] ?? 0)) return values[0] ?? Number.NaN;
  if (t >= (axis[n - 1] ?? 0)) return values[n - 1] ?? Number.NaN;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((axis[mid] ?? 0) <= t) lo = mid;
    else hi = mid;
  }
  const t0 = axis[lo] ?? 0;
  const t1 = axis[hi] ?? 0;
  const v0 = values[lo] ?? 0;
  const v1 = values[hi] ?? 0;
  return t1 === t0 ? v0 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
}
