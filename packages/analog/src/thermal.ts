import { bjtEval, mosEval, switchEval } from './mna/devices.js';
import { GROUND, type AnalogCircuit, type AnalogResult, type Element } from './ir.js';
import { diodeCurrent } from './models.js';

/**
 * Análisis térmico en régimen permanente. La potencia que disipa cada pieza sale de las
 * tensiones ya resueltas (con las mismas ecuaciones que usó el simulador) y la temperatura
 * de la unión, del circuito térmico equivalente: Tj = Ta + P·Rth. Sin disipador, Rth es la
 * de la unión al aire (RθJA); con él, RθJC + pasta térmica + disipador.
 * De cómo cambia la pieza al calentarse se ocupa heat.ts.
 */

export interface PackageThermal {
  readonly name: string;
  /** Resistencia térmica de la unión al ambiente, sin disipador (°C/W). */
  readonly junctionToAmbient: number;
  /** De la unión al encapsulado (°C/W); undefined si no admite disipador. */
  readonly junctionToCase?: number;
  /** Temperatura máxima de la unión (°C). */
  readonly maxJunction: number;
  /** Se protege apagándose al calentarse, en vez de quemarse. */
  readonly selfProtected?: boolean;
}

/** Datos típicos de las hojas de datos, por modelo de transistor o diodo y por typeId del regulador. */
export const PACKAGE_THERMAL: Readonly<Record<string, PackageThermal>> = {
  '2N2222': { name: 'TO-92', junctionToAmbient: 200, junctionToCase: 83.3, maxJunction: 150 },
  '2N3904': { name: 'TO-92', junctionToAmbient: 200, junctionToCase: 83.3, maxJunction: 150 },
  '2N3906': { name: 'TO-92', junctionToAmbient: 200, junctionToCase: 83.3, maxJunction: 150 },
  TIP31C: { name: 'TO-220', junctionToAmbient: 62.5, junctionToCase: 3.125, maxJunction: 150 },
  '2N7000': { name: 'TO-92', junctionToAmbient: 312.5, maxJunction: 150 },
  BS250: { name: 'TO-92', junctionToAmbient: 156, maxJunction: 150 },
  IRLZ44N: { name: 'TO-220', junctionToAmbient: 62, junctionToCase: 1.4, maxJunction: 175 },
  BT151: { name: 'TO-220', junctionToAmbient: 60, junctionToCase: 1.3, maxJunction: 125 },
  '2N5064': { name: 'TO-92', junctionToAmbient: 200, junctionToCase: 75, maxJunction: 125 },
  BT136: { name: 'TO-220', junctionToAmbient: 60, junctionToCase: 3, maxJunction: 125 },
  BTA16: { name: 'TO-220', junctionToAmbient: 60, junctionToCase: 2.1, maxJunction: 125 },
  MAC97A8: { name: 'TO-92', junctionToAmbient: 200, junctionToCase: 75, maxJunction: 110 },
  '1N4148': { name: 'DO-35', junctionToAmbient: 350, maxJunction: 175 },
  '1N4007': { name: 'DO-41', junctionToAmbient: 100, maxJunction: 150 },
  'semiconductor.zener': { name: 'DO-35', junctionToAmbient: 300, maxJunction: 175 },
  'power.regulator-7805': { name: 'TO-220', junctionToAmbient: 65, junctionToCase: 5, maxJunction: 125, selfProtected: true },
  'power.regulator-lm317': { name: 'TO-220', junctionToAmbient: 65, junctionToCase: 5, maxJunction: 125, selfProtected: true },
};

/** Resistencia térmica de la pasta o la mica entre el encapsulado y el disipador (°C/W). */
export const CASE_TO_SINK = 0.5;
/** Margen con el que se recomienda trabajar por debajo de la temperatura máxima (°C). */
export const THERMAL_MARGIN = 25;

export type ThermalState = 'ok' | 'hot' | 'over';

export interface ThermalReading {
  /** Temperatura de la unión (°C). */
  readonly junction: number;
  /** `hot`: a menos de {@link THERMAL_MARGIN} °C del máximo; `over`: lo supera. */
  readonly state: ThermalState;
  /**
   * Disipador que la deja con margen (°C/W, cuanto menor, más grande): null si ya va bien
   * como está, 0 si ningún disipador basta.
   */
  readonly heatsinkNeeded: number | null;
}

