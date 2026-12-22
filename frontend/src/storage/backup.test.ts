import 'fake-indexeddb/auto';
import type { LibraryPart, Project } from '@elab/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AcademyRepository } from './academy';
import { BackupRepository, readBackup, type Backup } from './backup';
import { openDatabase, type ElabDatabase } from './db';
import type { ProjectChange } from './events';
import { ProjectRepository } from './projects';
import { VersionRepository } from './versions';

let n = 0;
let clock = 0;
const dbs: ElabDatabase[] = [];

/** Un equipo: su base de datos y sus repositorios. */
function machine() {
  const db = openDatabase(`copias-${++n}`);
  dbs.push(db);
  const changes: ProjectChange[] = [];
  const options = { now: () => new Date((clock += 1000)), newId: () => `id-${++n}` };
  const projects = new ProjectRepository(db, options);
  return { db, projects, changes, versions: new VersionRepository(db, options), academy: new AcademyRepository(db, projects, options.now), backups: new BackupRepository(db, { ...options, onChange: (c) => changes.push(c) }) };
}
type Machine = ReturnType<typeof machine>;

beforeEach(() => {
  clock = Date.parse('2026-12-22T10:00:00.000Z');
});
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

const withParts = (p: Project, count: number): Project => ({
  ...p,
  circuit: { ...p.circuit, components: Array.from({ length: count }, (_, i) => ({ id: `r${i}`, typeId: 'passive.resistor', typeVersion: 1, ref: `R${i + 1}`, position: { x: i * 4, y: 0 }, rotation: 0 as const, flipped: false, props: {} })) },
});
const part = (version: number): LibraryPart => ({
  typeId: 'user.pieza-1',
  version,
  name: `Pieza v${version}`,
  description: '',
  refPrefix: 'U',
  pins: [{ id: 'A', label: 'A', position: { x: 0, y: 0 } }, { id: 'B', label: 'B', position: { x: 4, y: 0 } }],
  symbol: { width: 4, height: 2, shapes: [] },
  params: [],
  model: { kind: 'spice', subckt: 'X', text: '.subckt X A B\nR1 A B 1k\n.ends', ports: ['A', 'B'] },
});

const copyOf = async (m: Machine): Promise<Backup> => readBackup((await m.backups.create()).blob);
const count = async (m: Machine, id: string): Promise<number> => {
  const r = await m.projects.load(id);
  if (!r.ok) throw new Error(r.message);
  return r.project.circuit.components.length;
};
const all = (b: Backup) => new Set(b.projects.map((p) => p.id));

