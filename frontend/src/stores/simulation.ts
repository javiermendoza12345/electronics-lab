import { GROUND, diodeCurrent, indicatorValue, measure, probeValues, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import type { SimulationConfig } from '@elab/schema';
import { t } from '../app/i18n';

/** Valores por defecto de cada análisis cuando el proyecto aún no los define. */
export const DEFAULT_TRAN = { step: 1e-5, stop: 1e-2 } as const;
export const DEFAULT_AC = { sweep: 'dec', points: 20, fStart: 1, fStop: 1e6 } as const;
/** Cronograma digital: 10 ms son 10 periodos del reloj por defecto (1 kHz). */
export const DEFAULT_DIGITAL = { stop: 0.01 } as const;
/** Máximo de puntos de un transitorio, para no bloquear el navegador. */
export const MAX_TRAN_POINTS = 200_000;
/** Con el ngspice nativo de la versión de escritorio: 0,4 ms de una emisora de FM a 98 MHz son unos 2 millones. */
export const MAX_NATIVE_TRAN_POINTS = 4_000_000;

export function analysisOf(config: SimulationConfig): Analysis {
  switch (config.analysis) {
    case 'tran':
      return { kind: 'tran', ...(config.tran ?? DEFAULT_TRAN) };
    case 'ac':
      return { kind: 'ac', ...(config.ac ?? DEFAULT_AC) };
    default:
      return { kind: 'op' };
  }
}

/** Problema de configuración legible, o null si el análisis es válido. */
export function checkAnalysis(a: Analysis, maxPoints: number = MAX_TRAN_POINTS): string | null {
  if (a.kind === 'tran') {
    if (!(a.step > 0 && a.stop > 0)) return t('El paso y el tiempo final deben ser mayores que cero.');
    if (a.step >= a.stop) return t('El paso debe ser menor que el tiempo final.');
    const tooMany = a.stop / a.step > maxPoints;
    if (tooMany && a.stop / a.step <= MAX_NATIVE_TRAN_POINTS) {
      return t('Son {0} puntos y aquí el máximo es {1}. Aumenta el paso, o usa la versión de escritorio con el motor ngspice, que llega a {2}.', { 0: Math.round(a.stop / a.step), 1: maxPoints, 2: MAX_NATIVE_TRAN_POINTS });
    }
    if (tooMany) return t('Demasiados puntos ({0}); el máximo es {1}. Aumenta el paso.', { 0: Math.round(a.stop / a.step), 1: maxPoints });
  }
  if (a.kind === 'ac') {
    if (!(a.fStart > 0 && a.fStop > a.fStart)) return t('La frecuencia inicial debe ser positiva y menor que la final.');
    if (!(a.points >= 1 && a.points <= 1000)) return t('Los puntos deben estar entre 1 y 1000.');
  }
  return null;
}

export type Unit = 'V' | 'A';

/** Señal que se puede representar: una sonda de instrumento o la tensión de una red. */
export interface Signal {
  readonly id: string;
  readonly label: string;
  readonly unit: Unit;
  /** Instrumentos primero: son lo que el usuario colocó para medir. */
  readonly fromInstrument: boolean;
}

/** Redes internas de tiristores, optoacopladores, baterías, contactores y motores trifásicos que no son tensiones de ningún punto real. */
const HELPER_NET = /~(memoria|canal\d?|enganche\d?|cruce\d|led|base|carga0|celda|celulas|interna|armadura|derecha|izquierda|giro|filtro_\w+|estrella|bobina|clavija|fase\d)$/;

export function signalsOf(circuit: AnalogCircuit): Signal[] {
  const probes = circuit.probes.map((p, i): Signal => ({ id: `probe:${i}`, label: p.label, unit: p.kind === 'current' ? 'A' : 'V', fromInstrument: true }));
  const nets = circuit.nodes.filter((n) => !HELPER_NET.test(n)).map((n): Signal => ({ id: `net:${n}`, label: `V(${n})`, unit: 'V', fromInstrument: false }));
  return [...probes, ...nets];
}

/** Señales mostradas por defecto: canales de osciloscopio, luego instrumentos, luego dos redes. */
export function defaultSignals(circuit: AnalogCircuit): string[] {
  const scope = circuit.probes.flatMap((p, i) => (p.kind === 'voltage' && / CH\d$/.test(p.label) ? [`probe:${i}`] : []));
  if (scope.length > 0) return scope;
  const probes = circuit.probes.map((_p, i) => `probe:${i}`);
  if (probes.length > 0) return probes;
  return circuit.nodes.slice(0, 2).map((n) => `net:${n}`);
}

/** Valores (parte real) de una señal en un resultado. */
export function signalValues(circuit: AnalogCircuit, result: AnalogResult, id: string): Float64Array | undefined {
  if (id.startsWith('net:')) return result.voltages[id.slice(4)];
  const probe = circuit.probes[Number(id.slice(6))];
  return probe ? probeValues(result, probe) : undefined;
}

/** Parte imaginaria (solo AC). */
export function signalImag(circuit: AnalogCircuit, result: AnalogResult, id: string): Float64Array | undefined {
  const imag = result.imag;
  if (!imag) return undefined;
  if (id.startsWith('net:')) return imag.voltages[id.slice(4)];
  const probe = circuit.probes[Number(id.slice(6))];
  if (!probe) return undefined;
  if (probe.kind === 'current') return imag.currents[probe.element];
  const plus = imag.voltages[probe.plus];
  const minus = imag.voltages[probe.minus] ?? imag.voltages[GROUND];
  return plus && minus ? Float64Array.from(plus, (v, i) => v - (minus[i] ?? 0)) : undefined;
}

/** Magnitud en dB y fase en grados de una señal compleja. */
export function bode(re: Float64Array, im: Float64Array): { db: Float64Array; phase: Float64Array } {
  const db = Float64Array.from(re, (r, i) => 20 * Math.log10(Math.hypot(r, im[i] ?? 0)));
  const phase = Float64Array.from(re, (r, i) => (Math.atan2(im[i] ?? 0, r) * 180) / Math.PI);
  return { db, phase };
}

/**
 * Lecturas de instrumentos de un punto de operación, por componente
 * (una línea por sonda), para dibujarlas junto al símbolo.
 */
export function instrumentReadings(circuit: AnalogCircuit, result: AnalogResult): Map<string, string> {
  if (result.analysis === 'op') return probeReadings(circuit, (i) => signalValues(circuit, result, `probe:${i}`)?.[0]);
  if (result.analysis !== 'tran' || !result.axis) return new Map();
  // En un transitorio solo leen los multímetros: media o eficaz de la segunda mitad.
  const axis = result.axis;
  const from = (axis[axis.length - 1] ?? 0) / 2;
  return probeReadings(circuit, (i) => {
    const p = circuit.probes[i];
    const values = p?.meter ? signalValues(circuit, result, `probe:${i}`) : undefined;
    if (!p || !values) return undefined;
    const m = measure(axis, values, from);
    return p.meter === 'ac' ? m.acRms : m.mean;
  });
}

/** Lectura de un multímetro a partir de su valor, con la marca de alterna. */
export function meterText(value: number, unit: Unit, meter: 'dc' | 'ac' | undefined): string {
  const text = formatEngineering(value, unit, 4);
  return meter === 'ac' ? `${text} ~` : text;
}

/** Texto de cada instrumento (por id de componente) a partir del valor de cada sonda. */
export function probeReadings(circuit: AnalogCircuit, valueOf: (probeIndex: number) => number | undefined): Map<string, string> {
  const out = new Map<string, string>();
  circuit.probes.forEach((p, i) => {
    const v = valueOf(i);
    if (v === undefined || !Number.isFinite(v)) return;
    const text = meterText(v, p.kind === 'current' ? 'A' : 'V', p.meter);
    const channel = / (CH\d)$/.exec(p.label)?.[1];
    const line = channel ? `${channel}: ${text}` : text;
    const prev = out.get(p.componentId);
    out.set(p.componentId, prev ? `${prev}\n${line}` : line);
  });
  return out;
}

/**
 * Corriente directa (ánodo a cátodo) de cada diodo en un punto de operación, por id de
 * componente. Se recalcula con el mismo modelo que usó el simulador a partir de la
 * tensión entre sus redes.
 */
export function opDiodeCurrents(circuit: AnalogCircuit, result: AnalogResult): Map<string, number> {
  const out = new Map<string, number>();
  if (result.analysis !== 'op') return out;
  const v = (net: string): number => (net === GROUND ? 0 : (result.voltages[net]?.[0] ?? Number.NaN));
  for (const e of circuit.elements) {
    if (e.kind !== 'D') continue;
    const i = diodeCurrent(e.model, v(e.a) - v(e.k));
    if (!Number.isFinite(i)) continue;
    out.set(e.componentId, (out.get(e.componentId) ?? 0) + i);
    if (e.part !== undefined) out.set(`${e.componentId}:${e.part}`, i);
  }
  return out;
}

/** rpm de cada motor y tensión de cada zumbador en un punto de operación, por componente. */
export function opIndicators(circuit: AnalogCircuit, result: AnalogResult): Map<string, number> {
  const out = new Map<string, number>();
  if (result.analysis !== 'op') return out;
  const v = (net: string): number => (net === GROUND ? 0 : (result.voltages[net]?.[0] ?? Number.NaN));
  for (const ind of circuit.indicators ?? []) out.set(ind.componentId, indicatorValue(ind, v(ind.plus) - v(ind.minus)));
  return out;
}

/** Tensión de cada red respecto a tierra en un punto de operación. */
export function netVoltages(result: AnalogResult): Map<string, number> {
  const out = new Map<string, number>();
  if (result.analysis !== 'op') return out;
  for (const [net, v] of Object.entries(result.voltages)) {
    const x = v[0];
    if (x !== undefined) out.set(net, x);
  }
  return out;
}

/** Corriente con la que un LED da su brillo nominal. */
export const LED_FULL_CURRENT = 0.02;
/** Por debajo de esta corriente el LED se considera apagado. */
export const LED_VISIBLE_CURRENT = 1e-4;
/** Corriente máxima continua de un LED de 5 mm típico. */
export const LED_MAX_CURRENT = 0.03;

/**
 * Brillo relativo (0 a 1) de un LED según su corriente directa. La luz emitida es casi
 * proporcional a la corriente; la raíz aproxima la respuesta del ojo para que 1 mA se vea.
 */
export function ledBrightness(current: number): number {
  if (Number.isNaN(current) || current < LED_VISIBLE_CURRENT) return 0;
  return Math.min(1, Math.sqrt(current / LED_FULL_CURRENT));
}
