import { simplify, type Cell } from '@elab/digital';
import { describe, expect, it } from 'vitest';
import { cellAt, loopsOf, mapAxes } from './map';

const column = (s: string): Cell[] => [...s].map((c) => (c === '1' ? 1 : 0));

describe('mapa de Karnaugh', () => {
  it.each([2, 3, 4])('con %i variables cada fila de la tabla sale una vez y las celdas vecinas cambian en un bit', (n) => {
    const axes = mapAxes(n);
    const at = axes.rows.map((_, r) => axes.columns.map((_c, c) => cellAt(axes, r, c)));
    expect(at.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 1 << n }, (_, i) => i));
    const oneBit = (a = 0, b = 0) => expect(Math.log2(a ^ b) % 1).toBe(0);
    at.forEach((line, r) => line.forEach((v, c) => (oneBit(v, line[(c + 1) % line.length]), oneBit(v, at[(r + 1) % at.length]?.[c]))));
  });

  it('rodea cada grupo con uno, dos o cuatro rectángulos que cubren justo sus celdas', () => {
    const axes = mapAxes(4);
    const loops = (cells: string) => simplify(column(cells)).map((g) => loopsOf(axes, g));
    expect(loops('1111000000000000')).toEqual([[{ row: { start: 0, length: 1, openStart: false, openEnd: false }, column: { start: 0, length: 4, openStart: false, openEnd: false } }]]);
    // Las cuatro esquinas.
    expect(loops('1010000010100000')[0]).toHaveLength(4);
    for (let n = 1; n < 65536; n += 97) {
      const bits = n.toString(2).padStart(16, '0');
      for (const g of simplify(column(bits))) {
        const covered = loopsOf(axes, g).flatMap(({ row, column: col }) =>
          Array.from({ length: row.length * col.length }, (_, i) => cellAt(axes, row.start + Math.floor(i / col.length), col.start + (i % col.length))),
        );
        expect(covered.sort((a, b) => a - b), bits).toEqual([...g.cells]);
      }
    }
  });
});
