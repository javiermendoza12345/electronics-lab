import { COMBINATIONAL_DELAY_NS, COMBINATIONAL_PINS, type CombinationalModel } from './combinational.js';
import type { GateOp } from './logic.js';

/**
 * Circuito digital intermedio: dispositivos con pines de entrada y salida unidos por
 * redes (ids de `@elab/netlist`). Un pin sin conectar vale null.
 */
export type DeviceModel =
  | 'GATE'
  | 'DFF'
  | 'TFF'
  | 'JKFF'
  | 'SRLATCH'
  | 'COUNTER4'
  | CombinationalModel
  | 'SWITCH'
  | 'CLOCK'
  | 'PROBE'
  | 'HEX';

export interface Device {
  readonly componentId: string;
  readonly ref: string;
  readonly model: DeviceModel;
  /** Red de cada pin de entrada, en el orden que espera el modelo; null si no está conectado. */
  readonly inputs: readonly (string | null)[];
  /** Red de cada pin de salida, en el orden del modelo; null si no está conectado. */
  readonly outputs: readonly (string | null)[];
  /** Retardo de propagación en nanosegundos. */
  readonly delay: number;
  readonly params: DeviceParams;
}

export interface DeviceParams {
  /** Compuertas: operación lógica. */
  readonly op?: GateOp;
  /** Biestables y contador: estado al arrancar (0 o 1; para el contador, la cuenta). */
  readonly initial?: number;
  /** Decodificador: la salida elegida vale 0 y las demás 1, como en la mayoría de los 74HC. */
  readonly activeLow?: boolean;
  /** Entrada lógica: valor que fija. */
  readonly value?: 0 | 1;
  /** Reloj: semiperiodo en nanosegundos. */
  readonly halfPeriod?: number;
}

export interface DigitalCircuit {
  readonly nets: readonly string[];
  readonly devices: readonly Device[];
  /** Redes unidas a tierra: valen 0 siempre. */
  readonly groundNets: readonly string[];
}

/** Pines de cada modelo, en el orden de `inputs` y `outputs`. */
export const MODEL_PINS: Readonly<Record<DeviceModel, { readonly inputs: readonly string[]; readonly outputs: readonly string[] }>> = {
  GATE: { inputs: [], outputs: ['Y'] },
  DFF: { inputs: ['D', 'CLK', 'S', 'R'], outputs: ['Q', 'QN'] },
  TFF: { inputs: ['T', 'CLK', 'S', 'R'], outputs: ['Q', 'QN'] },
  JKFF: { inputs: ['J', 'K', 'CLK', 'S', 'R'], outputs: ['Q', 'QN'] },
  SRLATCH: { inputs: ['S', 'R'], outputs: ['Q', 'QN'] },
  COUNTER4: { inputs: ['CLK', 'EN', 'CLR'], outputs: ['Q0', 'Q1', 'Q2', 'Q3', 'CO'] },
  ...COMBINATIONAL_PINS,
  SWITCH: { inputs: [], outputs: ['Y'] },
  CLOCK: { inputs: [], outputs: ['Y'] },
  PROBE: { inputs: ['A'], outputs: [] },
  HEX: { inputs: ['D0', 'D1', 'D2', 'D3'], outputs: [] },
};

/** Retardo típico de cada modelo (familia HC a 5 V, redondeado). */
export const MODEL_DELAY_NS: Readonly<Record<DeviceModel, number>> = {
  GATE: 10,
  DFF: 15,
  TFF: 15,
  JKFF: 15,
  SRLATCH: 10,
  COUNTER4: 20,
  ...COMBINATIONAL_DELAY_NS,
  SWITCH: 0,
  CLOCK: 0,
  PROBE: 0,
  HEX: 0,
};
