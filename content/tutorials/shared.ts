import type { Range } from '@elab/academy';

/** Intervalo de ± `percent` % alrededor de `value` (para valores que se calculan a mano). */
export function around(value: number, percent: number): Range {
  const d = Math.abs(value) * (percent / 100);
  return { min: value - d, max: value + d };
}

export const between = (min: number, max: number): Range => ({ min, max });
