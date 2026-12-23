import { GROUND, noiseTones, waveValue, type AmStation, type AnalogCircuit, type FmStation, type NoiseTone, type AnalogResult, type Element } from '../ir.js';
import { VT } from '../models.js';
import { GMIN_RESISTANCE } from '../spice.js';
import { bjtEval, bjtVcrit, bjtVt, fetlim, limvds, mosEval, mosVon, opampEval, switchEval, tableEval } from './devices.js';
import { DenseSystem, SingularMatrixError, type LinearSystem } from './linear.js';
import { SparseSystem } from './sparse.js';

/**
 * Solver MNA (análisis nodal modificado) propio, para análisis rápidos e interactivos.
 * Resuelve exactamente el mismo circuito que la netlist de ngspice: mismas resistencias
 * GMIN a tierra, mismo modelo de diodo (Shockley + RS + GMIN en paralelo con la unión) y
 * condiciones iniciales tipo `uic` en el transitorio.
 *
 * - Transistores bipolares y MOSFET con las ecuaciones de ngspice (ver devices.ts) y el
 *   operacional como fuente de tensión no lineal, igual que la fuente B de su netlist.
 * - Punto de operación: Newton-Raphson con limitación de las tensiones de unión y de
 *   puerta (pnjlim, fetlim y limvds de SPICE) y, si no converge, escalado progresivo de
 *   las fuentes.
 * - Transitorio: paso fijo; el primer paso por Euler implícito y el resto por la regla
 *   trapezoidal (el mismo par de métodos que usa ngspice por defecto).
 */

export type MnaErrorCode = 'SINGULAR' | 'NO_CONVERGENCE' | 'TOO_MANY_POINTS' | 'INVALID_ANALYSIS';

