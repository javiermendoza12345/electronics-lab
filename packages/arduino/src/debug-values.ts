import type { DebugType } from './debug-info.js';

/** Estado del chip con el que se evalúa la posición de una variable. */
export interface EvalContext {
  /** Espacio de datos: registros r0 a r31, E/S y SRAM. */
  readonly data: Uint8Array;
  readonly flash: Uint8Array;
  /** Registros al entrar en la función actual. */
  readonly entry: Uint8Array | undefined;
  /** Dirección del marco de la función (CFA). */
  readonly cfa: number | undefined;
}

export const UNAVAILABLE = null;

/** Las direcciones de SRAM llevan este desplazamiento en el ELF. */
const DATA_SPACE = 0x800000;

function uleb(expr: readonly number[], pos: { i: number }): number {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = expr[pos.i++] ?? 0;
    result |= (b & 0x7f) << shift;
    shift += 7;
    if ((b & 0x80) === 0) return result;
  }
}

function sleb(expr: readonly number[], pos: { i: number }): number {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = expr[pos.i++] ?? 0;
    result |= (b & 0x7f) << shift;
    shift += 7;
    if ((b & 0x80) === 0) return shift < 32 && (b & 0x40) !== 0 ? result | (-1 << shift) : result;
  }
}

/** Operaciones de la pila de DWARF con dos operandos. */
const BINARY: Readonly<Record<number, (a: number, b: number) => number>> = {
  0x1a: (a, b) => a & b,
  0x1b: (a, b) => (b === 0 ? 0 : Math.trunc(a / b)),
  0x1c: (a, b) => a - b,
  0x1d: (a, b) => (b === 0 ? 0 : a % b),
  0x1e: (a, b) => a * b,
  0x21: (a, b) => a | b,
  0x22: (a, b) => a + b,
  0x24: (a, b) => a << b,
  0x25: (a, b) => a >>> b,
  0x26: (a, b) => a >> b,
  0x27: (a, b) => a ^ b,
};

type Piece = { readonly kind: 'register'; readonly n: number } | { readonly kind: 'memory' } | { readonly kind: 'value' };

/**
 * Evalúa una expresión DWARF y devuelve los `size` bytes de la variable, o null si el
 * compilador no la conserva o la expresión usa algo que no se conoce.
 */
export function evaluate(expr: readonly number[], size: number, ctx: EvalContext): Uint8Array | null {
  if (expr.length === 0) return UNAVAILABLE;
  const { data } = ctx;
  const read16 = (a: number) => (data[a] ?? 0) | ((data[a + 1] ?? 0) << 8);
  const stack: number[] = [];
  const out: number[] = [];
  const pos = { i: 0 };
  let piece: Piece = { kind: 'memory' };
  const take = (count: number): boolean => {
    if (piece.kind === 'register') {
      for (let k = 0; k < count; k++) out.push(data[piece.n + k] ?? 0);
      piece = { kind: 'memory' };
      return true;
    }
    const top = stack.pop();
    if (top === undefined) return false;
    const address = top & 0xffff;
    for (let k = 0; k < count; k++) out.push(piece.kind === 'value' ? Math.floor(top / 2 ** (8 * k)) & 0xff : (data[address + k] ?? 0));
    piece = { kind: 'memory' };
    return true;
  };
  while (pos.i < expr.length) {
    const op = expr[pos.i++] ?? 0;
    const binary = BINARY[op];
    if (op === 0x03) {
      const a = [0, 1, 2, 3].reduce((acc, k) => acc + (expr[pos.i + k] ?? 0) * 2 ** (8 * k), 0);
      pos.i += 4;
      if (a < DATA_SPACE) return UNAVAILABLE;
      stack.push(a - DATA_SPACE);
    } else if (op >= 0x30 && op <= 0x4f) stack.push(op - 0x30);
    else if (op >= 0x50 && op <= 0x6f) piece = { kind: 'register', n: op - 0x50 };
    else if (op >= 0x70 && op <= 0x8f) {
      const offset = sleb(expr, pos);
      // r28 (Y) apunta al marco: se lee como puntero de 16 bits; r32 es la pila.
      const n = op - 0x70;
      stack.push(read16(n === 32 ? 0x5d : n) + offset);
    } else if (op === 0x91 || op === 0x9c) {
      if (ctx.cfa === undefined) return UNAVAILABLE;
      stack.push(ctx.cfa + (op === 0x91 ? sleb(expr, pos) : 0));
    } else if (op === 0x92) {
      const n = uleb(expr, pos);
      stack.push(read16(n === 32 ? 0x5d : n) + sleb(expr, pos));
    } else if (op === 0x93) {
      const count = uleb(expr, pos);
      if (!take(count)) return UNAVAILABLE;
    } else if (op === 0x9f) piece = { kind: 'value' };
    else if (op === 0xf3 || op === 0xa3) {
      // Valor que tenía un registro al entrar en la función.
      const end = uleb(expr, pos) + pos.i;
      const n = (expr[pos.i] ?? 0) - 0x50;
      pos.i = end;
      if (!ctx.entry || n < 0 || n > 30) return UNAVAILABLE;
      stack.push([0, 1, 2, 3].reduce((acc, k) => acc + (ctx.entry?.[n + k] ?? 0) * 2 ** (8 * k), 0));
    } else if (op === 0x08) stack.push(expr[pos.i++] ?? 0);
    else if (op === 0x09) stack.push(((expr[pos.i++] ?? 0) << 24) >> 24);
    else if (op === 0x0a || op === 0x0b) {
      const v = (expr[pos.i] ?? 0) | ((expr[pos.i + 1] ?? 0) << 8);
      pos.i += 2;
      stack.push(op === 0x0b ? (v << 16) >> 16 : v);
    } else if (op === 0x0c || op === 0x0d) {
      stack.push([0, 1, 2, 3].reduce((acc, k) => acc | ((expr[pos.i + k] ?? 0) << (8 * k)), 0));
      pos.i += 4;
    } else if (op === 0x10) stack.push(uleb(expr, pos));
    else if (op === 0x11) stack.push(sleb(expr, pos));
    else if (op === 0x23) stack.push((stack.pop() ?? 0) + uleb(expr, pos));
    else if (op === 0x06) stack.push(read16((stack.pop() ?? 0) & 0xffff));
    else if (op === 0x12) stack.push(stack.at(-1) ?? 0);
    else if (op === 0x1f) stack.push(-(stack.pop() ?? 0));
    else if (op === 0x20) stack.push(~(stack.pop() ?? 0));
    else if (binary) {
      const b = stack.pop() ?? 0;
      stack.push(binary(stack.pop() ?? 0, b));
    } else return UNAVAILABLE;
  }
  if (out.length === 0 && !take(size)) return UNAVAILABLE;
  return Uint8Array.from({ length: size }, (_, i) => out[i] ?? 0);
}

