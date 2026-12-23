import { LOGIC_TEXT, lowerToDigital, truthTable, type Cell, type SynthesisStyle } from '@elab/digital';
import { buildNetlist } from '@elab/netlist';
import { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { editContext, resolveType } from '../app/catalog';
import { cellsOf } from '../assistant/route';
import { withArtBounds } from '../modules/editor/realistic/RealisticArt';
import { componentBounds, wirePath } from '../stores/circuit/geometry';
import { drawTruthTable, nameProblems, type TruthTableSpec } from './draw';
import { TABLE_EXAMPLES } from './examples';

const STYLES: readonly SynthesisStyle[] = ['sop', 'pos', 'nand', 'nor'];
const column = (s: string): Cell[] => [...s].map((c) => (c === 'X' ? 'X' : c === '1' ? 1 : 0));

/** Conexión de cada cable: los que comparten un extremo son la misma. */
function wireNets(circuit: Circuit): Map<string, string> {
  const nets = new Map(circuit.wires.map((w) => [w.id, w.id]));
  const at = new Map<string, string[]>();
  for (const w of circuit.wires) for (const e of [w.from, w.to]) at.set(JSON.stringify(e), [...(at.get(JSON.stringify(e)) ?? []), w.id]);
  for (const ids of at.values()) {
    const joined = new Set(ids.map((id) => nets.get(id)));
    for (const [id, net] of nets) if (joined.has(net)) nets.set(id, ids[0] ?? id);
  }
  return nets;
}

/** Dibuja la tabla, la simula con el motor digital y comprueba el dibujo. */
function verify(spec: TruthTableSpec, style: SynthesisStyle, useXor = true) {
  const { built, synthesis } = drawTruthTable(spec, style, useXor, editContext);
  const { circuit } = built;
  expect(() => Circuit.parse(circuit)).not.toThrow();
  expect(circuit.labels).toEqual([]);
  expect(built.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(circuit.components.filter((c) => /^logic\.(?!input|probe)/.test(c.typeId))).toHaveLength(synthesis.gates);

  const lowered = lowerToDigital(buildNetlist(circuit, { resolve: resolveType }), resolveType);
  expect(lowered.diagnostics).toEqual([]);
  const table = truthTable(lowered.circuit);
  // El motor ordena las entradas por nombre: se busca la fila de la tabla que le toca a cada combinación.
  expect([...table.inputs].sort()).toEqual([...spec.inputs].sort());
  const order = spec.inputs.map((n) => table.inputs.indexOf(n));
  const rows = [...table.rows].sort((a, b) => Number(`0b${order.map((i) => a.in[i]).join('')}`) - Number(`0b${order.map((i) => b.in[i]).join('')}`));
  for (const o of spec.outputs) {
    const at = table.outputs.indexOf(o.name);
    const got = rows.map((r) => LOGIC_TEXT[r.out[at] ?? 2]);
    o.cells.forEach((c, row) => (c === 'X' ? expect(got[row]).toMatch(/[01]/) : expect(got[row], `${o.name} fila ${row}`).toBe(String(c))));
  }

  // Ninguna pieza encima de otra ni cable por encima de una pieza.
  const boxes = circuit.components.flatMap((c) => {
    const def = resolveType(c.typeId);
    return def ? [{ id: c.id, box: componentBounds(c, withArtBounds(def)) }] : [];
  });
  boxes.forEach(({ box: a }, i) => {
    for (const { box: b } of boxes.slice(i + 1)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
  });
  const owners = new Map<string, string>();
  const nets = wireNets(circuit);
  for (const w of circuit.wires) {
    const ends = new Set([w.from, w.to].flatMap((e) => ('componentId' in e ? [e.componentId] : [])));
    const path = wirePath(circuit, w, resolveType) ?? [];
    const net = nets.get(w.id) ?? '';
    for (const p of cellsOf(path)) expect(boxes.find(({ id, box }) => !ends.has(id) && p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height)).toBeUndefined();
    // Dos conexiones distintas solo se cruzan: nunca comparten un tramo.
    path.forEach((p, i) => {
      const prev = path[i - 1];
      if (!prev) return;
      const axis = prev.y === p.y ? 'h' : 'v';
      for (const q of cellsOf([prev, p])) {
        const spot = `${axis}${q.x},${q.y}`;
        expect(owners.get(spot) ?? net, spot).toBe(net);
        owners.set(spot, net);
      }
    });
  }
  return { built, synthesis };
}

describe('de la tabla de verdad al circuito', () => {
  it.each(STYLES)('%s: el circuito dibujado da la tabla pedida en cualquier función de 2 variables y en 80 de 3', (style) => {
    for (let n = 0; n < 16; n++) verify({ inputs: ['A', 'B'], outputs: [{ name: 'Y', cells: column(n.toString(2).padStart(4, '0')) }] }, style, n % 2 === 0);
    for (let n = 0; n < 256; n += 3.2) verify({ inputs: ['A', 'B', 'C'], outputs: [{ name: 'Y', cells: column(Math.floor(n).toString(2).padStart(8, '0')) }] }, style, false);
  });

  it.each(TABLE_EXAMPLES.flatMap((e) => STYLES.map((s) => [e.id, s, e.spec] as const)))('ejemplo %s en %s', (_id, style, spec) => {
    verify(spec, style);
  });

  it('dibuja también las entradas que la función no usa y las salidas fijas', () => {
    const { built } = verify({ inputs: ['A', 'B', 'C'], outputs: [{ name: 'Y', cells: column('01010101') }, { name: 'UNO', cells: column('11111111') }, { name: 'CERO', cells: column('00000000') }] }, 'nand');
    expect(built.circuit.components.filter((c) => c.typeId === 'logic.input').map((c) => c.ref)).toEqual(['A', 'B', 'C']);
    expect(built.simulation).toEqual({ analysis: 'digital', digital: { stop: 0.001 } });
  });

  it('las compuertas no repiten el nombre de una entrada o una salida', () => {
    const { built } = verify({ inputs: ['U1', 'u2'], outputs: [{ name: 'U3', cells: column('0001') }] }, 'nand');
    expect(new Set(built.circuit.components.map((c) => c.ref.toUpperCase())).size).toBe(built.circuit.components.length);
  });

  it('explica los nombres que no sirven', () => {
    const spec = (inputs: string[]): TruthTableSpec => ({ inputs, outputs: [{ name: 'Y', cells: column('0001') }] });
    expect(nameProblems(spec(['A', 'B']))).toEqual([]);
    expect(nameProblems(spec(['A', '1B']))).toHaveLength(1);
    expect(nameProblems(spec(['A', 'y']))).toEqual(['El nombre Y está repetido.']);
  });
});