export class MnaError extends Error {
  override readonly name = 'MnaError';
  constructor(
    readonly code: MnaErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface MnaOptions {
  readonly maxIterations?: number;
  readonly maxPoints?: number;
  /** Número de incógnitas a partir del cual se usa la matriz dispersa. */
  readonly sparseFrom?: number;
}

const SPARSE_FROM = 30;

/** Conductancia que mantiene descargada la memoria de un tiristor (S), la de su propia fuga y pasos en que se suelta. */
const LATCH_HOLD = 1e3;
const LATCH_LEAK = 1e-5;
const RELEASE_STEPS = 20;
const NODE_GMIN = 1 / GMIN_RESISTANCE;
export const JUNCTION_GMIN = 1e-12; // GMIN de ngspice en paralelo con cada unión
/**
 * Tolerancias de convergencia. Se busca primero una solución mucho más precisa que la de
 * ngspice; si el redondeo no deja bajar de ahí (circuitos con conductancias muy dispares,
 * como la inercia de un motor), tras {@link STRICT_ITERATIONS} iteraciones basta con las
 * tolerancias por defecto de ngspice (RELTOL = 1e-3, VNTOL = 1 µV).
 */
interface Tolerance {
  readonly rel: number;
  readonly abs: number;
}
const STRICT: Tolerance = { rel: 1e-9, abs: 1e-12 };
const SPICE: Tolerance = { rel: 1e-3, abs: 1e-6 };
const STRICT_ITERATIONS = 50;
/** Veces que un paso de transitorio que no converge puede partirse por la mitad. */
const MAX_HALVINGS = 12;

/** Paso inicial y mínimo del escalado de fuentes, como fracción de la excitación total. */
const SOURCE_STEP = 1 / 20;
const MIN_SOURCE_STEP = SOURCE_STEP / 2 ** 10;

/** Pin de MCU visto desde el circuito: conductancia `g` (S) hacia una fuente de `v` voltios. */
export interface PinDrive {
  readonly g: number;
  readonly v: number;
}

export interface Layout {
  readonly size: number;
  readonly nodeCount: number;
  readonly node: (id: string) => number;
  /** Fila de la corriente de rama de cada fuente de tensión, bobina y salida de operacional. */
  readonly branch: ReadonlyMap<string, number>;
  /** Nodo interno ánodo-unión de cada diodo con RS > 0. */
  readonly internal: ReadonlyMap<string, number>;
}

function layout(c: AnalogCircuit): Layout {
  const index = new Map<string, number>();
  c.nodes.forEach((n, i) => index.set(n, i));
  let next = c.nodes.length;
  const internal = new Map<string, number>();
  for (const e of c.elements) if (e.kind === 'D' && e.model.rs > 0) internal.set(e.name, next++);
  const nodeCount = next;
  const branch = new Map<string, number>();
  for (const e of c.elements) if (e.kind === 'V' || e.kind === 'L' || e.kind === 'OA' || e.kind === 'XF' || e.kind === 'T') branch.set(e.name, next++);
  return { size: next, nodeCount, node: (id) => (id === GROUND ? -1 : (index.get(id) ?? -1)), branch, internal };
}

/** Nodos de cada elemento, en el orden en que los estampa `#stamp`. */
function terminals(e: Element): readonly string[] {
  switch (e.kind) {
    case 'R':
    case 'C':
    case 'L':
    case 'F':
      return [e.a, e.b];
    case 'T':
      return [e.p, e.n, e.cp, e.cn];
    case 'P':
      return [e.node];
    case 'V':
    case 'I':
      return [e.p, e.n];
    case 'D':
      return [e.a, e.k];
    case 'Q':
      return [e.c, e.b, e.e];
    case 'M':
      return [e.d, e.g, e.s];
    case 'G':
      return [e.a, e.b, e.cp, e.cn];
    case 'XF':
      return [e.p1, e.n1, e.p2, e.n2];
    case 'OA':
      return [e.out, e.p, e.n, e.vcc, e.vee];
    case 'X':
      return [];
  }
}

/** Elemento con sus filas ya resueltas: el estampado se repite en cada iteración de cada paso. */
interface Placed {
  readonly e: Element;
  readonly nodes: readonly number[];
  /** Fila de su corriente de rama (o de la que la controla), o −1. */
  readonly branch: number;
  /** Tensión crítica de sus uniones (diodos y bipolares), que es constante. */
  readonly vcrit: number;
}

function place(e: Element, l: Layout): Placed {
  let v = 0;
  if (e.kind === 'D') v = vcrit(e);
  else if (e.kind === 'Q') v = bjtVcrit(e.model);
  return { e, nodes: terminals(e).map(l.node), branch: l.branch.get(e.kind === 'F' ? e.source : e.name) ?? -1, vcrit: v };
}

export type Method = 'be' | 'trap';

/** Estado dinámico entre pasos de tiempo. */
export interface Dynamic {
  readonly vC: Map<string, number>;
  readonly iC: Map<string, number>;
  readonly vL: Map<string, number>;
  readonly iL: Map<string, number>;
}

type Mode =
  | { readonly kind: 'dc'; readonly scale: number; /** Conductancia (S) que descarga la memoria de los tiristores. */ readonly hold?: number }
  | { readonly kind: 'tran'; readonly t: number; readonly h: number; readonly method: Method; readonly state: Dynamic };

export const at = (x: Float64Array, i: number): number => (i < 0 ? 0 : (x[i] ?? 0));

function stampConductance(sys: LinearSystem, a: number, b: number, g: number): void {
  sys.add(a, a, g);
  sys.add(b, b, g);
  sys.add(a, b, -g);
  sys.add(b, a, -g);
}

/** Corriente `i` que sale del nodo `a` y entra en el nodo `b` a través del elemento. */
function stampCurrent(sys: LinearSystem, a: number, b: number, i: number): void {
  sys.addRhs(a, -i);
  sys.addRhs(b, i);
}

function sourceValue(e: Extract<Element, { kind: 'V' }>, mode: Mode, noise: readonly NoiseTone[] = []): number {
  if (mode.kind === 'dc') return e.dc * mode.scale;
  if (e.am || e.fm || e.noise) return e.dc + amValue(e.am ?? [], mode.t) + fmValue(e.fm ?? [], mode.t) + noiseValue(noise, mode.t);
  if (e.wave) return waveValue(e.wave, mode.t);
  if (!e.sine) return e.dc;
  const s = e.sine;
  return s.offset + s.amplitude * Math.sin(2 * Math.PI * s.frequency * mode.t + (s.phaseDeg * Math.PI) / 180);
}

/** Suma de las emisoras de AM en el instante t (la misma expresión que la fuente B de ngspice). */
export function amValue(stations: readonly AmStation[], t: number): number {
  let v = 0;
  for (const s of stations) v += s.amplitude * (1 + s.depth * Math.sin(2 * Math.PI * s.audio * t)) * Math.sin(2 * Math.PI * s.carrier * t);
  return v;
}

/** Suma de las emisoras de FM en el instante t (la misma expresión que la fuente B de ngspice). */
export function fmValue(stations: readonly FmStation[], t: number): number {
  let v = 0;
  for (const s of stations) v += s.amplitude * Math.sin(2 * Math.PI * s.carrier * t + (s.deviation / s.audio) * Math.sin(2 * Math.PI * s.audio * t));
  return v;
}

/** Suma de las portadoras del ruido de una antena en el instante t. */
export function noiseValue(tones: readonly NoiseTone[], t: number): number {
  let v = 0;
  for (const s of tones) {
    let phase = 2 * Math.PI * s.frequency * t + s.phase;
    for (const w of s.wander) phase += w.index * Math.sin(2 * Math.PI * w.rate * t + w.shift);
    v += s.amplitude * Math.sin(phase);
  }
  return v;
}

const nvt = (e: Extract<Element, { kind: 'D' }>): number => e.model.n * VT;
const vcrit = (e: Extract<Element, { kind: 'D' }>): number => nvt(e) * Math.log(nvt(e) / (Math.SQRT2 * e.model.is));

/** Limitación de la tensión de unión entre iteraciones (pnjlim de SPICE). */
export function pnjlim(vnew: number, vold: number, vt: number, vcr: number): number {
  if (vnew > vcr && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return arg > 0 ? vold + vt * Math.log(arg) : vcr;
    }
    return vt * Math.log(vnew / vt);
  }
  return vnew;
}

/** Tensión de control de un dispositivo: t·(V(plus) − V(minus)), ya limitada. */
interface ControlVoltage {
  readonly plus: number;
  readonly minus: number;
  readonly v: number;
}

/**
 * Estampa las corrientes que entran en un dispositivo por cada terminal, linealizadas
 * respecto a sus tensiones de control: I_k ≈ I_k0 + Σ dI_k/dv_m·(v_m − v_m0), con
 * v_m = t·(V(plus) − V(minus)) y t la polaridad (+1 o −1).
 */
function stampLinearized(
  sys: LinearSystem,
  rows: readonly number[],
  currents: readonly number[],
  deriv: readonly (readonly number[])[],
  controls: readonly ControlVoltage[],
  t: number,
): void {
  for (let i = 0; i < rows.length; i++) {
    const k = rows[i] ?? -1;
    let rhs = currents[i] ?? 0;
    for (let m = 0; m < controls.length; m++) {
      const c = controls[m];
      if (!c) continue;
      const g = deriv[i]?.[m] ?? 0;
      sys.add(k, c.plus, g * t);
      sys.add(k, c.minus, -g * t);
      rhs -= g * c.v;
    }
    sys.addRhs(k, -rhs);
  }
}

const NONLINEAR: ReadonlySet<Element['kind']> = new Set(['D', 'Q', 'M', 'OA', 'G', 'T']);

export class Solver {
  readonly #c: AnalogCircuit;
  readonly #l: Layout;
  readonly #placed: readonly Placed[];
  readonly #nonlinear: boolean;
  readonly #sys: LinearSystem;
  readonly #maxIter: number;
  /** Tensión de unión de cada diodo en la última linealización. */
  readonly #vd = new Map<string, number>();
  /** Tensiones de control limitadas de transistores: [vbe, vbc] o [vgs, vds]. */
  readonly #lim = new Map<string, readonly [number, number]>();
  /** Resistencias cambiadas en tiempo real (pulsadores, potenciómetros). */
  readonly #resistance = new Map<string, number>();
  /** Corrientes de fuentes cambiadas en tiempo real (la luz de un panel solar). */
  readonly #current = new Map<string, number>();
  /** Estado de cada pin de MCU: conductancia a su tensión de Thevenin. */
  readonly #pins = new Map<string, PinDrive>();
  /** Portadoras del ruido de cada antena, calculadas una sola vez. */
  readonly #noise = new Map<string, readonly NoiseTone[]>();

