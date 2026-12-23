import type { BatteryType } from './batteries.js';
import { GROUND, type AnalogCircuit, type AnalogResult, type Supply } from './ir.js';
import { steadyAverage } from './thermal.js';

/**
 * Consumo y autonomía: lo que entrega cada fuente del circuito y cuánto dura una batería con
 * ese gasto. En un transitorio, corrientes y potencias son medias de la segunda mitad.
 */

export interface SupplyReading {
  readonly supply: Supply;
  /** Tensión media entre sus bornes (V); eficaz en una fuente alterna. */
  readonly volts: number;
  /** Corriente media que entrega (A), eficaz en una fuente alterna; negativa si la recibe, como una batería que se carga. */
  readonly amps: number;
  /** Potencia media que entrega (W). */
  readonly watts: number;
  /** Carga de una batería al terminar (0 a 1). */
  readonly charge?: number;
}

const ZERO = new Float64Array(1);

/** Lo que entrega cada alimentación. En un análisis AC no hay consumo que medir. */
export function supplyReadings(circuit: AnalogCircuit, result: AnalogResult): SupplyReading[] {
  if (result.analysis === 'ac') return [];
  const volts = (net: string): Float64Array => (net === GROUND ? ZERO : (result.voltages[net] ?? ZERO));
  const at = (v: Float64Array, i: number): number => v[Math.min(i, v.length - 1)] ?? 0;
  return (circuit.supplies ?? []).map((supply): SupplyReading => {
    const [plus, minus, current] = [volts(supply.plus), volts(supply.minus), result.currents[supply.element] ?? ZERO];
    const v = (i: number): number => at(plus, i) - at(minus, i);
    // Convenio SPICE: la corriente de una fuente que entrega es negativa.
    const amps = (i: number): number => -at(current, i);
    const average = (f: (i: number) => number): number => (supply.kind === 'ac' ? Math.sqrt(steadyAverage((i) => f(i) ** 2, result.axis)) : steadyAverage(f, result.axis));
    const charge = supply.battery ? volts(supply.battery.charge).at(-1) : undefined;
    return {
      supply,
      volts: average(v),
      amps: average(amps),
      watts: steadyAverage((i) => v(i) * amps(i), result.axis),
      ...(charge === undefined ? {} : { charge: Math.min(1, Math.max(0, charge)) }),
    };
  });
}

/** Una batería, o varias pilas en serie, tal como la ve el circuito. */
export interface BatteryPack {
  /** Capacidad (Ah). */
  readonly capacity: number;
  /** Resistencia interna (Ω). */
  readonly resistance: number;
  /** Tensión en vacío según la carga (0 a 1), creciente. */
  readonly curve: readonly (readonly [number, number])[];
  /** Tensión en la que se da por agotada (V). */
  readonly cutoff: number;
  /** Corriente que aguanta sin sufrir (A). */
  readonly maxCurrent: number;
}

/** `cells` pilas iguales en serie, con otra capacidad (Ah) si se indica. */
export function batteryPack(type: BatteryType, cells: number, capacity: number = type.capacity): BatteryPack {
  return {
    capacity,
    resistance: type.resistance * cells,
    curve: type.curve.map(([s, v]) => [s, v * cells] as const),
    cutoff: type.cutoff * cells,
    maxCurrent: type.maxCurrent,
  };
}

/** Tensión en vacío de la batería con esa carga. */
export function openVoltage(curve: BatteryPack['curve'], charge: number): number {
  const first = curve[0];
  if (!first) return 0;
  let [s0, v0] = first;
  for (const [s, v] of curve) {
    if (charge <= s) return s === s0 ? v : v0 + ((v - v0) * (charge - s0)) / (s - s0);
    [s0, v0] = [s, v];
  }
  return v0;
}

/** Carga (0 a 1) con la que la tensión en bornes, dando `amps`, llega a la de agotada. */
export function exhaustedAt(pack: BatteryPack, amps: number): number {
  const wanted = pack.cutoff + Math.max(0, amps) * pack.resistance;
  let [low, high] = [0, 1];
  if (openVoltage(pack.curve, low) >= wanted) return low;
  if (openVoltage(pack.curve, high) < wanted) return high;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (openVoltage(pack.curve, mid) < wanted) low = mid;
    else high = mid;
  }
  return high;
}

/** Horas que dura con ese consumo constante desde esa carga; infinito si no gasta. */
export function runtimeHours(pack: BatteryPack, amps: number, charge = 1): number {
  if (!(amps > 0)) return Number.POSITIVE_INFINITY;
  return (Math.max(0, charge - exhaustedAt(pack, amps)) * pack.capacity) / amps;
}

/** Tensión media de la batería mientras se gasta: la que cuenta para la energía. */
export function averageVoltage(pack: BatteryPack): number {
  const steps = 50;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += openVoltage(pack.curve, (i + 0.5) / steps);
  return sum / steps;
}
