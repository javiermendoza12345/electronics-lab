import { GROUND, noiseTones, waveValue, type AmStation, type AnalogCircuit, type FmStation, type NoiseTone, type AnalogResult, type Element } from '../ir.js';
import { VT } from '../models.js';
import { GMIN_RESISTANCE } from '../spice.js';
import { bjtEval, bjtVcrit, bjtVt, fetlim, limvds, mosEval, mosVon, opampEval, switchEval } from './devices.js';
import { DenseSystem, SingularMatrixError } from './linear.js';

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
}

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
  for (const e of c.elements) if (e.kind === 'V' || e.kind === 'L' || e.kind === 'OA' || e.kind === 'XF') branch.set(e.name, next++);
  return { size: next, nodeCount, node: (id) => (id === GROUND ? -1 : (index.get(id) ?? -1)), branch, internal };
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
  | { readonly kind: 'dc'; readonly scale: number }
  | { readonly kind: 'tran'; readonly t: number; readonly h: number; readonly method: Method; readonly state: Dynamic };

export const at = (x: Float64Array, i: number): number => (i < 0 ? 0 : (x[i] ?? 0));

function stampConductance(sys: DenseSystem, a: number, b: number, g: number): void {
  sys.add(a, a, g);
  sys.add(b, b, g);
  sys.add(a, b, -g);
  sys.add(b, a, -g);
}

/** Corriente `i` que sale del nodo `a` y entra en el nodo `b` a través del elemento. */
function stampCurrent(sys: DenseSystem, a: number, b: number, i: number): void {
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
  sys: DenseSystem,
  terminals: readonly number[],
  currents: readonly number[],
  deriv: readonly (readonly number[])[],
  controls: readonly ControlVoltage[],
  t: number,
): void {
  terminals.forEach((k, i) => {
    let rhs = currents[i] ?? 0;
    controls.forEach((c, m) => {
      const g = deriv[i]?.[m] ?? 0;
      sys.add(k, c.plus, g * t);
      sys.add(k, c.minus, -g * t);
      rhs -= g * c.v;
    });
    sys.addRhs(k, -rhs);
  });
}

const NONLINEAR: ReadonlySet<Element['kind']> = new Set(['D', 'Q', 'M', 'OA', 'G']);

export class Solver {
  readonly #c: AnalogCircuit;
  readonly #l: Layout;
  readonly #sys: DenseSystem;
  readonly #maxIter: number;
  /** Tensión de unión de cada diodo en la última linealización. */
  readonly #vd = new Map<string, number>();
  /** Tensiones de control limitadas de transistores: [vbe, vbc] o [vgs, vds]. */
  readonly #lim = new Map<string, readonly [number, number]>();
  /** Resistencias cambiadas en tiempo real (pulsadores, potenciómetros). */
  readonly #resistance = new Map<string, number>();
  /** Estado de cada pin de MCU: conductancia a su tensión de Thevenin. */
  readonly #pins = new Map<string, PinDrive>();
  /** Portadoras del ruido de cada antena, calculadas una sola vez. */
  readonly #noise = new Map<string, readonly NoiseTone[]>();

