/**
 * Lógica de cuatro valores (IEEE 1164 reducida): 0, 1, X (desconocido o en conflicto)
 * y Z (alta impedancia, nadie conduce la red).
 */
export const L0 = 0;
export const L1 = 1;
export const LX = 2;
export const LZ = 3;
export type Logic = typeof L0 | typeof L1 | typeof LX | typeof LZ;

export const LOGIC_TEXT: Readonly<Record<Logic, string>> = { [L0]: '0', [L1]: '1', [LX]: 'X', [LZ]: 'Z' };

/** Una entrada en Z (al aire) se lee como desconocida. */
export const asInput = (v: Logic): Logic => (v === LZ ? LX : v);

export const fromBit = (b: boolean): Logic => (b ? L1 : L0);

export function not(a: Logic): Logic {
  const v = asInput(a);
  if (v === LX) return LX;
  return v === L1 ? L0 : L1;
}

export function and(values: readonly Logic[]): Logic {
  let unknown = false;
  for (const raw of values) {
    const v = asInput(raw);
    if (v === L0) return L0;
    if (v === LX) unknown = true;
  }
  return unknown ? LX : L1;
}

export function or(values: readonly Logic[]): Logic {
  let unknown = false;
  for (const raw of values) {
    const v = asInput(raw);
    if (v === L1) return L1;
    if (v === LX) unknown = true;
  }
  return unknown ? LX : L0;
}

export function xor(values: readonly Logic[]): Logic {
  let ones = 0;
  for (const raw of values) {
    const v = asInput(raw);
    if (v === LX) return LX;
    if (v === L1) ones++;
  }
  return ones % 2 === 1 ? L1 : L0;
}

export type GateOp = 'AND' | 'OR' | 'NAND' | 'NOR' | 'XOR' | 'XNOR' | 'NOT' | 'BUF';

export function gate(op: GateOp, inputs: readonly Logic[]): Logic {
  switch (op) {
    case 'AND':
      return and(inputs);
    case 'OR':
      return or(inputs);
    case 'NAND':
      return not(and(inputs));
    case 'NOR':
      return not(or(inputs));
    case 'XOR':
      return xor(inputs);
    case 'XNOR':
      return not(xor(inputs));
    case 'NOT':
      return not(inputs[0] ?? LX);
    case 'BUF':
      return asInput(inputs[0] ?? LX);
  }
}

/**
 * Valor de una red con varios conductores: los que están en Z no cuentan; si todos los
 * demás coinciden, ese valor; si discrepan, X (cortocircuito lógico).
 */
export function resolve(drivers: readonly Logic[]): Logic {
  let out: Logic = LZ;
  for (const v of drivers) {
    if (v === LZ) continue;
    if (out === LZ) out = v;
    else if (out !== v) return LX;
  }
  return out;
}
