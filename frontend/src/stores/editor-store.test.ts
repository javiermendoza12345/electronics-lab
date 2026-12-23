import { createCatalog } from '@elab/catalog';
import { buildNetlist, pinKey } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { pinEnd } from './circuit/operations';
import { key } from './circuit/selection';
import { createEditorStore, currentProject } from './editor-store';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

const project: Project = {
  id: 'p1',
  name: 'Prueba',
  kind: 'analog',
  circuit: { components: [], wires: [], junctions: [], labels: [] },
  simulation: { analysis: 'op' },
  createdAt: '2026-12-15T10:00:00.000Z',
  updatedAt: '2026-12-15T10:00:00.000Z',
};

function store() {
  let n = 0;
  return createEditorStore(project, { resolve, newId: () => `id${++n}` });
}

describe('editor store', () => {
  it('coloca, deshace y rehace, y la revisión avanza con cada cambio', () => {
    const s = store();
    const id = s.getState().place('passive.resistor', { x: 2, y: 3 });
    expect(s.getState().selection).toEqual(new Set([key('c', id!)]));
    expect(s.getState().revision).toBe(1);
    s.getState().undo();
    expect(s.getState().history.present.components).toHaveLength(0);
    expect(s.getState().selection.size).toBe(0);
    s.getState().redo();
    expect(s.getState().history.present.components[0]!.position).toEqual({ x: 2, y: 3 });
    expect(s.getState().revision).toBe(3);
  });

  it('traza un cable con vértices y lo termina en otro cable (unión en T)', () => {
    const s = store();
    const a = s.getState().place('passive.resistor', { x: 0, y: 0 })!;
    const b = s.getState().place('passive.resistor', { x: 20, y: 0 })!;
    const c = s.getState().place('passive.resistor', { x: 10, y: 10 })!;
    s.getState().startWire({ end: pinEnd(a, '2') });
    s.getState().finishWire({ end: pinEnd(b, '1') });
    const wireId = s.getState().history.present.wires[0]!.id;
    s.getState().startWire({ end: pinEnd(c, '1') });
    s.getState().addDraftPoint({ x: 10, y: 5 });
    s.getState().finishWire({ wireId, at: { x: 10, y: 0 } });
    const circuit = s.getState().history.present;
    expect(circuit.junctions).toHaveLength(1);
    expect(circuit.wires).toHaveLength(3);
    const nl = buildNetlist(circuit, { resolve });
    expect(nl.netOfPin.get(pinKey(c, '1'))).toBe(nl.netOfPin.get(pinKey(a, '2')));
    expect(nl.netOfPin.get(pinKey(b, '1'))).toBe(nl.netOfPin.get(pinKey(a, '2')));
    expect(s.getState().draft).toBeNull();
    // Deshacer el cable en T deja el cable original intacto, sin unión.
    s.getState().undo();
    expect(s.getState().history.present.junctions).toHaveLength(0);
    expect(s.getState().history.present.wires).toHaveLength(1);
  });

  it('cancelar un trazo que empezó partiendo un cable restaura el cable original', () => {
    const s = store();
    const a = s.getState().place('passive.resistor', { x: 0, y: 0 })!;
    const b = s.getState().place('passive.resistor', { x: 20, y: 0 })!;
    s.getState().startWire({ end: pinEnd(a, '2') });
    s.getState().finishWire({ end: pinEnd(b, '1') });
    const before = s.getState().history;
    s.getState().startWire({ wireId: before.present.wires[0]!.id, at: { x: 12, y: 0 } });
    expect(s.getState().history.present.junctions).toHaveLength(1);
    s.getState().cancelDraft();
    expect(s.getState().history).toBe(before);
    expect(s.getState().draft).toBeNull();
  });

  it('termina un cable en el vacío con una unión libre', () => {
    const s = store();
    const a = s.getState().place('passive.resistor', { x: 0, y: 0 })!;
    s.getState().startWire({ end: pinEnd(a, '2') });
    s.getState().finishWireAtFreePoint({ x: 10, y: 4 });
    const c = s.getState().history.present;
    expect(c.junctions[0]!.position).toEqual({ x: 10, y: 4 });
    expect(c.wires[0]!.points).toEqual([{ x: 10, y: 0 }]);
  });

  it('devuelve errores de validación legibles sin cambiar el documento', () => {
    const s = store();
    const a = s.getState().place('passive.resistor', { x: 0, y: 0 })!;
    const rev = s.getState().revision;
    expect(s.getState().setProperty(a, 'resistance', -5)).toMatch(/mínimo/);
    expect(s.getState().setRef(a, '9')).toMatch(/letra/);
    expect(s.getState().revision).toBe(rev);
    expect(s.getState().setProperty(a, 'resistance', 220)).toBeNull();
    expect(s.getState().revision).toBe(rev + 1);
  });

  it('copia, pega desplazado y corta', () => {
    const s = store();
    s.getState().place('passive.resistor', { x: 0, y: 0 });
    s.getState().copy();
    s.getState().paste();
    s.getState().paste();
    const refs = s.getState().history.present.components.map((c) => [c.ref, c.position.x]);
    expect(refs).toEqual([['R1', 0], ['R2', 4], ['R3', 8]]);
    s.getState().cut();
    expect(s.getState().history.present.components.map((c) => c.ref)).toEqual(['R1', 'R2']);
  });

  it('currentProject combina los metadatos con el circuito presente', () => {
    const s = store();
    s.getState().place('power.ground', { x: 0, y: 0 });
    s.getState().renameProject('  Nuevo nombre ');
    const p = currentProject(s.getState());
    expect(p.name).toBe('Nuevo nombre');
    expect(p.circuit.components).toHaveLength(1);
  });

  it('los textos del informe se guardan con el proyecto, vuelven con una versión y vacíos desaparecen', () => {
    const s = store();
    s.getState().setReport({ objective: 'Medir', conclusions: 'Coincide' });
    s.getState().setReport({ objective: '' });
    const saved = currentProject(s.getState());
    expect(saved.report).toEqual({ conclusions: 'Coincide' });
    expect(s.getState().circuitRevision).toBe(0);
    s.getState().setReport({ conclusions: 'Otra cosa' });
    // Una versión de antes de escribir el informe no lo borra.
    s.getState().restore(project);
    expect(currentProject(s.getState()).report).toEqual({ conclusions: 'Otra cosa' });
    s.getState().restore(saved);
    expect(currentProject(s.getState()).report).toEqual({ conclusions: 'Coincide' });
    s.getState().setReport({ conclusions: '' });
    expect(currentProject(s.getState())).not.toHaveProperty('report');
  });
});
