import { t } from '../../app/i18n';
/**
 * Calculadoras de electrónica: código de colores de resistencias, divisor de tensión,
 * temporizador 555 y filtros RC. Funciones puras, en unidades SI.
 */

// ───────────────────────── Código de colores ─────────────────────────

export const BAND_COLORS = ['negro', 'marron', 'rojo', 'naranja', 'amarillo', 'verde', 'azul', 'violeta', 'gris', 'blanco', 'oro', 'plata', 'ninguno'] as const;
export type BandColor = (typeof BAND_COLORS)[number];

export const COLOR_INFO: Readonly<Record<BandColor, { readonly name: string; readonly hex: string; readonly digit?: number; readonly multiplier?: number; readonly tolerance?: number; readonly tempco?: number }>> = {
  negro: { name: t('Negro'), hex: '#111827', digit: 0, multiplier: 1, tempco: 250 },
  marron: { name: t('Marrón'), hex: '#7c4a1e', digit: 1, multiplier: 10, tolerance: 1, tempco: 100 },
  rojo: { name: t('Rojo'), hex: '#dc2626', digit: 2, multiplier: 100, tolerance: 2, tempco: 50 },
  naranja: { name: t('Naranja'), hex: '#f97316', digit: 3, multiplier: 1e3, tempco: 15 },
  amarillo: { name: t('Amarillo'), hex: '#facc15', digit: 4, multiplier: 1e4, tempco: 25 },
  verde: { name: t('Verde'), hex: '#16a34a', digit: 5, multiplier: 1e5, tolerance: 0.5, tempco: 20 },
  azul: { name: t('Azul'), hex: '#2563eb', digit: 6, multiplier: 1e6, tolerance: 0.25, tempco: 10 },
  violeta: { name: t('Violeta'), hex: '#7c3aed', digit: 7, multiplier: 1e7, tolerance: 0.1, tempco: 5 },
  gris: { name: t('Gris'), hex: '#6b7280', digit: 8, multiplier: 1e8, tolerance: 0.05, tempco: 1 },
  blanco: { name: t('Blanco'), hex: '#f8fafc', digit: 9, multiplier: 1e9 },
  oro: { name: t('Oro'), hex: '#c9a227', multiplier: 0.1, tolerance: 5 },
  plata: { name: t('Plata'), hex: '#c0c4cc', multiplier: 0.01, tolerance: 10 },
  ninguno: { name: t('Sin banda'), hex: 'transparent', tolerance: 20 },
};

export type BandCount = 4 | 5 | 6;

/** Colores válidos en cada posición de una resistencia de `count` bandas. */
export function bandOptions(count: BandCount, index: number): BandColor[] {
  const digits = count === 4 ? 2 : 3;
  const has = (key: 'digit' | 'multiplier' | 'tolerance' | 'tempco') => BAND_COLORS.filter((c) => COLOR_INFO[c][key] !== undefined);
  if (index < digits) return has('digit').filter((c) => index > 0 || c !== 'negro');
  if (index === digits) return has('multiplier');
  if (index === digits + 1) return has('tolerance');
  return has('tempco');
}

export interface ResistorValue {
  readonly ohms: number;
  /** Tolerancia en %. */
  readonly tolerance: number;
  /** Coeficiente de temperatura en ppm/K (solo 6 bandas). */
  readonly tempco?: number;
}

/** Valor de una resistencia a partir de sus bandas (4, 5 o 6), o null si alguna no es válida. */
export function resistorFromBands(bands: readonly BandColor[]): ResistorValue | null {
  const count = bands.length;
  if (count !== 4 && count !== 5 && count !== 6) return null;
  if (bands.some((b, i) => !bandOptions(count, i).includes(b))) return null;
  const digits = count === 4 ? 2 : 3;
  let significant = 0;
  for (const b of bands.slice(0, digits)) significant = significant * 10 + (COLOR_INFO[b].digit ?? 0);
  const multiplier = COLOR_INFO[bands[digits] ?? 'negro'].multiplier ?? 1;
  const tolerance = COLOR_INFO[bands[digits + 1] ?? 'ninguno'].tolerance ?? 20;
  const tempco = count === 6 ? COLOR_INFO[bands[5] ?? 'negro'].tempco : undefined;
  return { ohms: roundSig(significant * multiplier, 6), tolerance, ...(tempco === undefined ? {} : { tempco }) };
}

