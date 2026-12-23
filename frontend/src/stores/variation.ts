import { applyFactors, bodeMetrics, drawFactors, envelope, measure, seededRandom, sweepValues, type AnalogCircuit, type AnalogResult, type Analysis, type Factors, type Tolerance } from '@elab/analog';
import { formatEngineering, type ComponentDefinition, type NumberPropertyDef } from '@elab/component-sdk';
import type { Circuit, ComponentInstance, SimulationConfig, Variation } from '@elab/schema';
import { t } from '../app/i18n';
import { bode, signalImag, signalValues, signalsOf, type Signal } from './simulation';

/**
 * Barrido de un valor y Monte Carlo: qué circuitos hay que simular y qué se guarda de cada
 * uno. Quien los simula es useSimulation, uno tras otro, con el motor elegido.
 */

export type SweepConfig = NonNullable<Variation['sweep']>;
export type MonteCarloConfig = NonNullable<Variation['monteCarlo']>;

/** Tolerancias corrientes: resistencias del 5 %, condensadores y bobinas del 10 % y hFE muy dispersa. */
export const DEFAULT_MONTE_CARLO: MonteCarloConfig = { runs: 50, seed: 1, resistor: 5, capacitor: 10, inductor: 10, gain: 50 };
/** Puntos simulados en total (circuitos × puntos por circuito), para que no dure minutos. */
export const MAX_VARIATION_POINTS = 5_000_000;
/** Puntos que se guardan de cada curva: más no se distinguen en pantalla. */
const CURVE_POINTS = 600;

/** Pieza y propiedad que se puede barrer. */
export interface SweepTarget {
  readonly component: ComponentInstance;
  readonly property: NumberPropertyDef;
}

/** Propiedades numéricas de las piezas del circuito, en el orden del esquema. */
export function sweepTargets(components: readonly ComponentInstance[], resolve: (typeId: string) => ComponentDefinition | undefined): SweepTarget[] {
  return components.flatMap((component) => {
    const def = resolve(component.typeId);
    // La propiedad que da nombre al valor de la pieza, la primera: es la que casi siempre se quiere.
    const props = [...(def?.properties ?? [])].sort((a, b) => Number(b.key === def?.valueProperty) - Number(a.key === def?.valueProperty));
    // El disipador no se barre: su 0 no es el mejor, sino que no lleva ninguno.
    return props.flatMap((property) => (property.type === 'number' && property.key !== 'heatsink' ? [{ component, property }] : []));
  });
}

export const targetValue = ({ component, property }: SweepTarget): number => {
  const v = component.props[property.key];
  return typeof v === 'number' ? v : property.default;
};

/** Barrido de partida: de la mitad al doble del valor actual, sin salirse de sus límites. */
export function defaultSweep(target: SweepTarget): SweepConfig {
  const { property } = target;
  const value = targetValue(target);
  const base = { componentId: target.component.id, property: property.key, steps: 11, scale: 'lin' as const };
  const lo = property.min ?? Number.NEGATIVE_INFINITY;
  const hi = property.max ?? Number.POSITIVE_INFINITY;
  if (property.unit === '%') return { ...base, from: Math.max(0, lo), to: Math.min(100, hi) };
  if (value === 0) return { ...base, from: Math.max(0, lo), to: Math.min(1, hi) };
  const ends = [value / 2, value * 2].map((v) => Math.min(hi, Math.max(lo, v))).sort((a, b) => a - b) as [number, number];
  return { ...base, from: ends[0], to: ends[1] };
}

export type MetricId = 'value' | 'mean' | 'acRms' | 'peakToPeak' | 'max' | 'min' | 'final' | 'frequency' | 'peakDb' | 'peakFrequency' | 'highCutoff' | 'lowCutoff';

export const METRIC_LABELS: Readonly<Record<MetricId, string>> = {
  value: t('Valor'),
  mean: t('Valor medio'),
  acRms: t('Valor eficaz (alterna)'),
  peakToPeak: t('Pico a pico'),
  max: t('Máximo'),
  min: t('Mínimo'),
  final: t('Valor final'),
  frequency: t('Frecuencia'),
  peakDb: t('Ganancia máxima'),
  peakFrequency: t('Frecuencia de la ganancia máxima'),
  highCutoff: t('Corte superior (−3 dB)'),
  lowCutoff: t('Corte inferior (−3 dB)'),
};

