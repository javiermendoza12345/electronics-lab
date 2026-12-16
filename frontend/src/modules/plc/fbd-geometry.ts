import { fbdPins } from '@elab/plc';
import type { FbdBlock, FbdBlockType, FbdWire } from '@elab/schema';

/** Píxeles por unidad de la rejilla del diagrama FBD. */
export const UNIT = 16;

export interface BlockBox {
  readonly width: number;
  readonly height: number;
  readonly inputs: readonly { readonly pin: string; readonly x: number; readonly y: number }[];
  readonly outputs: readonly { readonly pin: string; readonly x: number; readonly y: number }[];
}

/** Tamaño y pines (en unidades de rejilla, relativos al bloque) de cada tipo de bloque. */
export function blockBox(type: FbdBlockType): BlockBox {
  const pins = fbdPins(type);
  const terminal = type === 'input' || type === 'output';
  const width = terminal ? 7 : 6;
  const rows = Math.max(pins.inputs.length, pins.outputs.length, 1);
  const height = terminal ? 2 : rows * 2 + (type === 'NOT' ? 0 : 1);
  return {
    width,
    height,
    inputs: pins.inputs.map((pin, i) => ({ pin, x: 0, y: terminal ? 1 : 1 + i * 2 })),
    outputs: pins.outputs.map((pin, i) => ({ pin, x: width, y: terminal ? 1 : 1 + i * 2 })),
  };
}

export function pinPoint(block: FbdBlock, pin: string, side: 'in' | 'out'): { x: number; y: number } | null {
  const box = blockBox(block.type);
  const p = (side === 'in' ? box.inputs : box.outputs).find((q) => q.pin === pin);
  return p ? { x: block.x + p.x, y: block.y + p.y } : null;
}

/** Trazado ortogonal de un cable, en píxeles. */
export function wirePath(blocks: ReadonlyMap<string, FbdBlock>, w: FbdWire): string | null {
  const from = blocks.get(w.from.block);
  const to = blocks.get(w.to.block);
  if (!from || !to) return null;
  const a = pinPoint(from, w.from.pin, 'out');
  const b = pinPoint(to, w.to.pin, 'in');
  if (!a || !b) return null;
  const ax = a.x * UNIT;
  const ay = a.y * UNIT;
  const bx = b.x * UNIT;
  const by = b.y * UNIT;
  if (bx > ax + UNIT) {
    const mid = Math.round((ax + bx) / 2 / (UNIT / 2)) * (UNIT / 2);
    return `M${ax} ${ay}H${mid}V${by}H${bx}`;
  }
  // Cable hacia atrás (realimentación): rodea los bloques por debajo.
  const below = (Math.max(from.y + blockBox(from.type).height, to.y + blockBox(to.type).height) + 1) * UNIT;
  return `M${ax} ${ay}H${ax + UNIT / 2}V${below}H${bx - UNIT / 2}V${by}H${bx}`;
}

/** Posición libre para un bloque nuevo: debajo de todo lo que hay. */
export function freeSpot(blocks: readonly FbdBlock[]): { x: number; y: number } {
  const bottom = blocks.reduce((m, b) => Math.max(m, b.y + blockBox(b.type).height), 0);
  return { x: 2, y: Math.min(190, bottom + 2) };
}

export const BLOCK_LABEL: Readonly<Record<FbdBlockType, string>> = {
  input: 'Entrada',
  output: 'Salida',
  AND: 'AND',
  OR: 'OR',
  XOR: 'XOR',
  NOT: 'NOT',
  TON: 'TON',
  TOF: 'TOF',
  TP: 'TP',
  CTU: 'CTU',
  CTD: 'CTD',
  R_TRIG: 'R_TRIG',
  F_TRIG: 'F_TRIG',
  SR: 'SR',
  RS: 'RS',
  GT: '>',
  GE: '≥',
  LT: '<',
  LE: '≤',
  EQ: '=',
  NE: '≠',
  ADD: '+',
  SUB: '−',
  MUL: '×',
  DIV: '÷',
  SEL: 'SEL',
};

export const BLOCK_HELP: Readonly<Record<FbdBlockType, string>> = {
  input: 'Lee una variable, una dirección (%IX0.0) o una constante (TRUE, 5, T#2s).',
  output: 'Escribe en una variable o una salida (%QX0.0).',
  AND: 'Y lógica',
  OR: 'O lógica',
  XOR: 'O exclusiva',
  NOT: 'Negación',
  TON: 'Temporizador a la conexión',
  TOF: 'Temporizador a la desconexión',
  TP: 'Temporizador de impulso',
  CTU: 'Contador ascendente',
  CTD: 'Contador descendente',
  R_TRIG: 'Flanco de subida',
  F_TRIG: 'Flanco de bajada',
  SR: 'Biestable SR (prioridad a S)',
  RS: 'Biestable RS (prioridad a R)',
  GT: 'Mayor que',
  GE: 'Mayor o igual',
  LT: 'Menor que',
  LE: 'Menor o igual',
  EQ: 'Igual',
  NE: 'Distinto',
  ADD: 'Suma',
  SUB: 'Resta',
  MUL: 'Multiplicación',
  DIV: 'División',
  SEL: 'Selección: G ? IN1 : IN0',
};