describe('copia de seguridad', () => {
  it('lleva todo a un equipo vacío, sin cambiar fechas ni identificadores', async () => {
    const a = machine();
    const p = await a.projects.save(withParts(await a.projects.create('Ñandú «1»'), 3));
    await a.projects.create('PLC', 'plc');
    await a.versions.capture(p, 'named', 'Buena');
    await a.db.parts.put({ typeId: 'user.pieza-1', updatedAt: p.updatedAt, part: part(2) });
    await a.academy.markExercise('ley-de-ohm', 'e1');

    const b = machine();
    const backup = await copyOf(a);
    expect(backup.damaged).toBe(0);
    expect((await b.backups.compare(backup)).map((i) => i.state)).toEqual(['new', 'new']);
    await b.backups.restore(backup, { ids: all(backup), extras: true });
    expect(await b.projects.list()).toEqual(await a.projects.list());
    expect((await b.projects.load(p.id))).toEqual(await a.projects.load(p.id));
    expect((await b.versions.list(p.id)).map((v) => v.label)).toEqual(['Buena']);
    expect((await b.db.parts.get('user.pieza-1'))?.part.name).toBe('Pieza v2');
    expect((await b.academy.get('ley-de-ohm')).exercises).toEqual(['e1']);
    expect(b.changes.map((c) => c.type)).toEqual(['saved', 'saved']);
    // Restaurar otra vez no cambia nada.
    expect((await b.backups.compare(backup)).map((i) => i.state)).toEqual(['same', 'same']);
  });

  it('al reemplazar un proyecto, el que había queda en su historial', async () => {
    const m = machine();
    const p = await m.projects.save(withParts(await m.projects.create('Uno'), 1));
    const backup = await copyOf(m);
    const edited = await m.projects.save(withParts(p, 5));
    expect((await m.backups.compare(backup))[0]?.state).toBe('older');
    await m.backups.restore(backup, { ids: all(backup), extras: false });
    expect(await count(m, p.id)).toBe(1);
    expect((await m.versions.list(p.id)).map((v) => [v.kind, v.project.circuit.components.length])).toEqual([['restore', 5]]);
    // Fecha posterior, para que un editor abierto no lo pise.
    expect((await m.projects.list())[0]!.updatedAt > edited.updatedAt).toBe(true);
    expect(await m.projects.saveChecked(edited, { base: edited.updatedAt })).toEqual({ ok: false, reason: 'changed' });
  });

  it('solo toca los proyectos elegidos y no borra los que no están en la copia', async () => {
    const m = machine();
    const a = await m.projects.save(withParts(await m.projects.create('A'), 1));
    const b = await m.projects.save(withParts(await m.projects.create('B'), 1));
    const backup = await copyOf(m);
    await m.projects.save(withParts(a, 2));
    await m.projects.remove(b.id);
    const c = await m.projects.create('C');
    await m.backups.restore(backup, { ids: new Set([b.id]), extras: false });
    expect(await count(m, a.id)).toBe(2);
    expect(await count(m, b.id)).toBe(1);
    expect((await m.projects.load(c.id)).ok).toBe(true);
  });

  it('piezas y progreso se suman: gana la pieza más nueva y la mejor nota', async () => {
    const a = machine();
    const work = await a.academy.workingProject('ohm', await a.projects.create('Ohm'));
    await a.academy.markExercise('ohm', 'e1');
    await a.academy.saveQuiz('ohm', { correct: 3, total: 4, passed: true });
    await a.academy.freeze('ohm');
    await a.db.parts.put({ typeId: 'user.pieza-1', updatedAt: work.updatedAt, part: part(1) });
    const backup = await copyOf(a);

    const b = machine();
    await b.academy.markExercise('ohm', 'e2');
    await b.academy.saveQuiz('ohm', { correct: 1, total: 4, passed: false });
    await b.db.parts.put({ typeId: 'user.pieza-1', updatedAt: work.updatedAt, part: part(3) });
    await b.backups.restore(backup, { ids: all(backup), extras: true });
    const progress = await b.academy.get('ohm');
    expect(progress).toMatchObject({ exercises: ['e2', 'e1'], quiz: { correct: 3 }, projectId: work.id });
    // Lo entregado en un examen no viaja.
    expect(progress.frozen).toBeUndefined();
    expect((await b.db.parts.get('user.pieza-1'))?.part.version).toBe(3);
  });

  it('un proyecto dañado en la copia no impide recuperar los demás, y uno dañado aquí se reemplaza', async () => {
    const m = machine();
    const good = await m.projects.create('Bueno');
    const bad = await m.projects.create('Malo');
    const healthy = await copyOf(m);
    const row = (await m.db.projects.get(bad.id))!;
    await m.db.projects.put({ ...row, updatedAt: '2030-01-01T00:00:00.000Z', project: { ...row.project, updatedAt: '2030-01-01T00:00:00.000Z', circuit: null } as unknown as Project });
    const partial = await copyOf(m);
    expect(partial.damaged).toBe(1);
    expect(partial.projects.map((p) => p.id)).toEqual([good.id]);

    expect((await m.backups.compare(healthy)).find((i) => i.id === bad.id)?.state).toBe('newer');
    await m.backups.restore(healthy, { ids: all(healthy), extras: false });
    expect((await m.projects.load(bad.id)).ok).toBe(true);
  });

  it('rechaza con un mensaje claro lo que no es una copia, lo cortado y lo de una versión futura', async () => {
    const gzip = async (text: string) => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    const header = (over: object) => `${JSON.stringify({ format: 'elab.backup', formatVersion: 1, projectFormat: 1, createdAt: '2026-12-22T10:00:00.000Z', ...over })}\n`;
    const none = /no es una copia/;
    await expect(readBackup(new Blob(['hola']))).rejects.toThrow(none);
    await expect(readBackup(await gzip('hola'))).rejects.toThrow(none);
    await expect(readBackup(await gzip('{"format":"elab.project"}'))).rejects.toThrow(none);
    await expect(readBackup(await gzip(''))).rejects.toThrow(none);
    await expect(readBackup(await gzip(header({ formatVersion: 2 }) + '{"end":0}\n'))).rejects.toThrow(/más nueva/);
    await expect(readBackup(await gzip(header({ projectFormat: 99 }) + '{"end":0}\n'))).rejects.toThrow(/más nueva/);
    await expect(readBackup(await gzip(header({})))).rejects.toThrow(/incompleta/);
    await expect(readBackup(await gzip(header({}) + '{"end":3}\n'))).rejects.toThrow(/incompleta/);

    const m = machine();
    for (let i = 0; i < 20; i++) await m.projects.save(withParts(await m.projects.create(`P${i}`), 20));
    const { blob } = await m.backups.create();
    await expect(readBackup(blob.slice(0, blob.size / 2))).rejects.toThrow(/incompleta/);
  });

  it('la huella cambia con cada cambio y no existe sin proyectos', async () => {
    const m = machine();
    expect(await m.backups.signature()).toBeNull();
    const p = await m.projects.create('Uno');
    const first = await m.backups.signature();
    expect(await m.backups.signature()).toBe(first);
    expect((await m.backups.create()).signature).toBe(first);
    await m.versions.capture(p, 'named', 'v');
    const second = await m.backups.signature();
    expect(second).not.toBe(first);
    await m.projects.rename(p.id, 'Dos');
    expect(await m.backups.signature()).not.toBe(second);
  });

  it('recuerda el equipo y borra ajustes con undefined', async () => {
    const m = machine();
    const { device } = await m.backups.settings();
    expect(device).toMatch(/^[a-z0-9]{6}$/);
    await m.backups.updateSettings({ lastFile: '2026-12-22T10:00:00.000Z' });
    expect(await m.backups.settings()).toMatchObject({ device, lastFile: '2026-12-22T10:00:00.000Z' });
    await m.backups.updateSettings({ lastFile: undefined });
    expect((await m.backups.settings()).lastFile).toBeUndefined();
  });
});
