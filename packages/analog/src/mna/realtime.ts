import { GROUND, type AnalogCircuit, type Element } from '../ir.js';
import { diodeCurrent } from '../models.js';
import { at, MnaError, Solver, type Dynamic, type PinDrive } from './solver.js';

/**
 * Solver MNA para la co-simulación en tiempo real: avanza el circuito en pasos de tiempo
 * que fija quien lo llama (el bucle del microcontrolador) y permite cambiar, entre pasos,
 * el estado de los pines del MCU y el valor de pulsadores y potenciómetros.
 *
 * Usa Euler implícito en todos los pasos: los pines cambian de forma brusca y la regla
 * trapezoidal oscilaría tras cada flanco. Si el circuito no tiene condensadores, bobinas
 * ni fuentes alternas, solo se vuelve a resolver cuando algo cambia.
 */
export class RealtimeSolver {
  readonly #solver: Solver;
  readonly #state: Dynamic = { vC: new Map(), iC: new Map(), vL: new Map(), iL: new Map() };
  readonly #dynamic: boolean;
  readonly #elements: ReadonlyMap<string, Element>;
  #x: Float64Array;
  #t = 0;
  #dirty = true;
  #solves = 0;

  constructor(circuit: AnalogCircuit) {
    this.#solver = new Solver(circuit, {});
    this.#elements = new Map(circuit.elements.map((e) => [e.name, e]));
    this.#dynamic = circuit.elements.some((e) => e.kind === 'C' || e.kind === 'L' || (e.kind === 'V' && (e.sine !== undefined || e.wave !== undefined || e.am !== undefined || e.fm !== undefined)));
    for (const e of circuit.elements) {
      if (e.kind === 'C') this.#state.vC.set(e.name, e.ic);
      if (e.kind === 'L') this.#state.iL.set(e.name, e.ic);
    }
    for (const c of circuit.controls ?? []) {
      if (c.kind === 'pot') this.setPot(c.elements, c.total, c.position);
    }
    this.#x = new Float64Array(this.#solver.layout.size);
  }

  get time(): number {
    return this.#t;
  }

  /** Número de veces que se ha resuelto el sistema; cambia cuando cambia la solución. */
  get solves(): number {
    return this.#solves;
  }

  setPin(element: string, drive: PinDrive): void {
    this.#solver.setPin(element, drive);
    this.#dirty = true;
  }

  setResistance(element: string, ohms: number): void {
    this.#solver.setResistance(element, ohms);
    this.#dirty = true;
  }

  /** Cambia una fuente de corriente (un panel solar con otra luz). */
  setCurrent(element: string, amps: number): void {
    this.#solver.setCurrent(element, amps);
    this.#dirty = true;
  }

  /** Reparte la resistencia total de un potenciómetro según la posición (0 a 1). */
  setPot(elements: readonly [string, string], total: number, position: number, minimum = 1e-3): void {
    const p = Math.min(1, Math.max(0, position));
    this.setResistance(elements[0], Math.max(minimum, total * p));
    this.setResistance(elements[1], Math.max(minimum, total * (1 - p)));
  }

  /** Avanza `h` segundos. */
  advance(h: number): void {
    if (h <= 0 || Number.isNaN(h)) throw new MnaError('INVALID_ANALYSIS', 'El paso de tiempo debe ser positivo.');
    const t = this.#t + h;
    if (this.#dynamic || this.#dirty) {
      this.#x = this.#dynamic ? this.#solver.stepAndAdvance(this.#x, t, h, 'be', this.#state) : this.#solver.step(this.#x, t, h, 'be', this.#state);
      this.#solves++;
      this.#dirty = false;
    }
    this.#t = t;
  }

  voltage(net: string): number {
    if (net === GROUND) return 0;
    return at(this.#x, this.#solver.layout.node(net));
  }

  /** Corriente de rama de una fuente de tensión o bobina (convenio SPICE). */
  branchCurrent(element: string): number {
    return at(this.#x, this.#solver.layout.branch.get(element) ?? -1);
  }

  /** Corriente de ánodo a cátodo de un diodo o LED. */
  diodeCurrent(element: string): number {
    const e = this.#elements.get(element);
    if (e?.kind !== 'D') return 0;
    const { node, internal } = this.#solver.layout;
    const ai = internal.get(e.name);
    if (ai !== undefined) return (at(this.#x, node(e.a)) - at(this.#x, ai)) / e.model.rs;
    return diodeCurrent(e.model, at(this.#x, node(e.a)) - at(this.#x, node(e.k)));
  }
}