  constructor(circuit: AnalogCircuit, options: MnaOptions) {
    const spice = circuit.elements.find((e) => e.kind === 'X');
    if (spice) throw new MnaError('INVALID_ANALYSIS', `${spice.name}: las piezas con modelo SPICE propio solo se simulan con ngspice.`);
    this.#c = circuit;
    for (const e of circuit.elements) if (e.kind === 'V' && e.noise) this.#noise.set(e.name, noiseTones(e.noise));
    const l = layout(circuit);
    this.#l = l;
    this.#placed = circuit.elements.map((e) => place(e, l));
    this.#nonlinear = circuit.elements.some((e) => NONLINEAR.has(e.kind));
    this.#sys = this.#l.size >= (options.sparseFrom ?? SPARSE_FROM) ? new SparseSystem(this.#l.size) : new DenseSystem(this.#l.size);
    this.#maxIter = options.maxIterations ?? 150;
  }

  get layout(): Layout {
    return this.#l;
  }

  get circuit(): AnalogCircuit {
    return this.#c;
  }

  /** Cambia el valor de una resistencia R del circuito (no su topología). */
  setResistance(name: string, ohms: number): void {
    this.#resistance.set(name, ohms);
  }

  /** Cambia el valor de una fuente de corriente I. */
  setCurrent(name: string, amps: number): void {
    this.#current.set(name, amps);
  }

