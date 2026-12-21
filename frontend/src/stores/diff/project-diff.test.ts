import { createCatalog } from '@elab/catalog';
import type { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { EMPTY_CIRCUIT, addComponent, addWire, deleteItems, moveItems, pinEnd, setProperty, type EditContext } from '../circuit/operations';
import { key } from '../circuit/selection';
import { changedLines, diffLines } from './line-diff';
import { diffProjects } from './project-diff';

const catalog = createCatalog();
const resolve = (id: string) => catalog.get(id);
let n = 0;
const ctx: EditContext = { resolve, newId: () => `i${++n}` };
const project = (circuit: Project['circuit'], extra: Partial<Project> = {}): Project => ({
  id: 'p', name: 'P', kind: 'analog', circuit, simulation: { analysis: 'op' }, createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z', ...extra,
});

describe('diffLines', () => {
  it('alinea lo común y reconstruye los dos textos', () => {
    const a = 'uno\ndos\ntres\ncuatro';
    const b = 'uno\n2\ntres\ntres y medio\ncuatro';
    const d = diffLines(a, b);
    expect(d.filter((l) => l.kind !== 'added').map((l) => l.text).join('\n')).toBe(a);
    expect(d.filter((l) => l.kind !== 'removed').map((l) => l.text).join('\n')).toBe(b);
    expect(d.filter((l) => l.kind !== 'same').map((l) => `${l.kind}:${l.text}`)).toEqual(['removed:dos', 'added:2', 'added:tres y medio']);
  });

  it('resume las líneas iguales', () => {
    const text = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const after = text.with(20, 'X');
    const hunk = changedLines(diffLines(text.join('\n'), after.join('\n')), 1);
    expect(hunk.map((l) => l.text)).toEqual(['l19', 'l20', 'X', 'l21']);
    expect(hunk[0]?.skipped).toBe(19);
  });
});

describe('diffProjects', () => {
  const r = addComponent(EMPTY_CIRCUIT, ctx, 'passive.resistor', { x: 0, y: 0 });
  const led = addComponent(r.circuit, ctx, 'passive.capacitor', { x: 10, y: 0 });
  const base = addWire(led.circuit, ctx, pinEnd(r.id, '2'), pinEnd(led.id, '1')).circuit;

  it('dos proyectos iguales no tienen diferencias', () => {
    expect(diffProjects(project(base), project(structuredClone(base)), resolve).empty).toBe(true);
  });

  it('distingue valor cambiado, pieza movida, añadida y borrada', () => {
    let next = setProperty(base, ctx, r.id, 'resistance', 4700);
    next = moveItems(next, ctx, new Set([key('c', led.id)]), 3, 0);
    const added = addComponent(next, ctx, 'power.ground', { x: 0, y: 10 });
    const d = diffProjects(project(base), project(added.circuit), resolve);
    expect(d.items.get(key('c', r.id))).toBe('changed');
    expect(d.items.get(key('c', led.id))).toBe('moved');
    expect(d.items.get(key('c', added.id))).toBe('added');
    expect(d.changes.find((c) => c.kind === 'changed')?.text).toContain('→ 4.7');

    const gone = diffProjects(project(base), project(deleteItems(base, new Set([key('c', led.id)]))), resolve);
    expect(gone.changes.map((c) => c.kind)).toEqual(['removed', 'removed']); // la pieza y su cable
    expect(gone.changes[1]?.text).toContain('R1.2');
  });

  it('compara el código por líneas y avisa del programa compilado', () => {
    const unit = (ino: string, hex: string) => [{ id: 'k', boardComponentId: r.id, language: 'arduino-cpp' as const, files: { 'sketch.ino': ino, 'programa.hex': hex } }];
    const d = diffProjects(project(base, { code: unit('a\nb', '1') }), project(base, { code: unit('a\nc', '2') }), resolve);
    expect(d.code).toHaveLength(1);
    expect(d.code[0]?.lines.map((l) => l.kind)).toEqual(['same', 'removed', 'added']);
    expect(d.other).toHaveLength(1);
  });
});
