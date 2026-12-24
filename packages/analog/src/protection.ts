import { GROUND, type AnalogCircuit, type AnalogResult, type Protection } from './ir.js';

/**
 * Disparo de las protecciones. El mismo modelo vigila la co-simulación, paso a paso, y revisa
 * un transitorio ya calculado.
 */

export type TripCause = 'overload' | 'short' | 'leak';

/** Un termomagnético aguanta sin dispararse hasta 1,13 veces su corriente; a 1,2 se dispara tarde o temprano. */
export const HOLD_FACTOR = 1.16;
const TRIP_HEAT = HOLD_FACTOR ** 2;

/** Segundos que tarda en dispararse por calor, partiendo de frío; infinito si aguanta esa corriente. */
export function tripSeconds(p: Pick<Protection, 'rating' | 'heatSeconds'>, amps: number): number {
  const heat = (amps / p.rating) ** 2;
  return heat > TRIP_HEAT ? p.heatSeconds * Math.log(heat / (heat - TRIP_HEAT)) : Number.POSITIVE_INFINITY;
}

/**
 * Estado de una protección. El calor es (I/In)² filtrado con su constante de tiempo: así un
 * arranque de motor no la dispara y una sobrecarga pequeña tarda en hacerlo.
 */
export class ProtectionMonitor {
  readonly #p: Protection;
  #heat = 0;
  #trip: TripCause | null = null;

  constructor(protection: Protection) {
    this.#p = protection;
  }

  get trip(): TripCause | null {
    return this.#trip;
  }

  /** Lo cerca que está del disparo por calor (0 a 1); al dispararse por calor vale 1. */
  get heat(): number {
    return Math.min(1, this.#heat / TRIP_HEAT);
  }

  /** Avanza `dt` con la corriente instantánea de cada polo; devuelve la causa si se acaba de disparar. */
  step(dt: number, amps: readonly number[]): TripCause | null {
    if (this.#trip) return null;
    const { kind, rating, heatSeconds, magnetic } = this.#p;
    let peak = 0;
    let sum = 0;
    for (const i of amps) {
      peak = Math.max(peak, Math.abs(i));
      sum += i;
    }
    const drive = ((kind === 'residual' ? sum : peak) / rating) ** 2;
    this.#heat += (drive - this.#heat) * -Math.expm1(-dt / heatSeconds);
    if (kind === 'residual') {
      if (this.#heat >= 1) this.#trip = 'leak';
    } else if (magnetic !== undefined && peak > magnetic) this.#trip = 'short';
    else if (this.#heat >= TRIP_HEAT) this.#trip = 'overload';
    return this.#trip;
  }

  /** Rearme a mano: el diferencial vuelve a cero y el bimetal se da por enfriado. */
  reset(): void {
    this.#trip = null;
    this.#heat = 0;
  }
}

export interface Trip {
  readonly componentId: string;
  readonly cause: TripCause;
  /** Instante del disparo (s) y corriente eficaz desde el principio hasta ese instante (A). */
  readonly at: number;
  readonly amps: number;
}

/** Protecciones que se habrían disparado durante un transitorio. */
export function protectionTrips(circuit: AnalogCircuit, result: AnalogResult): Trip[] {
  const { axis } = result;
  if (result.analysis !== 'tran' || !axis) return [];
  const at = (net: string, i: number): number => (net === GROUND ? 0 : (result.voltages[net]?.[i] ?? 0));
  return (circuit.protections ?? []).flatMap((p): Trip[] => {
    if (!p.closed) return [];
    const monitor = new ProtectionMonitor(p);
    let squares = 0;
    for (let i = 1; i < axis.length; i++) {
      const dt = (axis[i] ?? 0) - (axis[i - 1] ?? 0);
      const amps = p.poles.map((pole) => (at(pole.a, i) - at(pole.b, i)) / pole.ohms);
      const seen = p.kind === 'residual' ? amps.reduce((s, v) => s + v, 0) : Math.max(...amps.map(Math.abs));
      squares += seen ** 2 * dt;
      const cause = monitor.step(dt, amps);
      if (cause) return [{ componentId: p.componentId, cause, at: axis[i] ?? 0, amps: Math.sqrt(squares / Math.max(axis[i] ?? 0, 1e-12)) }];
    }
    return [];
  });
}