const TOLERANCE_COLOR = new Map<number, BandColor>(BAND_COLORS.flatMap((c) => (COLOR_INFO[c].tolerance === undefined ? [] : [[COLOR_INFO[c].tolerance, c] as const])));

/**
 * Bandas que codifican `ohms` con `count` bandas, o null si el valor necesita más cifras
 * significativas de las que caben (p. ej. 4,75 kΩ con 4 bandas) o queda fuera de escala.
 */
export function bandsForResistance(ohms: number, count: BandCount, tolerance: number, tempco = 100): BandColor[] | null {
  if (!(ohms > 0) || !Number.isFinite(ohms)) return null;
  const digits = count === 4 ? 2 : 3;
  const tol = TOLERANCE_COLOR.get(tolerance);
  if (!tol) return null;
  // Exponente de la banda multiplicadora: entre 0,01 (plata) y 10⁹ (blanco).
  for (let exp = -2; exp <= 9; exp++) {
    const significant = ohms / 10 ** exp;
    const rounded = Math.round(significant);
    if (Math.abs(significant - rounded) > 1e-6 * Math.max(1, significant)) continue;
    if (rounded >= 10 ** digits) continue;
    if (rounded < 10 ** (digits - 1)) return null;
    const digitColors = String(rounded)
      .split('')
      .map((d) => BAND_COLORS.find((c) => COLOR_INFO[c].digit === Number(d)) ?? 'negro');
    const mult = BAND_COLORS.find((c) => COLOR_INFO[c].multiplier !== undefined && Math.abs(Math.log10(COLOR_INFO[c].multiplier ?? 1) - exp) < 1e-9);
    if (!mult) return null;
    const bands: BandColor[] = [...digitColors, mult, tol];
    if (count === 6) {
      const tc = BAND_COLORS.find((c) => COLOR_INFO[c].tempco === tempco);
      if (!tc) return null;
      bands.push(tc);
    }
    return bands;
  }
  return null;
}

// ───────────────────────── Series normalizadas ─────────────────────────

const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const E96 = [
  1.0, 1.02, 1.05, 1.07, 1.1, 1.13, 1.15, 1.18, 1.21, 1.24, 1.27, 1.3, 1.33, 1.37, 1.4, 1.43, 1.47, 1.5, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74, 1.78, 1.82, 1.87, 1.91, 1.96, 2.0, 2.05, 2.1, 2.15, 2.21, 2.26, 2.32, 2.37, 2.43, 2.49, 2.55, 2.61, 2.67, 2.74, 2.8, 2.87, 2.94, 3.01, 3.09, 3.16, 3.24, 3.32, 3.4, 3.48, 3.57, 3.65, 3.74, 3.83, 3.92, 4.02, 4.12, 4.22, 4.32, 4.42, 4.53, 4.64, 4.75, 4.87, 4.99, 5.11, 5.23, 5.36, 5.49, 5.62, 5.76, 5.9, 6.04, 6.19, 6.34, 6.49, 6.65, 6.81, 6.98, 7.15, 7.32, 7.5, 7.68, 7.87, 8.06, 8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76,
];

export const E_SERIES = { E12, E24, E96 } as const;
export type ESeries = keyof typeof E_SERIES;

/** Valor normalizado de la serie más cercano a `value` (en escala logarítmica). */
export function nearestStandard(value: number, series: ESeries): number {
  if (!(value > 0) || !Number.isFinite(value)) return Number.NaN;
  const decade = Math.floor(Math.log10(value));
  let best = Number.NaN;
  let bestErr = Infinity;
  for (const d of [decade - 1, decade, decade + 1]) {
    for (const m of E_SERIES[series]) {
      const candidate = roundSig(m * 10 ** d, 6);
      const err = Math.abs(Math.log(candidate / value));
      if (err < bestErr) {
        best = candidate;
        bestErr = err;
      }
    }
  }
  return best;
}

