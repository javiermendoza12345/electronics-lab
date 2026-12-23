import { combinational, idleInput, isCombinational } from './combinational.js';
import type { Device, DeviceModel } from './ir.js';
import { L0, L1, LX, asInput, fromBit, gate, type Logic } from './logic.js';

/** Estado interno de un dispositivo secuencial. */
export interface DeviceState {
  /** Q de un biestable o la cuenta del contador; NaN si es desconocido. */
  value: number;
  /** Valor del reloj en la última evaluación, para detectar flancos. */
  clk: Logic;
}

/**
 * Valor de una entrada sin conectar: las de control asíncrono (S, R, CLR) quedan
 * inactivas y las de habilitación activas, como con las resistencias internas de muchos integrados;
 * el resto queda al aire (X).
 */
export function unconnectedInput(model: DeviceModel, index: number): Logic {
  if (isCombinational(model)) return idleInput(model, index);
  switch (model) {
    case 'DFF':
    case 'TFF':
      return index >= 2 ? L0 : LX;
    case 'JKFF':
      return index >= 3 ? L0 : LX;
    case 'COUNTER4':
      if (index === 1) return L1;
      return index === 2 ? L0 : LX;
    default:
      return LX;
  }
}

export function initialState(device: Device): DeviceState {
  const value = device.model === 'SWITCH' ? (device.params.value ?? 0) : (device.params.initial ?? 0);
  return { value, clk: LX };
}

const UNKNOWN = Number.NaN;

/** Salidas Q y Q̅ de un biestable. */
function qPair(q: number): Logic[] {
  if (Number.isNaN(q)) return [LX, LX];
  return [fromBit(q === 1), fromBit(q !== 1)];
}

/**
 * Flanco de subida en el reloj: solo un paso de 0 a 1. Un paso desde X (al arrancar,
 * mientras el reloj aún no tiene valor) no dispara, como un circuito con reset de
 * encendido; uno de 0 a X no se sabe si llegó a disparar.
 */
function risingEdge(prev: Logic, now: Logic): number {
  if (prev === L0 && now === L1) return 1;
  return prev === L0 && now === LX ? UNKNOWN : 0;
}

/** S y R asíncronas activas a nivel alto. Devuelve el nuevo estado o undefined si no actúan. */
function asyncSetReset(s: Logic, r: Logic): number | undefined {
  if (s === L0 && r === L0) return undefined;
  if (s === L1 && r === L0) return 1;
  if (s === L0 && r === L1) return 0;
  return UNKNOWN; // Ambas activas o desconocidas.
}

type Next = (inputs: readonly Logic[], q: number) => number;

/** Biestable disparado por flanco de subida, con `next` calculando Q+ a partir de sus entradas. */
function edgeFlipFlop(inputs: readonly Logic[], state: DeviceState, clkIndex: number, next: Next): Logic[] {
  const clk = asInput(inputs[clkIndex] ?? LX);
  const edge = risingEdge(state.clk, clk);
  state.clk = clk;
  const forced = asyncSetReset(asInput(inputs[clkIndex + 1] ?? L0), asInput(inputs[clkIndex + 2] ?? L0));
  if (forced !== undefined) state.value = forced;
  else if (edge === 1) state.value = next(inputs, state.value);
  else if (Number.isNaN(edge) && next(inputs, state.value) !== state.value) state.value = UNKNOWN;
  return qPair(state.value);
}

function bit(v: Logic): number {
  if (v === L1) return 1;
  return v === L0 ? 0 : UNKNOWN;
}

const dNext: Next = (inputs) => bit(asInput(inputs[0] ?? LX));

const tNext: Next = (inputs, q) => {
  const t = bit(asInput(inputs[0] ?? LX));
  if (t === 0) return q;
  return Number.isNaN(t) || Number.isNaN(q) ? UNKNOWN : 1 - q;
};

