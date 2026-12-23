import { L0, L1, LX, and, asInput, not, or, xor, type Logic } from './logic.js';

/** Bloques combinacionales integrados: multiplexores, decodificadores y sumador. */
export type CombinationalModel = 'MUX4' | 'MUX8' | 'DECODER4' | 'DECODER8' | 'ADDER4';

const numbered = (prefix: string, n: number): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

export const COMBINATIONAL_PINS: Readonly<Record<CombinationalModel, { readonly inputs: readonly string[]; readonly outputs: readonly string[] }>> = {
  MUX4: { inputs: [...numbered('D', 4), ...numbered('S', 2), 'E'], outputs: ['Y'] },
  MUX8: { inputs: [...numbered('D', 8), ...numbered('S', 3), 'E'], outputs: ['Y', 'YN'] },
  DECODER4: { inputs: [...numbered('A', 2), 'E'], outputs: numbered('Y', 4) },
  DECODER8: { inputs: [...numbered('A', 3), 'E1', 'E2', 'E3'], outputs: numbered('Y', 8) },
  ADDER4: { inputs: [...numbered('A', 4), ...numbered('B', 4), 'CI'], outputs: [...numbered('S', 4), 'CO'] },
};

/** Retardo típico de la familia HC a 5 V, redondeado. */
export const COMBINATIONAL_DELAY_NS: Readonly<Record<CombinationalModel, number>> = { MUX4: 15, MUX8: 15, DECODER4: 15, DECODER8: 15, ADDER4: 20 };

export const isCombinational = (model: string): model is CombinationalModel => model in COMBINATIONAL_PINS;

/** Sin conectar, la habilitación queda activa y el acarreo de entrada vale 0; los datos quedan al aire. */
export function idleInput(model: CombinationalModel, index: number): Logic {
  const pin = COMBINATIONAL_PINS[model].inputs[index];
  if (pin === 'E3') return L1;
  return pin === 'E' || pin === 'E1' || pin === 'E2' || pin === 'CI' ? L0 : LX;
}

/** ¿Puede el número binario de estos bits (el 0 primero) valer `n`? L1 = seguro, L0 = no, LX = quizá. */
const matches = (bits: readonly Logic[], n: number): Logic => and(bits.map((b, i) => (((n >> i) & 1) === 1 ? asInput(b) : not(b))));

function mux(inputs: readonly Logic[], address: number): Logic {
  const size = 1 << address;
  const select = inputs.slice(size, size + address);
  const enabled = not(inputs[size + address] ?? L0);
  if (enabled === L0) return L0;
  // Con una selección desconocida la salida solo se sabe si coinciden todos los datos posibles.
  const candidates = new Set(inputs.slice(0, size).filter((_, i) => matches(select, i) !== L0).map(asInput));
  const [only = LX] = candidates;
  const value = candidates.size === 1 ? only : LX;
  return and([enabled, value]);
}

function decoder(address: readonly Logic[], enabled: Logic, activeLow: boolean): Logic[] {
  return Array.from({ length: 1 << address.length }, (_, i) => {
    const chosen = and([enabled, matches(address, i)]);
    return activeLow ? not(chosen) : chosen;
  });
}

function adder(inputs: readonly Logic[]): Logic[] {
  const sum: Logic[] = [];
  let carry = asInput(inputs[8] ?? L0);
  for (let i = 0; i < 4; i++) {
    const a = inputs[i] ?? LX;
    const b = inputs[i + 4] ?? LX;
    sum.push(xor([a, b, carry]));
    carry = or([and([a, b]), and([a, carry]), and([b, carry])]);
  }
  return [...sum, carry];
}

/** Salidas del bloque, en el orden de `COMBINATIONAL_PINS`. */
export function combinational(model: CombinationalModel, inputs: readonly Logic[], activeLow: boolean): readonly Logic[] {
  switch (model) {
    case 'MUX4':
      return [mux(inputs, 2)];
    case 'MUX8': {
      const y = mux(inputs, 3);
      return [y, not(y)];
    }
    case 'DECODER4':
      return decoder(inputs.slice(0, 2), not(inputs[2] ?? L0), activeLow);
    case 'DECODER8':
      return decoder(inputs.slice(0, 3), and([not(inputs[3] ?? L0), not(inputs[4] ?? L0), inputs[5] ?? L1]), activeLow);
    case 'ADDER4':
      return adder(inputs);
  }
}