// ───────────────────────── Divisor de tensión ─────────────────────────

export interface DividerResult {
  readonly vout: number;
  readonly current: number;
  readonly p1: number;
  readonly p2: number;
  /** Resistencia equivalente vista desde la salida (Thévenin). */
  readonly rth: number;
}

/** Divisor R1 (arriba) y R2 (abajo), con una carga opcional en paralelo con R2. */
export function voltageDivider(vin: number, r1: number, r2: number, rload?: number): DividerResult {
  const r2eff = rload && rload > 0 ? (r2 * rload) / (r2 + rload) : r2;
  const current = vin / (r1 + r2eff);
  const vout = current * r2eff;
  return { vout, current, p1: current * current * r1, p2: (vout * vout) / r2, rth: (r1 * r2) / (r1 + r2) };
}

/** R1 necesaria para obtener `vout` a partir de `vin` con una R2 dada (sin carga). */
export function dividerR1(vin: number, vout: number, r2: number): number {
  if (!(vout > 0) || !(vout < vin)) return Number.NaN;
  return (r2 * (vin - vout)) / vout;
}

// ───────────────────────── Temporizador 555 ─────────────────────────

/** ln 2: el condensador oscila entre 1/3 y 2/3 de Vcc. */
const LN2 = Math.log(2);

export interface AstableResult {
  readonly frequency: number;
  readonly period: number;
  readonly high: number;
  readonly low: number;
  /** Ciclo de trabajo, en tanto por uno. */
  readonly duty: number;
}

export function astable555(r1: number, r2: number, c: number): AstableResult {
  const high = LN2 * (r1 + r2) * c;
  const low = LN2 * r2 * c;
  const period = high + low;
  return { frequency: 1 / period, period, high, low, duty: high / period };
}

/** R1 y R2 para una frecuencia y un ciclo de trabajo (> 50 %) con un condensador dado. */
export function astable555Design(frequency: number, duty: number, c: number): { readonly r1: number; readonly r2: number } | null {
  if (!(frequency > 0) || !(c > 0) || !(duty > 0.5) || !(duty < 1)) return null;
  const low = (1 - duty) / frequency;
  const high = duty / frequency;
  const r2 = low / (LN2 * c);
  const r1 = high / (LN2 * c) - r2;
  return r1 > 0 ? { r1, r2 } : null;
}

/** Duración del pulso del 555 monoestable: t = ln 3 · R · C ≈ 1,1 R C. */
export function monostable555(r: number, c: number): number {
  return Math.log(3) * r * c;
}

// ───────────────────────── Filtros RC ─────────────────────────

export type FilterKind = 'low-pass' | 'high-pass';

export function rcCutoff(r: number, c: number): number {
  return 1 / (2 * Math.PI * r * c);
}

/** R para una frecuencia de corte dada con el condensador `c`. */
export function rcResistorFor(fc: number, c: number): number {
  return 1 / (2 * Math.PI * fc * c);
}

export interface FilterPoint {
  /** Ganancia en tanto por uno (Vout / Vin). */
  readonly gain: number;
  readonly db: number;
  /** Desfase en grados. */
  readonly phase: number;
}

/** Respuesta de un filtro RC de primer orden a la frecuencia `f`. */
export function rcResponse(kind: FilterKind, fc: number, f: number): FilterPoint {
  const x = f / fc;
  const gain = kind === 'low-pass' ? 1 / Math.sqrt(1 + x * x) : x / Math.sqrt(1 + x * x);
  const phase = kind === 'low-pass' ? -Math.atan(x) : Math.PI / 2 - Math.atan(x);
  return { gain, db: 20 * Math.log10(gain), phase: (phase * 180) / Math.PI };
}