const METRICS: Readonly<Record<AnalogResult['analysis'], readonly MetricId[]>> = {
  op: ['value'],
  tran: ['mean', 'acRms', 'peakToPeak', 'max', 'min', 'final', 'frequency'],
  ac: ['peakDb', 'peakFrequency', 'highCutoff', 'lowCutoff'],
};
export const metricsOf = (analysis: AnalogResult['analysis']): readonly MetricId[] => METRICS[analysis];

export function metricUnit(metric: MetricId, signal: Signal): string {
  if (metric === 'peakDb') return 'dB';
  return metric === 'frequency' || metric === 'peakFrequency' || metric === 'highCutoff' || metric === 'lowCutoff' ? 'Hz' : signal.unit;
}

/** Medida que se enseña primero. En un filtro interesa el corte: la ganancia máxima apenas cambia. */
export function defaultMetric(output: Pick<VariationOutput, 'analysis' | 'nominal'>, signalId: string): MetricId {
  const metrics = metricsOf(output.analysis);
  const cutoff = metrics.find((m) => (m === 'highCutoff' || m === 'lowCutoff') && Number.isFinite(output.nominal.metrics.get(signalId)?.[m]));
  return cutoff ?? metrics[0] ?? 'value';
}

/** Valor de una medida con su unidad, o una raya si no existe. */
export function metricText(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '—';
  return unit === 'dB' ? `${value.toFixed(2)} dB` : formatEngineering(value, unit, 4);
}

export interface Curve {
  readonly x: Float64Array;
  readonly y: Float64Array;
}

/** Lo que se guarda de cada circuito simulado. */
export interface VariationRun {
  /** Valor barrido; null en Monte Carlo. */
  readonly value: number | null;
  /** Factores de cada pieza en Monte Carlo. */
  readonly factors: Factors;
  /** Medidas de cada señal, por id de señal. */
  readonly metrics: ReadonlyMap<string, Partial<Record<MetricId, number>>>;
  /** Curva reducida de cada señal (tensión o ganancia en dB); vacío en un punto de operación. */
  readonly curves: ReadonlyMap<string, Curve>;
}

export interface VariationOutput {
  readonly mode: 'sweep' | 'montecarlo';
  readonly analysis: AnalogResult['analysis'];
  readonly signals: readonly Signal[];
  /** El circuito tal como está dibujado. */
  readonly nominal: VariationRun;
  readonly runs: readonly VariationRun[];
  /** Circuitos pedidos; más que `runs` si se detuvo antes de acabar. */
  readonly requested: number;
  /** Qué se barrió (solo en un barrido). */
  readonly sweep: { readonly label: string; readonly unit: string; readonly log: boolean } | null;
  /** Referencia de cada pieza que varía en Monte Carlo, por id. */
  readonly refs: ReadonlyMap<string, string>;
  readonly circuitRevision: number;
}

/** Resume un resultado: medidas y curva reducida de cada señal. */
export function summarize(circuit: AnalogCircuit, result: AnalogResult, run: Pick<VariationRun, 'value' | 'factors'>): VariationRun {
  const metrics = new Map<string, Partial<Record<MetricId, number>>>();
  const curves = new Map<string, Curve>();
  const axis = result.axis;
  for (const s of signalsOf(circuit)) {
    const y = signalValues(circuit, result, s.id);
    if (!y) continue;
    if (!axis) {
      metrics.set(s.id, { value: y[0] ?? Number.NaN });
    } else if (result.analysis === 'ac') {
      const b = bode(y, signalImag(circuit, result, s.id) ?? new Float64Array(y.length));
      const m = bodeMetrics(axis, b.db, b.phase);
      metrics.set(s.id, { peakDb: m.peakDb, peakFrequency: m.peakFrequency, highCutoff: m.highCutoff, lowCutoff: m.lowCutoff });
      curves.set(s.id, envelope(axis, b.db, CURVE_POINTS, true));
    } else {
      // Como los multímetros: la segunda mitad, ya pasado el arranque.
      const m = measure(axis, y, (axis[axis.length - 1] ?? 0) / 2);
      metrics.set(s.id, { mean: m.mean, acRms: m.acRms, peakToPeak: m.peakToPeak, max: m.max, min: m.min, final: y[y.length - 1] ?? Number.NaN, frequency: m.frequency });
      curves.set(s.id, envelope(axis, y, CURVE_POINTS));
    }
  }
  return { ...run, metrics, curves };
}

/** Un circuito por simular. */
export interface VariationCase extends Pick<VariationRun, 'value' | 'factors'> {
  /** Esquema con el valor barrido; el original en Monte Carlo. */
  readonly schematic: Circuit;
  /** Aplica las tolerancias sorteadas al circuito ya traducido. */
  readonly transform: (c: AnalogCircuit) => AnalogCircuit;
}

