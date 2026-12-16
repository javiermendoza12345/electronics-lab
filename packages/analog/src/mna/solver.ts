import { GROUND, type AnalogCircuit, type AnalogResult, type Element } from '../ir.js';
import { VT } from '../models.js';
import { GMIN_RESISTANCE } from '../spice.js';
import { DenseSystem, SingularMatrixError } from './linear.js';

/**
 * Solver MNA (análisis nodal modificado) propio, para análisis rápidos e interactivos.
 * Resuelve exactamente el mismo circuito que la netlist de ngspice: mismas resistencias
 * GMIN a tierra, mismo modelo de diodo (Shockley + RS + GMIN en paralelo con la unión) y
 * condiciones iniciales tipo `uic` en el transitorio.
 *
 * - Punto de operación: Newton-Raphson con limitación de la tensión de unión (pnjlim de
 *   SPICE) y, si no converge, escalado progresivo de las fuentes.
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
const RELTOL = 1e-9;
const VNTOL = 1e-12;

/** Pin de MCU visto desde el circuito: conductancia `g` (S) hacia una fuente de `v` voltios. */
export interface PinDrive {
  readonly g: number;
  readonly v: number;
}

export interface Layout {
  readonly size: number;
  readonly nodeCount: number;
  readonly node: (id: string) => number;
  /** Fila de la corriente de rama de cada fuente de tensión y bobina. */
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
  for (const e of c.elements) if (e.kind === 'V' || e.kind === 'L') branch.set(e.name, next++);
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

function sourceValue(e: Extract<Element, { kind: 'V' }>, mode: Mode): number {
  if (mode.kind === 'dc' || !e.sine) return mode.kind === 'dc' ? e.dc * mode.scale : e.dc;
  const s = e.sine;
  return s.offset + s.amplitude * Math.sin(2 * Math.PI * s.frequency * mode.t + (s.phaseDeg * Math.PI) / 180);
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

export class Solver {
  readonly #c: AnalogCircuit;
  readonly #l: Layout;
  readonly #sys: DenseSystem;
  readonly #maxIter: number;
  /** Tensión de unión de cada diodo en la última linealización. */
  readonly #vd = new Map<string, number>();
  /** Resistencias cambiadas en tiempo real (pulsadores, potenciómetros). */
  readonly #resistance = new Map<string, number>();
  /** Estado de cada pin de MCU: conductancia a su tensión de Thevenin. */
  readonly #pins = new Map<string, PinDrive>();

  constructor(circuit: AnalogCircuit, options: MnaOptions) {
    this.#c = circuit;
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
          sys.addRhs(k, sourceValue(e, mode));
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
      }
    }
  }

  /** Newton-Raphson desde `x0`. Devuelve null si no converge. */
  #newton(x0: Float64Array, mode: Mode): Float64Array | null {
    let x = x0;
    const hasDiodes = this.#c.elements.some((e) => e.kind === 'D');
    for (let it = 0; it < this.#maxIter; it++) {
      this.#stamp(x, mode);
      const next = this.#solveLinear();
      if (!hasDiodes) return next;
      if (it > 0 && converged(x, next) && this.#junctionsSettled(next)) return next;
      x = next;
    }
    return null;
  }

  #junctionsSettled(x: Float64Array): boolean {
    for (const e of this.#c.elements) {
      if (e.kind !== 'D') continue;
      const ai = this.#l.internal.get(e.name) ?? this.#l.node(e.a);
      const vd = at(x, ai) - at(x, this.#l.node(e.k));
      if (Math.abs(vd - (this.#vd.get(e.name) ?? 0)) > VNTOL + RELTOL * Math.abs(vd)) return false;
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
    const direct = this.#newton(zero, { kind: 'dc', scale: 1 });
    if (direct) return direct;
    // Escalado de fuentes: se sube la excitación poco a poco reutilizando cada solución.
    let x: Float64Array = zero;
    this.#vd.clear();
    for (let s = 1; s <= 20; s++) {
      const next = this.#newton(x, { kind: 'dc', scale: s / 20 });
      if (!next) throw new MnaError('NO_CONVERGENCE', 'El punto de operación no converge.');
      x = next;
    }
    return x;
  }

  /** Un paso de tiempo; devuelve la solución en t. */
  step(x: Float64Array, t: number, h: number, method: Method, state: Dynamic): Float64Array {
    const next = this.#newton(x, { kind: 'tran', t, h, method, state });
    if (!next) throw new MnaError('NO_CONVERGENCE', `El transitorio no converge en t = ${t.toPrecision(4)} s. Prueba un paso menor.`);
    return next;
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

function converged(a: Float64Array, b: Float64Array): boolean {
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (Math.abs(x - y) > VNTOL + RELTOL * Math.max(Math.abs(x), Math.abs(y))) return false;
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
    x = solver.step(x, t, h, method, state);
    solver.advance(x, h, method, state);
    rows.push(x);
    axis[k] = t;
  }
  return collect(circuit, solver.layout, rows, axis, 'tran');
}