  constructor(circuit: AnalogCircuit, options: MnaOptions) {
    const spice = circuit.elements.find((e) => e.kind === 'X');
    if (spice) throw new MnaError('INVALID_ANALYSIS', `${spice.name}: las piezas con modelo SPICE propio solo se simulan con ngspice.`);
    this.#c = circuit;
    for (const e of circuit.elements) if (e.kind === 'V' && e.noise) this.#noise.set(e.name, noiseTones(e.noise));
    this.#l = layout(circuit);
    this.#sys = new DenseSystem(this.#l.size);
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

  setPin(name: string, drive: PinDrive): void {
    this.#pins.set(name, drive);
  }

  /** Tensión de unión con la que se linealizó por última vez cada diodo. */
  junctionVoltage(name: string): number {
    return this.#vd.get(name) ?? 0;
  }

  #stamp(x: Float64Array, mode: Mode): void {
    const sys = this.#sys;
    const { node, branch, internal } = this.#l;
    sys.clear();
    for (let i = 0; i < this.#c.nodes.length; i++) sys.add(i, i, NODE_GMIN);

    for (const e of this.#c.elements) {
      switch (e.kind) {
        case 'R':
          stampConductance(sys, node(e.a), node(e.b), 1 / (this.#resistance.get(e.name) ?? e.value));
          break;
        case 'P': {
          const d = this.#pins.get(e.name);
          if (d && d.g > 0) {
            const k = node(e.node);
            sys.add(k, k, d.g);
            sys.addRhs(k, d.g * d.v);
          }
          break;
        }
        case 'C': {
          if (mode.kind === 'dc') break;
          const v0 = mode.state.vC.get(e.name) ?? 0;
          const i0 = mode.state.iC.get(e.name) ?? 0;
          const g = (mode.method === 'trap' ? 2 : 1) * (e.value / mode.h);
          const ieq = mode.method === 'trap' ? -g * v0 - i0 : -g * v0;
          stampConductance(sys, node(e.a), node(e.b), g);
          stampCurrent(sys, node(e.a), node(e.b), ieq);
          break;
        }
        case 'L': {
          const k = branch.get(e.name) ?? -1;
          const a = node(e.a);
          const b = node(e.b);
          sys.add(a, k, 1);
          sys.add(b, k, -1);
          sys.add(k, a, 1);
          sys.add(k, b, -1);
          if (mode.kind === 'tran') {
            const i0 = mode.state.iL.get(e.name) ?? 0;
            const v0 = mode.state.vL.get(e.name) ?? 0;
            const r = (mode.method === 'trap' ? 2 : 1) * (e.value / mode.h);
            sys.add(k, k, -r);
            sys.addRhs(k, mode.method === 'trap' ? -r * i0 - v0 : -r * i0);
          }
          break;
        }
        case 'V': {
          const k = branch.get(e.name) ?? -1;
          const p = node(e.p);
          const n = node(e.n);
          sys.add(p, k, 1);
          sys.add(n, k, -1);
          sys.add(k, p, 1);
          sys.add(k, n, -1);
          sys.addRhs(k, sourceValue(e, mode, this.#noise.get(e.name)));
          break;
        }
        case 'I': {
          const value = mode.kind === 'dc' ? e.dc * mode.scale : e.dc;
          stampCurrent(sys, node(e.p), node(e.n), value);
          break;
        }
        case 'D': {
          const k = node(e.k);
          const ai = internal.get(e.name) ?? node(e.a);
          if (e.model.rs > 0) stampConductance(sys, node(e.a), ai, 1 / e.model.rs);
          const vt = nvt(e);
          const vd = pnjlim(at(x, ai) - at(x, k), this.#vd.get(e.name) ?? 0, vt, vcrit(e));
          this.#vd.set(e.name, vd);
          const ex = Math.exp(Math.min(vd / vt, 700));
          const id = e.model.is * (ex - 1) + JUNCTION_GMIN * vd;
          const gd = (e.model.is * ex) / vt + JUNCTION_GMIN;
          stampConductance(sys, ai, k, gd);
          stampCurrent(sys, ai, k, id - gd * vd);
          break;
        }
        case 'Q':
          this.#stampBjt(x, e);
          break;
        case 'M':
          this.#stampMos(x, e);
          break;
        case 'G': {
          const [a, b, cp, cn] = [node(e.a), node(e.b), node(e.cp), node(e.cn)];
          const vab = at(x, a) - at(x, b);
          const vc = at(x, cp) - at(x, cn);
          const f = switchEval(e, vab, vc);
          stampLinearized(sys, [a, b], [f.i, -f.i], [f.d, [-f.d[0], -f.d[1]]], [
            { plus: a, minus: b, v: vab },
            { plus: cp, minus: cn, v: vc },
          ], 1);
          break;
        }
        case 'XF': {
          // Fila k: V(p2) − V(n2) − (V(p1) − V(n1))/n = 0; la corriente ib entra por p2 y
          // por el primario entra −ib/n, de modo que la potencia se conserva.
          const k = branch.get(e.name) ?? -1;
          const [p1, n1, p2, n2] = [node(e.p1), node(e.n1), node(e.p2), node(e.n2)];
          const inv = 1 / e.ratio;
          sys.add(p2, k, 1);
          sys.add(n2, k, -1);
          sys.add(p1, k, -inv);
          sys.add(n1, k, inv);
          sys.add(k, p2, 1);
          sys.add(k, n2, -1);
          sys.add(k, p1, -inv);
          sys.add(k, n1, inv);
          break;
        }
        case 'OA': {
          const k = branch.get(e.name) ?? -1;
          const out = node(e.out);
          sys.add(out, k, 1);
          sys.add(k, out, 1);
          const pins = [node(e.p), node(e.n), node(e.vcc), node(e.vee)];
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
  #controls(x: Float64Array, e: Extract<Element, { kind: 'Q' | 'M' }>): [number, number] {
    const { node } = this.#l;
    const v = (id: string): number => at(x, node(id));
    if (e.kind === 'Q') {
      const t = e.model.polarity === 'npn' ? 1 : -1;
      return [t * (v(e.b) - v(e.e)), t * (v(e.b) - v(e.c))];
    }
    const t = e.model.polarity === 'nmos' ? 1 : -1;
    return [t * (v(e.g) - v(e.s)), t * (v(e.d) - v(e.s))];
  }

  #stampBjt(x: Float64Array, e: Extract<Element, { kind: 'Q' }>): void {
    const { node } = this.#l;
    const t = e.model.polarity === 'npn' ? 1 : -1;
    const [vbeNew, vbcNew] = this.#controls(x, e);
    const [vbeOld, vbcOld] = this.#lim.get(e.name) ?? [0, 0];
    const vcrit = bjtVcrit(e.model);
    const vt = bjtVt(e.model);
    const vbe = pnjlim(vbeNew, vbeOld, vt, vcrit);
    const vbc = pnjlim(vbcNew, vbcOld, vt, vcrit);
    this.#lim.set(e.name, [vbe, vbc]);
    const q = bjtEval(e.model, vbe, vbc);
    const [c, b, em] = [node(e.c), node(e.b), node(e.e)];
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

  #stampMos(x: Float64Array, e: Extract<Element, { kind: 'M' }>): void {
    const { node } = this.#l;
    const t = e.model.polarity === 'nmos' ? 1 : -1;
    const [vgsNew, vdsNew] = this.#controls(x, e);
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
    const [d, g, src] = [node(e.d), node(e.g), node(e.s)];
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
    const nonlinear = this.#c.elements.some((e) => NONLINEAR.has(e.kind));
    for (let it = 0; it < this.#maxIter; it++) {
      this.#stamp(x, mode);
      const next = this.#solveLinear();
      if (!nonlinear) return next;
      const tol = it < STRICT_ITERATIONS ? STRICT : SPICE;
      if (it > 0 && converged(x, next, tol) && this.#junctionsSettled(next, tol)) return next;
      x = next;
    }
    return null;
  }

  #junctionsSettled(x: Float64Array, tol: Tolerance): boolean {
    const close = (v: number, old: number): boolean => Math.abs(v - old) <= tol.abs + tol.rel * Math.abs(v);
    for (const e of this.#c.elements) {
      if (e.kind === 'Q' || e.kind === 'M') {
        const old = this.#lim.get(e.name) ?? [0, 0];
        const [a, b] = this.#controls(x, e);
        if (!close(a, old[0]) || !close(b, old[1])) return false;
        continue;
      }
      if (e.kind !== 'D') continue;
      const ai = this.#l.internal.get(e.name) ?? this.#l.node(e.a);
      const vd = at(x, ai) - at(x, this.#l.node(e.k));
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

  operatingPoint(): Float64Array {
    const zero: Float64Array = new Float64Array(this.#l.size);
    this.#vd.clear();
    this.#lim.clear();
    const direct = this.#newton(zero, { kind: 'dc', scale: 1 });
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
      const next = this.#newton(x, { kind: 'dc', scale: target });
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
    const { node, branch } = this.#l;
    for (const e of this.#c.elements) {
      if (e.kind === 'C') {
        const v = at(x, node(e.a)) - at(x, node(e.b));
        const v0 = state.vC.get(e.name) ?? 0;
        const i0 = state.iC.get(e.name) ?? 0;
        const g = (method === 'trap' ? 2 : 1) * (e.value / h);
        state.iC.set(e.name, method === 'trap' ? g * (v - v0) - i0 : g * (v - v0));
        state.vC.set(e.name, v);
      } else if (e.kind === 'L') {
        state.iL.set(e.name, at(x, branch.get(e.name) ?? -1));
        state.vL.set(e.name, at(x, node(e.a)) - at(x, node(e.b)));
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