export interface VariationPlan {
  readonly cases: readonly VariationCase[];
  readonly sweep: VariationOutput['sweep'];
  readonly refs: VariationOutput['refs'];
}

/** Circuitos que pide la configuración, null si no pide ninguno, o el problema que lo impide. */
export function planVariation(config: SimulationConfig, analysis: Analysis, circuit: Circuit, resolve: (typeId: string) => ComponentDefinition | undefined): VariationPlan | null | { readonly problem: string } {
  const v = config.variation;
  if (!v || v.mode === 'none') return null;
  const plan = v.mode === 'sweep' ? planSweep(v.sweep, circuit, resolve) : planMonteCarlo(v.monteCarlo ?? DEFAULT_MONTE_CARLO, circuit, resolve);
  if ('problem' in plan) return plan;
  const points = analysis.kind === 'tran' ? analysis.stop / analysis.step : 1;
  if (points * plan.cases.length > MAX_VARIATION_POINTS) {
    return { problem: t('Son demasiados puntos para {0} circuitos: aumenta el paso, reduce el tiempo final o pide menos circuitos.', { 0: plan.cases.length }) };
  }
  return plan;
}

function planSweep(s: SweepConfig | undefined, circuit: Circuit, resolve: (typeId: string) => ComponentDefinition | undefined): VariationPlan | { readonly problem: string } {
  const target = s && sweepTargets(circuit.components, resolve).find((x) => x.component.id === s.componentId && x.property.key === s.property);
  if (!s || !target) return { problem: t('Elige qué valor quieres barrer.') };
  const { component, property } = target;
  if (s.from === s.to) return { problem: t('El barrido necesita dos extremos distintos.') };
  if (s.scale === 'log' && !(s.from > 0 && s.to > 0)) return { problem: t('Un barrido logarítmico necesita extremos mayores que cero.') };
  for (const end of [s.from, s.to]) {
    if (end < (property.min ?? Number.NEGATIVE_INFINITY) || end > (property.max ?? Number.POSITIVE_INFINITY)) {
      return { problem: t('{0}: el barrido se sale de los valores que admite «{1}».', { 0: component.ref, 1: property.label }) };
    }
  }
  const values = sweepValues(s.from, s.to, s.steps, s.scale);
  return {
    cases: values.map((value) => ({
      value,
      factors: new Map(),
      schematic: { ...circuit, components: circuit.components.map((c) => (c.id === component.id ? { ...c, props: { ...c.props, [property.key]: value } } : c)) },
      transform: (c) => c,
    })),
    sweep: { label: `${component.ref} · ${property.label}`, unit: property.unit ?? '', log: s.scale === 'log' },
    refs: new Map(),
  };
}

/** Tolerancia que corresponde a cada tipo de pieza. */
const TOLERANCE_OF: Readonly<Record<string, 'resistor' | 'capacitor' | 'inductor' | 'gain'>> = {
  'passive.resistor': 'resistor',
  'passive.potentiometer': 'resistor',
  'passive.slide-potentiometer': 'resistor',
  'passive.capacitor': 'capacitor',
  'passive.capacitor-electrolytic': 'capacitor',
  'passive.capacitor-variable': 'capacitor',
  'passive.inductor': 'inductor',
  'semiconductor.npn': 'gain',
  'semiconductor.pnp': 'gain',
};

function planMonteCarlo(m: MonteCarloConfig, circuit: Circuit, resolve: (typeId: string) => ComponentDefinition | undefined): VariationPlan | { readonly problem: string } {
  const varied = circuit.components.filter((c) => TOLERANCE_OF[c.typeId] !== undefined && resolve(c.typeId) !== undefined);
  if (varied.length === 0) return { problem: t('El circuito no tiene resistencias, condensadores, bobinas ni transistores con tolerancia.') };
  const tolerances = varied.map((c): Tolerance => ({ componentId: c.id, fraction: m[TOLERANCE_OF[c.typeId] ?? 'resistor'] / 100 }));
  const random = seededRandom(m.seed);
  return {
    cases: Array.from({ length: m.runs }, () => {
      const factors = drawFactors(tolerances, random);
      return { value: null, factors, schematic: circuit, transform: (c: AnalogCircuit) => applyFactors(c, factors) };
    }),
    sweep: null,
    refs: new Map(varied.map((c) => [c.id, c.ref])),
  };
}
