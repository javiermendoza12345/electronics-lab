import { describe, expect, it } from 'vitest';
import { bitOf, simplify, type Cell, type Group } from './karnaugh.js';
import { gate } from './logic.js';
import { equationText, groupedValue, synthesize, type Equation, type Synthesis, type SynthesisStyle } from './synthesis.js';

const STYLES: readonly SynthesisStyle[] = ['sop', 'pos', 'nand', 'nor'];
const column = (s: string): Cell[] => [...s].map((c) => (c === 'X' ? 'X' : c === '1' ? 1 : 0));
const from = (n: number, size: number): Cell[] => Array.from({ length: size }, (_, row) => (((n >> row) & 1) === 1 ? 1 : 0));
const NAMES = ['A', 'B', 'C', 'D'];

/** Salidas de la red de compuertas para una fila. */
function run(s: Synthesis, row: number, variables: number): number[] {
  const values: number[] = [];
  for (const n of s.nodes) {
    if (n.kind === 'input') values.push(bitOf(row, n.variable, variables));
    else if (n.kind === 'zero') values.push(0);
    else values.push(gate(n.op, n.from.map((f) => values[f] as 0 | 1)));
  }
  return s.outputs.map((o) => values[o.node] ?? -1);
}

function check(cells: Cell[], style: SynthesisStyle, useXor: boolean): void {
  const variables = Math.log2(cells.length);
  const s = synthesize([cells], style, useXor);
  cells.forEach((c, row) => {
    if (c !== 'X') expect(run(s, row, variables), `${cells.join('')} ${style} fila ${row}`).toEqual([c]);
  });
  const allowed = { sop: ['AND', 'OR', 'NOT', 'XOR', 'XNOR'], pos: ['AND', 'OR', 'NOT', 'XOR', 'XNOR'], nand: ['NAND'], nor: ['NOR'] }[style];
  for (const n of s.nodes) if (n.kind === 'gate') expect(allowed).toContain(n.op);
}

/** Cubierta mínima por fuerza bruta: el menor número de grupos válidos que cubre todo. */
function fewestGroups(cells: readonly Cell[], groups: readonly (readonly number[])[]): number {
  const wanted = cells.flatMap((c, row) => (c === 1 ? [row] : []));
  let covered = new Set([0]);
  const maskOf = (rows: readonly number[]) => rows.reduce((m, r) => (wanted.includes(r) ? m | (1 << r) : m), 0);
  const full = maskOf(wanted);
  const masks = groups.map(maskOf);
  for (let n = 0; ; n++) {
    if (covered.has(full)) return n;
    covered = new Set([...covered].flatMap((c) => masks.map((m) => c | m)));
  }
}

/** Todos los rectángulos de celdas sin ningún 0. */
function validGroups(cells: readonly Cell[]): number[][] {
  const out: number[][] = [];
  for (let fixed = 0; fixed < cells.length; fixed++) {
    for (let value = 0; value < cells.length; value++) {
      if ((value & ~fixed) !== 0) continue;
      const rows = cells.flatMap((_, r) => ((r & fixed) === value ? [r] : []));
      if (rows.every((r) => cells[r] !== 0)) out.push(rows);
    }
  }
  return out;
}

/** Generador repetible para los casos de 4 variables. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

describe('mapas de Karnaugh', () => {
  const terms = (groups: readonly Group[]) => equationText({ kind: 'sop', terms: groups.map((g) => g.literals) }, NAMES);

  it('agrupa por los bordes y las esquinas', () => {
    expect(terms(simplify(column('1010000010100000')))).toBe('B′·D′');
    expect(terms(simplify(column('00010111')))).toBe('B·C + A·C + A·B');
  });

  it('las celdas que no importan agrandan los grupos, pero no obligan a cubrirlas', () => {
    // Detector de BCD ≥ 5: sin las X harían falta más literales.
    expect(terms(simplify(column('0000011111XXXXXX')))).toBe('A + B·D + B·C');
    expect(simplify(column('0XX0'))).toEqual([]);
  });

  it('marca como esenciales solo los grupos sin alternativa', () => {
    // Mapa cíclico: dos soluciones de tres grupos y ninguno esencial.
    const cyclic = simplify(column('11100111'));
    expect(cyclic).toHaveLength(3);
    expect(cyclic.every((g) => !g.essential)).toBe(true);
    expect(simplify(column('0001'))[0]?.essential).toBe(true);
  });

  it('usa el mínimo de grupos en cualquier función de 3 variables y en 200 de 4', () => {
    const next = random(7);
    const functions = [...Array.from({ length: 256 }, (_, n) => from(n, 8)), ...Array.from({ length: 200 }, () => Array.from({ length: 16 }, (): Cell => (next() < 0.2 ? 'X' : next() < 0.5 ? 1 : 0)))];
    for (const cells of functions) expect(simplify(cells), cells.join('')).toHaveLength(fewestGroups(cells, validGroups(cells)));
  });

  it('rechaza tablas de otro tamaño', () => {
    expect(() => simplify(column('010'))).toThrow(RangeError);
    expect(() => simplify(Array<Cell>(32).fill(1))).toThrow(RangeError);
  });
});

describe('de la tabla a las compuertas', () => {
  it.each(STYLES)('%s: cumple cualquier función de 1, 2 y 3 variables', (style) => {
    for (const size of [2, 4, 8]) for (let n = 0; n < 1 << size; n++) for (const x of [true, false]) check(from(n, size), style, x);
  });

  it.each(STYLES)('%s: cumple 300 funciones de 4 variables con celdas que no importan', (style) => {
    const next = random(42);
    for (let i = 0; i < 300; i++) check(Array.from({ length: 16 }, (): Cell => (next() < 0.25 ? 'X' : next() < 0.5 ? 1 : 0)), style, i % 2 === 0);
  });

  it('el sumador completo sale con XOR y comparte compuertas entre salidas', () => {
    const s = synthesize([column('01101001'), column('00010111')], 'sop');
    expect(s.outputs.map((o) => equationText(o.equation, ['A', 'B', 'CI']))).toEqual(['A ⊕ B ⊕ CI', 'B·CI + A·CI + A·B']);
    expect(s.gates).toBe(2 + 5);
    // La misma columna dos veces no cuesta nada.
    expect(synthesize([column('0110'), column('0110')], 'sop').gates).toBe(1);
  });

  it('escribe la ecuación en cada forma', () => {
    const text = (cells: string, style: SynthesisStyle, xor = true) => equationText(synthesize([column(cells)], style, xor).outputs[0]?.equation as Equation, NAMES);
    expect(text('0110', 'sop')).toBe('A ⊕ B');
    expect(text('1001', 'sop')).toBe('(A ⊕ B)′');
    expect(text('0110', 'sop', false)).toBe('A′·B + A·B′');
    expect(text('0110', 'pos', false)).toBe('(A + B)·(A′ + B′)');
    expect(text('0111', 'nor')).toBe('A + B');
    expect(text('1111', 'pos')).toBe('1');
    expect(text('XXXX', 'sop')).toBe('0');
    expect(groupedValue('nor')).toBe(0);
  });

  it('una entrada tal cual no necesita compuertas', () => {
    const s = synthesize([column('0011')], 'nand');
    expect(s.gates).toBe(0);
    expect(s.nodes).toEqual([{ kind: 'input', variable: 0 }]);
  });
});