const MAX_ITEMS = 16;
const MAX_TEXT = 80;

function integer(bytes: Uint8Array, signed: boolean): bigint {
  let v = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(bytes[i] ?? 0);
  return signed && ((bytes.at(-1) ?? 0) & 0x80) !== 0 ? v - (1n << BigInt(8 * bytes.length)) : v;
}

/** Texto terminado en cero de la memoria de datos. */
function cString(data: Uint8Array, from: number, max: number): string {
  let s = '';
  for (let a = from; a < from + max && a < data.length && data[a] !== 0; a++) s += String.fromCodePoint(data[a] ?? 0);
  return JSON.stringify(s);
}

/** Valor de una variable como lo escribiría el programador. */
export function formatValue(bytes: Uint8Array, type: DebugType, types: readonly DebugType[], ctx: EvalContext, depth = 0): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  switch (type.kind) {
    case 'bool':
      return bytes[0] === 0 ? 'false' : 'true';
    case 'int':
      return integer(bytes, true).toString();
    case 'uint':
      return integer(bytes, false).toString();
    case 'char': {
      const c = bytes[0] ?? 0;
      return c >= 0x20 && c < 0x7f ? `'${String.fromCodePoint(c)}' (${c})` : integer(bytes, true).toString();
    }
    case 'float':
      return bytes.length === 4 ? String(Number(view.getFloat32(0, true).toPrecision(7))) : '?';
    case 'enum': {
      const v = integer(bytes, true).toString();
      return type.values[v] ?? v;
    }
    case 'pointer': {
      const address = Number(integer(bytes, false));
      const target = types[type.to];
      const hex = `0x${address.toString(16).padStart(4, '0')}`;
      return target?.kind === 'char' && address >= 0x60 && address < ctx.data.length ? `${hex} ${cString(ctx.data, address, MAX_TEXT)}` : hex;
    }
    case 'array': {
      const of = types[type.of];
      if (!of) return '?';
      if (of.kind === 'char') return cString(bytes, 0, type.count);
      const items = Array.from({ length: Math.min(type.count, MAX_ITEMS) }, (_, i) => formatValue(bytes.slice(i * of.size, (i + 1) * of.size), of, types, ctx, depth + 1));
      return `{${items.join(', ')}${type.count > MAX_ITEMS ? ', …' : ''}}`;
    }
    case 'struct': {
      if (type.name === 'String') {
        const at = integer(bytes.slice(0, 2), false);
        return at === 0n ? '""' : cString(ctx.data, Number(at), MAX_TEXT);
      }
      if (depth > 2) return '{…}';
      const fields = type.fields.slice(0, MAX_ITEMS).map((f) => {
        const t = types[f.type];
        return t ? `${f.name}: ${formatValue(bytes.slice(f.offset, f.offset + t.size), t, types, ctx, depth + 1)}` : f.name;
      });
      return `{${fields.join(', ')}}`;
    }
    default:
      return '?';
  }
}