/** Temperatura de una pieza que disipa `watts`, con un disipador de `heatsink` °C/W (0 = ninguno). */
export function thermalReading(p: PackageThermal, watts: number, ambient: number, heatsink: number): ThermalReading {
  const viaSink = p.junctionToCase !== undefined && heatsink > 0 ? p.junctionToCase + CASE_TO_SINK + heatsink : Number.POSITIVE_INFINITY;
  const junction = ambient + watts * Math.min(p.junctionToAmbient, viaSink);
  const target = p.maxJunction - THERMAL_MARGIN;
  if (junction <= target) return { junction, state: 'ok', heatsinkNeeded: null };
  const sink = p.junctionToCase === undefined ? 0 : (target - ambient) / watts - p.junctionToCase - CASE_TO_SINK;
  return { junction, state: junction > p.maxJunction ? 'over' : 'hot', heatsinkNeeded: Math.max(0, sink) };
}

/**
 * Potencia media que disipa cada pieza (W), por id de componente. En un transitorio es la
 * media de la segunda mitad, ya pasado el arranque; en AC no hay potencia que medir.
 */
export function dissipatedPower(circuit: AnalogCircuit, result: AnalogResult, wanted: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  if (result.analysis === 'ac') return out;
  for (const e of circuit.elements) {
    if (!wanted.has(e.componentId)) continue;
    const p = elementPower(e, (net) => (net === GROUND ? ZERO : (result.voltages[net] ?? ZERO)), (name) => result.currents[name] ?? ZERO);
    if (!p) continue;
    const watts = steadyAverage(p, result.axis);
    if (Number.isFinite(watts)) out.set(e.componentId, (out.get(e.componentId) ?? 0) + watts);
  }
  return out;
}

const ZERO = new Float64Array(1);
const at = (v: Float64Array, i: number): number => v[Math.min(i, v.length - 1)] ?? 0;

/** Media de una magnitud en la segunda mitad de un transitorio (o su valor en un punto de operación). */
export function steadyAverage(p: (i: number) => number, axis: Float64Array | null): number {
  if (!axis || axis.length < 2) return p(0);
  const n = axis.length;
  const from = (axis[n - 1] ?? 0) / 2;
  let energy = 0;
  let time = 0;
  let prev = p(0);
  for (let i = 1; i < n; i++) {
    const t0 = axis[i - 1] ?? 0;
    if (t0 < from) {
      if ((axis[i] ?? 0) >= from) prev = p(i);
      continue;
    }
    const h = (axis[i] ?? 0) - t0;
    const now = p(i);
    energy += ((prev + now) / 2) * h;
    time += h;
    prev = now;
  }
  return time > 0 ? energy / time : p(n - 1);
}

/** Potencia instantánea de un elemento que convierte electricidad en calor. */
function elementPower(e: Element, v: (net: string) => Float64Array, currentOf: (name: string) => Float64Array): ((i: number) => number) | undefined {
  switch (e.kind) {
    case 'R': {
      const [a, b] = [v(e.a), v(e.b)];
      return (i) => (at(a, i) - at(b, i)) ** 2 / e.value;
    }
    case 'D': {
      const [a, k] = [v(e.a), v(e.k)];
      return (i) => {
        const vd = at(a, i) - at(k, i);
        return vd * diodeCurrent(e.model, vd);
      };
    }
    case 'V': {
      // La fuente que fija la tensión de un Zener: lo que absorbe también es calor.
      const [p, n] = [v(e.p), v(e.n)];
      const current = currentOf(e.name);
      return (i) => (at(p, i) - at(n, i)) * at(current, i);
    }
    case 'Q': {
      const s = e.model.polarity === 'npn' ? 1 : -1;
      const [c, b, em] = [v(e.c), v(e.b), v(e.e)];
      return (i) => {
        const vbe = s * (at(b, i) - at(em, i));
        const vbc = s * (at(b, i) - at(c, i));
        const q = bjtEval(e.model, vbe, vbc);
        return q.ic * (vbe - vbc) + q.ib * vbe;
      };
    }
    case 'M': {
      const s = e.model.polarity === 'nmos' ? 1 : -1;
      const [d, g, src] = [v(e.d), v(e.g), v(e.s)];
      return (i) => {
        const vds = s * (at(d, i) - at(src, i));
        return mosEval(e.model, s * (at(g, i) - at(src, i)), vds).id * vds;
      };
    }
    case 'G': {
      const [a, b, cp, cn] = [v(e.a), v(e.b), v(e.cp), v(e.cn)];
      return (i) => {
        const vab = at(a, i) - at(b, i);
        return vab * switchEval(e, vab, at(cp, i) - at(cn, i)).i;
      };
    }
    default:
      return undefined;
  }
}