  setPin(name: string, drive: PinDrive): void {
    this.#pins.set(name, drive);
  }

  /** Tensión de unión con la que se linealizó por última vez cada diodo. */
  junctionVoltage(name: string): number {
    return this.#vd.get(name) ?? 0;
  }

  #stamp(x: Float64Array, mode: Mode): void {
    const sys = this.#sys;
    const { internal } = this.#l;
    sys.clear();
    for (let i = 0; i < this.#c.nodes.length; i++) sys.add(i, i, NODE_GMIN);

    for (const placed of this.#placed) {
      const { e, nodes, branch: k } = placed;
      const [n0 = -1, n1 = -1] = nodes;
      switch (e.kind) {
        case 'R':
          stampConductance(sys, n0, n1, 1 / (this.#resistance.get(e.name) ?? e.value));
          break;
        case 'P': {
          const d = this.#pins.get(e.name);
          if (d && d.g > 0) {
            sys.add(n0, n0, d.g);
            sys.addRhs(n0, d.g * d.v);
          }
          break;
        }
        case 'C': {
          if (mode.kind === 'dc') {
            if (mode.hold && e.latch) stampConductance(sys, n0, n1, mode.hold);
            break;
          }
          const v0 = mode.state.vC.get(e.name) ?? 0;
          const i0 = mode.state.iC.get(e.name) ?? 0;
          const g = (mode.method === 'trap' ? 2 : 1) * (e.value / mode.h);
          const ieq = mode.method === 'trap' ? -g * v0 - i0 : -g * v0;
          stampConductance(sys, n0, n1, g);
          stampCurrent(sys, n0, n1, ieq);
          break;
        }
        case 'L': {
          sys.add(n0, k, 1);
          sys.add(n1, k, -1);
          sys.add(k, n0, 1);
          sys.add(k, n1, -1);
          if (mode.kind === 'tran') {
            const i0 = mode.state.iL.get(e.name) ?? 0;
            const v0 = mode.state.vL.get(e.name) ?? 0;
            const r = (mode.method === 'trap' ? 2 : 1) * (e.value / mode.h);
            sys.add(k, k, -r);
            sys.addRhs(k, mode.method === 'trap' ? -r * i0 - v0 : -r * i0);
          }
          break;
        }
        case 'V':
          sys.add(n0, k, 1);
          sys.add(n1, k, -1);
          sys.add(k, n0, 1);
          sys.add(k, n1, -1);
          sys.addRhs(k, sourceValue(e, mode, this.#noise.get(e.name)));
          break;
        case 'I': {
          const dc = this.#current.get(e.name) ?? e.dc;
          const value = mode.kind === 'dc' ? dc * mode.scale : dc;
          stampCurrent(sys, n0, n1, value);
          break;
        }
        case 'D': {
          const ai = internal.get(e.name) ?? n0;
          if (e.model.rs > 0) stampConductance(sys, n0, ai, 1 / e.model.rs);
          const vt = nvt(e);
          const vd = pnjlim(at(x, ai) - at(x, n1), this.#vd.get(e.name) ?? 0, vt, placed.vcrit);
          this.#vd.set(e.name, vd);
          const ex = Math.exp(Math.min(vd / vt, 700));
          const id = e.model.is * (ex - 1) + JUNCTION_GMIN * vd;
          const gd = (e.model.is * ex) / vt + JUNCTION_GMIN;
          stampConductance(sys, ai, n1, gd);
          stampCurrent(sys, ai, n1, id - gd * vd);
          break;
        }
        case 'Q':
          this.#stampBjt(x, e, placed);
          break;
        case 'M':
          this.#stampMos(x, e, nodes);
          break;
        case 'G': {
          const [, , cp = -1, cn = -1] = nodes;
          const vab = at(x, n0) - at(x, n1);
          const vc = at(x, cp) - at(x, cn);
          const f = switchEval(e, vab, vc);
          stampLinearized(sys, [n0, n1], [f.i, -f.i], [f.d, [-f.d[0], -f.d[1]]], [
            { plus: n0, minus: n1, v: vab },
            { plus: cp, minus: cn, v: vc },
          ], 1);
          break;
        }
        case 'F':
          sys.add(n0, k, e.gain);
          sys.add(n1, k, -e.gain);
          break;
        case 'T': {
          const [, , cp = -1, cn = -1] = nodes;
          const vc = at(x, cp) - at(x, cn);
          const f = tableEval(e.points, vc);
          sys.add(n0, k, 1);
          sys.add(n1, k, -1);
          sys.add(k, n0, 1);
          sys.add(k, n1, -1);
          sys.add(k, cp, -f.d);
          sys.add(k, cn, f.d);
          sys.addRhs(k, f.v - f.d * vc);
          break;
        }
        case 'XF': {
          // Fila k: V(p2) − V(n2) − (V(p1) − V(n1))/n = 0; la corriente ib entra por p2 y
          // por el primario entra −ib/n, de modo que la potencia se conserva.
          const [, , p2 = -1, n2 = -1] = nodes;
          const inv = 1 / e.ratio;
          sys.add(p2, k, 1);
          sys.add(n2, k, -1);
          sys.add(n0, k, -inv);
          sys.add(n1, k, inv);
          sys.add(k, p2, 1);
          sys.add(k, n2, -1);
          sys.add(k, n0, -inv);
          sys.add(k, n1, inv);
          break;
        }
        case 'OA': {
          sys.add(n0, k, 1);
          sys.add(k, n0, 1);
          const pins = nodes.slice(1);
          const v = pins.map((i) => at(x, i));
          const f = opampEval(e.gain, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
          let rhs = f.v;
          pins.forEach((i, j) => {
            const d = f.d[j] ?? 0;
            sys.add(k, i, -d);
            rhs -= d * (v[j] ?? 0);
          });
          sys.addRhs(k, rhs);
          break;
        }
      }
    }
  }

  /** Tensiones de control de un transistor calculadas a partir de la solución `x`. */
  #controls(x: Float64Array, e: Extract<Element, { kind: 'Q' | 'M' }>, nodes: readonly number[]): [number, number] {
    // Bipolar: colector, base, emisor. MOSFET: drenador, puerta, fuente.
    const v0 = at(x, nodes[0] ?? -1);
    const v1 = at(x, nodes[1] ?? -1);
    const v2 = at(x, nodes[2] ?? -1);
    if (e.kind === 'Q') {
      const t = e.model.polarity === 'npn' ? 1 : -1;
      return [t * (v1 - v2), t * (v1 - v0)];
    }
    const t = e.model.polarity === 'nmos' ? 1 : -1;
    return [t * (v1 - v2), t * (v0 - v2)];
  }

  #stampBjt(x: Float64Array, e: Extract<Element, { kind: 'Q' }>, { nodes, vcrit }: Placed): void {
    const t = e.model.polarity === 'npn' ? 1 : -1;
    const [vbeNew, vbcNew] = this.#controls(x, e, nodes);
    const [vbeOld, vbcOld] = this.#lim.get(e.name) ?? [0, 0];
    const vt = bjtVt(e.model);
    const vbe = pnjlim(vbeNew, vbeOld, vt, vcrit);
    const vbc = pnjlim(vbcNew, vbcOld, vt, vcrit);
    this.#lim.set(e.name, [vbe, vbc]);
    const q = bjtEval(e.model, vbe, vbc);
    const [c = -1, b = -1, em = -1] = nodes;
    stampLinearized(
      this.#sys,
      [c, b, em],
      [t * q.ic, t * q.ib, -t * (q.ic + q.ib)],
      [q.dic.map((d) => t * d), q.dib.map((d) => t * d), q.dic.map((d, i) => -t * (d + (q.dib[i] ?? 0)))],
      [
        { plus: b, minus: em, v: vbe },
        { plus: b, minus: c, v: vbc },
      ],
      t,
    );
  }

  #stampMos(x: Float64Array, e: Extract<Element, { kind: 'M' }>, nodes: readonly number[]): void {
    const t = e.model.polarity === 'nmos' ? 1 : -1;
    const [vgsNew, vdsNew] = this.#controls(x, e, nodes);
    const old = this.#lim.get(e.name);
    let vgs = vgsNew;
    let vds = vdsNew;
    if (old) {
      // Igual que mos1load.c: se limita la puerta respecto al terminal que hace de fuente.
      const von = mosVon(e.model);
      if (old[1] >= 0) {
        vgs = fetlim(vgsNew, old[0], von);
        vds = limvds(vgs - (vgsNew - vdsNew), old[1]);
      } else {
        const vgd = fetlim(vgsNew - vdsNew, old[0] - old[1], von);
        vds = -limvds(-(vgsNew - vgd), -old[1]);
        vgs = vgd + vds;
      }
    }
    this.#lim.set(e.name, [vgs, vds]);
    const m = mosEval(e.model, vgs, vds);
    const [d = -1, g = -1, src = -1] = nodes;
    stampLinearized(
      this.#sys,
      [d, src],
      [t * m.id, -t * m.id],
      [m.did.map((v) => t * v), m.did.map((v) => -t * v)],
      [
        { plus: g, minus: src, v: vgs },
        { plus: d, minus: src, v: vds },
      ],
      t,
    );
  }

  /** Newton-Raphson desde `x0`. Devuelve null si no converge. */
  #newton(x0: Float64Array, mode: Mode): Float64Array | null {
    let x = x0;
    for (let it = 0; it < this.#maxIter; it++) {
      this.#stamp(x, mode);
      const next = this.#solveLinear();
      if (!this.#nonlinear) return next;
      const tol = it < STRICT_ITERATIONS ? STRICT : SPICE;
      if (it > 0 && converged(x, next, tol) && this.#junctionsSettled(next, tol)) return next;
      x = next;
    }
    return null;
  }

  #junctionsSettled(x: Float64Array, tol: Tolerance): boolean {
    const close = (v: number, old: number): boolean => Math.abs(v - old) <= tol.abs + tol.rel * Math.abs(v);
    for (const { e, nodes } of this.#placed) {
      if (e.kind === 'Q' || e.kind === 'M') {
        const old = this.#lim.get(e.name) ?? [0, 0];
        const [a, b] = this.#controls(x, e, nodes);
        if (!close(a, old[0]) || !close(b, old[1])) return false;
        continue;
      }
      if (e.kind !== 'D') continue;
      const ai = this.#l.internal.get(e.name) ?? nodes[0] ?? -1;
      const vd = at(x, ai) - at(x, nodes[1] ?? -1);
      if (!close(vd, this.#vd.get(e.name) ?? 0)) return false;
    }
    return true;
  }

  #solveLinear(): Float64Array {
    try {
      return this.#sys.solve();
    } catch (e) {
      if (e instanceof SingularMatrixError) {
        throw new MnaError(
          'SINGULAR',
          'El circuito no tiene solución única: revisa si hay fuentes de tensión en paralelo, un lazo de fuentes ideales o una fuente de corriente sin camino de retorno.',
        );
      }
      throw e;
    }
  }

  /**
   * Con un tiristor hay dos puntos de operación posibles: enganchado y sin enganchar. Vale el
   * que se alcanza al dar tensión, así que primero se resuelve con su memoria descargada y
   * desde ahí se suelta: solo se engancha si la puerta lo dispara.
   */
  operatingPoint(): Float64Array {
    const latches = this.#placed.some(({ e }) => e.kind === 'C' && e.latch);
    if (!latches) return this.#operatingPoint(0);
    let x: Float64Array | null = this.#operatingPoint(LATCH_HOLD);
    // Se suelta poco a poco: de golpe, una iteración que se pase de largo lo engancharía.
    for (let k = 1; x && k <= RELEASE_STEPS; k++) x = this.#newton(x, { kind: 'dc', scale: 1, hold: LATCH_LEAK * (RELEASE_STEPS / k - 1) });
    return x ?? this.#operatingPoint(0);
  }

  #operatingPoint(hold: number): Float64Array {
    const zero: Float64Array = new Float64Array(this.#l.size);
    this.#vd.clear();
    this.#lim.clear();
    const direct = this.#newton(zero, { kind: 'dc', scale: 1, hold });
    if (direct) return direct;
    // Escalado de fuentes: se sube la excitación poco a poco reutilizando cada solución. Un
    // operacional con mucha ganancia que entra en su zona lineal (un regulador, por ejemplo)
    // salta entre sus dos topes si el paso es grande: se parte por la mitad y se reintenta.
    let x: Float64Array = zero;
    this.#vd.clear();
    this.#lim.clear();
    let scale = 0;
    let step = SOURCE_STEP;
    while (scale < 1) {
      const target = Math.min(1, scale + step);
      const [vd, lim] = [new Map(this.#vd), new Map(this.#lim)];
      const next = this.#newton(x, { kind: 'dc', scale: target, hold });
      if (next) {
        x = next;
        scale = target;
        step = Math.min(SOURCE_STEP, step * 2);
        continue;
      }
      step /= 2;
      if (step < MIN_SOURCE_STEP) throw new MnaError('NO_CONVERGENCE', 'El punto de operación no converge.');
      restore(this.#vd, vd);
      restore(this.#lim, lim);
    }
    return x;
  }

  /** Un paso de tiempo; devuelve la solución en t. */
  step(x: Float64Array, t: number, h: number, method: Method, state: Dynamic): Float64Array {
    const next = this.#newton(x, { kind: 'tran', t, h, method, state });
    if (!next) throw new MnaError('NO_CONVERGENCE', `El transitorio no converge en t = ${t.toPrecision(4)} s. Prueba un paso menor.`);
    return next;
  }

  /**
   * Avanza de t − h a t y acepta el paso (actualiza el estado). Si Newton no converge
   * (un comparador que conmuta, un biestable), parte el intervalo en dos pasos de Euler
   * implícito, hasta {@link MAX_HALVINGS} veces.
   */
  stepAndAdvance(x: Float64Array, t: number, h: number, method: Method, state: Dynamic, depth = 0): Float64Array {
    const next = this.#newton(x, { kind: 'tran', t, h, method, state });
    if (next) {
      this.advance(next, h, method, state);
      return next;
    }
    if (depth >= MAX_HALVINGS) throw new MnaError('NO_CONVERGENCE', `El transitorio no converge en t = ${t.toPrecision(4)} s. Prueba un paso menor.`);
    const mid = this.stepAndAdvance(x, t - h / 2, h / 2, 'be', state, depth + 1);
    return this.stepAndAdvance(mid, t, h / 2, 'be', state, depth + 1);
  }

  /** Actualiza el estado de condensadores y bobinas tras aceptar un paso. */
  advance(x: Float64Array, h: number, method: Method, state: Dynamic): void {
    for (const { e, nodes, branch } of this.#placed) {
      const v = at(x, nodes[0] ?? -1) - at(x, nodes[1] ?? -1);
      if (e.kind === 'C') {
        const v0 = state.vC.get(e.name) ?? 0;
        const i0 = state.iC.get(e.name) ?? 0;
        const g = (method === 'trap' ? 2 : 1) * (e.value / h);
        state.iC.set(e.name, method === 'trap' ? g * (v - v0) - i0 : g * (v - v0));
        state.vC.set(e.name, v);
      } else if (e.kind === 'L') {
        state.iL.set(e.name, at(x, branch));
        state.vL.set(e.name, v);
      }
    }
  }
}

/** Deja `target` con el contenido de `saved`. */
function restore<K, V>(target: Map<K, V>, saved: ReadonlyMap<K, V>): void {
  target.clear();
  for (const [k, v] of saved) target.set(k, v);
}

function converged(a: Float64Array, b: Float64Array, tol: Tolerance): boolean {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (Math.abs(x - y) > tol.abs + tol.rel * Math.max(Math.abs(x), Math.abs(y))) return false;
  }
  return true;
}

function collect(c: AnalogCircuit, l: Layout, rows: readonly Float64Array[], axis: Float64Array | null, kind: AnalogResult['analysis']): AnalogResult {
  const voltages: Record<string, Float64Array> = { [GROUND]: new Float64Array(rows.length) };
  for (const id of c.nodes) {
    const idx = l.node(id);
    voltages[id] = Float64Array.from(rows, (x) => at(x, idx));
  }
  const currents: Record<string, Float64Array> = {};
  for (const [name, idx] of l.branch) currents[name] = Float64Array.from(rows, (x) => at(x, idx));
  return { analysis: kind, axis, voltages, currents };
}

export function mnaOperatingPoint(circuit: AnalogCircuit, options: MnaOptions = {}): AnalogResult {
  const solver = new Solver(circuit, options);
  return collect(circuit, solver.layout, [solver.operatingPoint()], null, 'op');
}

/**
 * Tensiones de partida para el punto de operación de ngspice si el circuito tiene tiristores:
 * sin ellas puede encontrar uno enganchado que nadie ha disparado. Null si no hacen falta o si
 * este solver no puede con el circuito.
 */
export function latchGuess(circuit: AnalogCircuit): ReadonlyMap<string, number> | null {
  if (!circuit.elements.some((e) => e.kind === 'C' && e.latch)) return null;
  try {
    const { voltages } = mnaOperatingPoint(circuit);
    return new Map(circuit.nodes.map((n) => [n, voltages[n]?.[0] ?? 0]));
  } catch (e) {
    if (e instanceof MnaError) return null;
    throw e;
  }
}

export function mnaTransient(circuit: AnalogCircuit, step: number, stop: number, options: MnaOptions = {}): AnalogResult {
  if (!(step > 0) || !(stop > 0) || step > stop) throw new MnaError('INVALID_ANALYSIS', 'El paso y el tiempo final deben ser positivos y el paso menor que el final.');
  const steps = Math.round(stop / step);
  if (steps + 1 > (options.maxPoints ?? 1_000_000)) throw new MnaError('TOO_MANY_POINTS', `El transitorio pide ${steps + 1} puntos; aumenta el paso.`);
  const h = stop / steps;
  const solver = new Solver(circuit, options);
  const state: Dynamic = { vC: new Map(), iC: new Map(), vL: new Map(), iL: new Map() };
  for (const e of circuit.elements) {
    if (e.kind === 'C') state.vC.set(e.name, e.ic);
    if (e.kind === 'L') state.iL.set(e.name, e.ic);
  }
  // t = 0: un paso de Euler infinitesimal fija las tensiones de los condensadores y las
  // corrientes de las bobinas a sus valores iniciales sin alterar el estado.
  let x: Float64Array = solver.step(new Float64Array(solver.layout.size), 0, h * 1e-9, 'be', state);
  const rows: Float64Array[] = [x];
  const axis = new Float64Array(steps + 1);
  for (let k = 1; k <= steps; k++) {
    const method: Method = k === 1 ? 'be' : 'trap';
    const t = k * h;
    x = solver.stepAndAdvance(x, t, h, method, state);
    rows.push(x);
    axis[k] = t;
  }
  return collect(circuit, solver.layout, rows, axis, 'tran');
}