/** Curva de Bode de `fc/100` a `fc·100`, con `points` frecuencias repartidas en escala logarítmica. */
export function rcBode(kind: FilterKind, fc: number, points = 121): { readonly f: Float64Array; readonly db: Float64Array; readonly phase: Float64Array } {
  const f = new Float64Array(points);
  const db = new Float64Array(points);
  const phase = new Float64Array(points);
  for (let i = 0; i < points; i++) {
    f[i] = fc * 10 ** (-2 + (4 * i) / (points - 1));
    const p = rcResponse(kind, fc, f[i] ?? fc);
    db[i] = p.db;
    phase[i] = p.phase;
  }
  return { f, db, phase };
}

function roundSig(v: number, digits: number): number {
  return v === 0 ? 0 : Number(v.toPrecision(digits));
}

// ───────────────────────── Circuito eléctrico: protección y calibre ─────────────────────────

/** Conductor de cobre: área (mm²) y corriente que admite con aislamiento a 60 °C, tres conductores en tubo. */
export interface WireGauge {
  readonly awg: string;
  readonly area: number;
  readonly amps: number;
}

/** Tabla 310-15(b)(16) de la NOM-001-SEDE (la misma del NEC). */
export const WIRE_GAUGES: readonly WireGauge[] = [
  { awg: '14', area: 2.08, amps: 15 },
  { awg: '12', area: 3.31, amps: 20 },
  { awg: '10', area: 5.26, amps: 30 },
  { awg: '8', area: 8.37, amps: 40 },
  { awg: '6', area: 13.3, amps: 55 },
  { awg: '4', area: 21.2, amps: 70 },
  { awg: '2', area: 33.6, amps: 95 },
  { awg: '1/0', area: 53.5, amps: 125 },
  { awg: '2/0', area: 67.4, amps: 145 },
  { awg: '3/0', area: 85, amps: 165 },
  { awg: '4/0', area: 107, amps: 195 },
];

export const BREAKER_SIZES = [15, 20, 30, 40, 50, 60, 70, 90, 100, 125, 150, 175] as const;
/** Resistividad del cobre a 75 °C (Ω·mm²/m). */
const COPPER = 0.0212;
/** Una carga continua (3 horas o más) cuenta un 25 % más. */
const CONTINUOUS = 1.25;
/** Caída de tensión que se recomienda no pasar en un circuito derivado. */
export const MAX_DROP = 0.03;

export type MainsPhases = '1' | '3';

export interface BranchCircuit {
  readonly amps: number;
  readonly breaker: number;
  readonly gauge: WireGauge;
  /** Caída de tensión en la carga (V) y en tanto por uno. */
  readonly drop: number;
  readonly dropRatio: number;
  /** El calibre es mayor que el que pide la protección, por la distancia. */
  readonly longRun: boolean;
}

/**
 * Protección y calibre de un circuito de `watts` a `volts` (entre fases si es trifásico) y
 * `meters` de cable de ida. null si no cabe en las tablas o algún dato no vale.
 */
export function branchCircuit(input: { readonly watts: number; readonly volts: number; readonly pf: number; readonly phases: MainsPhases; readonly meters: number; readonly continuous: boolean }): BranchCircuit | null {
  const { watts, volts, pf, phases, meters, continuous } = input;
  if (!(watts > 0 && volts > 0 && pf > 0 && pf <= 1 && meters >= 0)) return null;
  const root = phases === '3' ? Math.sqrt(3) : 1;
  const amps = watts / (root * volts * pf);
  const breaker = BREAKER_SIZES.find((b) => b >= amps * (continuous ? CONTINUOUS : 1) - 1e-9);
  if (breaker === undefined) return null;
  // En monofásico la corriente vuelve por el neutro: cuenta la ida y la vuelta.
  const dropOf = (g: WireGauge): number => ((phases === '3' ? root : 2) * meters * amps * COPPER) / g.area;
  const allowed = WIRE_GAUGES.filter((g) => g.amps >= breaker);
  const gauge = allowed.find((g) => dropOf(g) <= MAX_DROP * volts);
  if (!gauge) return null;
  const drop = dropOf(gauge);
  return { amps, breaker, gauge, drop, dropRatio: drop / volts, longRun: gauge !== allowed[0] };
}
