/**
 * Código de colores de resistencias (IEC 60062), 4 bandas: dos cifras, multiplicador y
 * tolerancia. El valor se redondea a dos cifras significativas, como en la pieza real.
 */
export const BAND_COLORS = ['#1c1917', '#7c2d12', '#dc2626', '#ea580c', '#facc15', '#16a34a', '#2563eb', '#7c3aed', '#6b7280', '#f8fafc'] as const;
export const GOLD = '#c8a24a';
export const SILVER = '#b8bcc4';

export interface ResistorBands {
  readonly first: string;
  readonly second: string;
  readonly multiplier: string;
  readonly tolerance: string;
}

export function resistorBands(ohms: number): ResistorBands {
  if (!Number.isFinite(ohms) || ohms <= 0) return { first: BAND_COLORS[0], second: BAND_COLORS[0], multiplier: BAND_COLORS[0], tolerance: GOLD };
  let exponent = Math.floor(Math.log10(ohms)) - 1;
  let digits = Math.round(ohms / 10 ** exponent);
  if (digits >= 100) {
    digits = Math.round(digits / 10);
    exponent += 1;
  }
  return {
    first: BAND_COLORS[Math.floor(digits / 10)] ?? BAND_COLORS[0],
    second: BAND_COLORS[digits % 10] ?? BAND_COLORS[0],
    multiplier: multiplierColor(exponent),
    tolerance: GOLD,
  };
}

function multiplierColor(exponent: number): string {
  if (exponent === -1) return GOLD;
  if (exponent <= -2) return SILVER;
  return BAND_COLORS[Math.min(9, exponent)] ?? BAND_COLORS[0];
}