const jkNext: Next = (inputs, q) => {
  const j = bit(asInput(inputs[0] ?? LX));
  const k = bit(asInput(inputs[1] ?? LX));
  if (Number.isNaN(j) || Number.isNaN(k)) return UNKNOWN;
  if (j === 0 && k === 0) return q;
  if (j === 0) return 0;
  if (k === 0) return 1;
  return Number.isNaN(q) ? UNKNOWN : 1 - q;
};

/** Biestable SR con compuertas NOR: S=R=1 pone Q y Q̅ a 0. */
function srLatch(inputs: readonly Logic[], state: DeviceState): Logic[] {
  const s = asInput(inputs[0] ?? LX);
  const r = asInput(inputs[1] ?? LX);
  if (s === L1 && r === L1) {
    state.value = UNKNOWN; // Al soltar las dos a la vez el estado no está definido.
    return [L0, L0];
  }
  if (s === L1 && r === L0) state.value = 1;
  else if (r === L1 && s === L0) state.value = 0;
  else if (s === LX || r === LX) {
    const target = s === LX ? 1 : 0;
    if (state.value !== target) state.value = UNKNOWN;
  }
  return qPair(state.value);
}

/** Contador binario síncrono de 4 bits: cuenta en el flanco de subida con EN=1; CLR asíncrono. */
function counter4(inputs: readonly Logic[], state: DeviceState): Logic[] {
  const clk = asInput(inputs[0] ?? LX);
  const en = asInput(inputs[1] ?? L1);
  const clr = asInput(inputs[2] ?? L0);
  const edge = risingEdge(state.clk, clk);
  state.clk = clk;
  if (clr === L1) state.value = 0;
  else if (clr === LX) state.value = state.value === 0 ? 0 : UNKNOWN;
  else if (edge !== 0 && en !== L0) {
    state.value = edge === 1 && en === L1 && !Number.isNaN(state.value) ? (state.value + 1) % 16 : UNKNOWN;
  }
  const q = state.value;
  if (Number.isNaN(q)) return [LX, LX, LX, LX, LX];
  const carry = q === 15 ? asInput(en) : L0;
  return [fromBit((q & 1) !== 0), fromBit((q & 2) !== 0), fromBit((q & 4) !== 0), fromBit((q & 8) !== 0), carry];
}

/** Salidas de un dispositivo secuencial según su estado, sin mirar sus entradas (arranque). */
export function stateOutputs(device: Device, state: DeviceState): readonly Logic[] {
  if (device.model === 'COUNTER4') {
    const q = state.value;
    return [0, 1, 2, 3].map((i) => fromBit(((q >> i) & 1) === 1)).concat([fromBit(q === 15)]);
  }
  return qPair(state.value);
}

/** Salidas de un dispositivo con sus entradas actuales (actualiza su estado). */
export function evaluate(device: Device, inputs: readonly Logic[], state: DeviceState): readonly Logic[] {
  if (isCombinational(device.model)) return combinational(device.model, inputs, device.params.activeLow ?? false);
  switch (device.model) {
    case 'GATE':
      return [gate(device.params.op ?? 'BUF', inputs)];
    case 'DFF':
      return edgeFlipFlop(inputs, state, 1, dNext);
    case 'TFF':
      return edgeFlipFlop(inputs, state, 1, tNext);
    case 'JKFF':
      return edgeFlipFlop(inputs, state, 2, jkNext);
    case 'SRLATCH':
      return srLatch(inputs, state);
    case 'COUNTER4':
      return counter4(inputs, state);
    case 'SWITCH':
    case 'CLOCK':
      return [fromBit(state.value === 1)];
    case 'PROBE':
    case 'HEX':
      return [];
  }
}

/** Modelos con memoria: no caben en una tabla de verdad combinacional. */
export const SEQUENTIAL: ReadonlySet<DeviceModel> = new Set<DeviceModel>(['DFF', 'TFF', 'JKFF', 'SRLATCH', 'COUNTER4', 'CLOCK']);

