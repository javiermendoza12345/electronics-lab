import 'fake-indexeddb/auto';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { addComponent, addLabel, addWire, pinEnd, setProperty, splitWire, type EditContext } from '../stores/circuit/operations';
import { openDatabase, type ElabDatabase } from './db';
import type { ProjectChange } from './events';
import { ProjectRepository, exportFileName } from './projects';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);
const resolvePins = (t: string) => catalog.get(t)?.pins.map((p) => p.id);

let counter = 0;
const newId = () => `id-${++counter}`;
const dbs: ElabDatabase[] = [];

function repo(): ProjectRepository {
  const db = openDatabase(`test-${++counter}`);
  dbs.push(db);
  let t = Date.parse('2026-12-15T10:00:00.000Z');
  return new ProjectRepository(db, { newId, resolvePins, now: () => new Date((t += 1000)) });
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

/** Un circuito con todo lo que el formato admite: uniones, etiquetas, giros y propiedades editadas. */
function richCircuit(): Project['circuit'] {
  const ctx: EditContext = { resolve, newId };
  let c: Project['circuit'] = { components: [], wires: [], junctions: [], labels: [] };
  const add = (t: string, x: number, y: number) => {
    const r = addComponent(c, ctx, t, { x, y });
    c = r.circuit;
    return r.id;
  };
  const v = add('power.dc-voltage', 0, 0);
  const r1 = add('passive.resistor', 4, 0);
  const r2 = add('passive.resistor', 20, 6);
  const cap = add('passive.capacitor-electrolytic', 30, 0);
  const g = add('power.ground', 0, 12);
  c = setProperty(c, ctx, r1, 'resistance', 4700);
  c = setProperty(c, ctx, v, 'voltage', 12.5);
  c = { ...c, components: c.components.map((x) => (x.id === r2 ? { ...x, rotation: 90 as const, flipped: true } : x)) };
  c = addWire(c, ctx, pinEnd(v, '+'), pinEnd(r1, '1')).circuit;
  const w = addWire(c, ctx, pinEnd(r1, '2'), pinEnd(cap, '+'), [{ x: 15, y: 0 }]);
  c = w.circuit;
  const split = splitWire(c, ctx, w.id!, { x: 15, y: 0 });
  c = split.circuit;
  c = addWire(c, ctx, split.end, pinEnd(r2, '1')).circuit;
  c = addWire(c, ctx, pinEnd(v, '-'), pinEnd(g, 'G')).circuit;
  c = addLabel(c, ctx, pinEnd(cap, '-'), 'GND').circuit;
  c = addLabel(c, ctx, pinEnd(r2, '2'), 'GND').circuit;
  c = addLabel(c, ctx, split.end, 'VOUT').circuit;
  return c;
}

const withoutTimestamps = ({ updatedAt: _u, ...rest }: Project) => rest;

describe('ProjectRepository', () => {
  it('crea, guarda, lista y carga sin pérdida', async () => {
    const r = repo();
    const created = await r.create('  Divisor  ');
    expect(created.name).toBe('Divisor');
    const saved = await r.save({ ...created, circuit: richCircuit() });
    const loaded = await r.load(created.id);
    expect(loaded).toEqual({ ok: true, project: saved });
    const list = await r.list();
    expect(list).toEqual([{ id: created.id, name: 'Divisor', kind: 'analog', updatedAt: saved.updatedAt, componentCount: 5 }]);
  });

  it('exporta e importa en otra base de datos sin pérdida (criterio de salida de la Fase 2)', async () => {
    const a = repo();
    const project = await a.save({ ...(await a.create('RC')), circuit: richCircuit() });
    const text = await a.exportText(project);
    expect(JSON.parse(text).integrity.algo).toBe('SHA-256');

    const b = repo();
    const imported = await b.importText(text);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.renamed).toBe(false);
    expect(imported.warnings).toEqual([]);
    expect(imported.project).toEqual(project);
    const reloaded = await b.load(project.id);
    expect(reloaded.ok && reloaded.project).toEqual(project);

    // La conectividad tampoco cambia: misma netlist antes y después.
    const before = buildNetlist(project.circuit, { resolve });
    const after = buildNetlist(imported.project.circuit, { resolve });
    expect(after.nets).toEqual(before.nets);
    expect(before.diagnostics).toEqual([]);

    // Exportar lo importado produce exactamente el mismo archivo.
    const strip = (t: string) => t.replace(/"exportedAt": "[^"]+"/, '');
    expect(strip(await b.exportText(imported.project))).toBe(strip(text));
  });

  it('importa como copia si el id ya existe, sin tocar el original', async () => {
    const r = repo();
    const project = await r.save({ ...(await r.create('Original')), circuit: richCircuit() });
    const outcome = await r.importText(await r.exportText(project));
    expect(outcome.ok && outcome.renamed).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.project.id).not.toBe(project.id);
    expect(outcome.project.circuit.components.map((c) => c.ref)).toEqual(project.circuit.components.map((c) => c.ref));
    expect(buildNetlist(outcome.project.circuit, { resolve }).nets.map((n) => n.id)).toEqual(
      buildNetlist(project.circuit, { resolve }).nets.map((n) => n.id),
    );
    expect(await r.list()).toHaveLength(2);
    const original = await r.load(project.id);
    expect(original.ok && withoutTimestamps(original.project)).toEqual(withoutTimestamps(project));
  });

  it('rechaza archivos manipulados o con pines inexistentes', async () => {
    const r = repo();
    const project = await r.save({ ...(await r.create('X')), circuit: richCircuit() });
    const text = await r.exportText(project);
    const tampered = text.replace('"resistance": 4700', '"resistance": 4701');
    const t = await r.importText(tampered);
    expect(!t.ok && t.errors[0]!.code).toBe('INTEGRITY_MISMATCH');

    const doc = JSON.parse(text);
    delete doc.integrity;
    doc.project.circuit.wires[0].from.pinId = 'Z';
    const bad = await r.importText(JSON.stringify(doc));
    expect(!bad.ok && bad.errors[0]!.code).toBe('UNKNOWN_PIN');
    expect(await r.list()).toHaveLength(1);
  });

  it('informa de un registro dañado en lugar de abrirlo', async () => {
    const db = openDatabase(`test-${++counter}`);
    dbs.push(db);
    const r = new ProjectRepository(db, { newId });
    const p = await r.create('Bueno');
    await db.projects.update(p.id, { project: { ...p, circuit: { components: 'roto' } } as unknown as Project });
    const loaded = await r.load(p.id);
    expect(loaded.ok).toBe(false);
    expect((await r.load('no-existe')).ok).toBe(false);
  });

  it('duplica con ids nuevos, renombra y elimina', async () => {
    const r = repo();
    const p = await r.save({ ...(await r.create('Base')), circuit: richCircuit() });
    const copy = await r.duplicate(p.id);
    expect(copy.name).toBe('Base (copia)');
    const ids = new Set(p.circuit.components.map((c) => c.id));
    expect(copy.circuit.components.some((c) => ids.has(c.id))).toBe(false);
    await r.rename(copy.id, 'Otra');
    expect((await r.list()).map((s) => s.name).sort()).toEqual(['Base', 'Otra']);
    await r.remove(p.id);
    expect((await r.list()).map((s) => s.id)).toEqual([copy.id]);
  });
});

describe('varias pestañas con el mismo proyecto', () => {
  function watched(clock: () => Date = () => new Date((t += 1000))) {
    const db = openDatabase(`test-${++counter}`);
    dbs.push(db);
    const changes: ProjectChange[] = [];
    return { r: new ProjectRepository(db, { newId, resolvePins, now: clock, onChange: (c) => changes.push(c) }), changes };
  }
  let t = Date.parse('2026-12-16T10:00:00.000Z');

  it('guarda sobre la versión que se abrió y avisa con el origen', async () => {
    const { r, changes } = watched();
    const p = await r.create('Divisor');
    const out = await r.saveChecked({ ...p, circuit: richCircuit() }, { base: p.updatedAt, origin: 'pestaña-a' });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.project.updatedAt > p.updatedAt).toBe(true);
    expect(changes.at(-1)).toEqual({ type: 'saved', id: p.id, name: 'Divisor', kind: 'analog', updatedAt: out.project.updatedAt, origin: 'pestaña-a' });
    const loaded = await r.load(p.id);
    expect(loaded.ok && loaded.project.circuit.components).toHaveLength(out.project.circuit.components.length);
  });

  it('no pisa lo que otra pestaña guardó después', async () => {
    const { r } = watched();
    const p = await r.create('Divisor');
    const other = await r.saveChecked({ ...p, name: 'Cambiado allí' }, { base: p.updatedAt });
    expect(other.ok).toBe(true);
    // Esta pestaña sigue editando sobre la versión vieja: se rechaza.
    expect(await r.saveChecked({ ...p, circuit: richCircuit() }, { base: p.updatedAt })).toEqual({ ok: false, reason: 'changed' });
    const loaded = await r.load(p.id);
    expect(loaded.ok && loaded.project.name).toBe('Cambiado allí');
    // Si la persona elige conservar la suya, se fuerza.
    expect((await r.saveChecked({ ...p, circuit: richCircuit() }, { base: p.updatedAt, force: true })).ok).toBe(true);
    const forced = await r.load(p.id);
    expect(forced.ok && forced.project.name).toBe('Divisor');
  });

  it('no resucita un proyecto eliminado, salvo que se pida', async () => {
    const { r, changes } = watched();
    const p = await r.create('Borrado');
    await r.remove(p.id);
    expect(changes.at(-1)).toEqual({ type: 'removed', id: p.id });
    expect(await r.saveChecked(p, { base: p.updatedAt })).toEqual({ ok: false, reason: 'missing' });
    expect((await r.list()).length).toBe(0);
    expect((await r.saveChecked(p, { base: p.updatedAt, force: true })).ok).toBe(true);
    expect((await r.list()).map((x) => x.id)).toEqual([p.id]);
  });

  it('la fecha nueva siempre es posterior aunque el reloj no avance', async () => {
    const fixed = new Date('2026-12-16T12:00:00.000Z');
    const { r } = watched(() => fixed);
    const p = await r.create('Reloj quieto');
    const a = await r.saveChecked(p, { base: p.updatedAt });
    expect(a.ok && a.project.updatedAt).toBe('2026-12-16T12:00:00.001Z');
    const b = a.ok ? await r.saveChecked(a.project, { base: a.project.updatedAt }) : null;
    expect(b?.ok && b.project.updatedAt).toBe('2026-12-16T12:00:00.002Z');
  });
});

describe('exportFileName', () => {
  it('genera nombres seguros', () => {
    expect(exportFileName('Filtro RC – pasa bajos')).toBe('filtro-rc-pasa-bajos.elab.json');
    expect(exportFileName('../../etc')).toBe('etc.elab.json');
    expect(exportFileName('***')).toBe('proyecto.elab.json');
  });
});
