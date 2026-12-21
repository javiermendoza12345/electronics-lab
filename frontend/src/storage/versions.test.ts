import 'fake-indexeddb/auto';
import type { Project } from '@elab/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type ElabDatabase } from './db';
import { ProjectRepository, withoutOrphanCode } from './projects';
import { MAX_AUTO, VersionRepository } from './versions';

const MIN = 60_000;
let n = 0;
let clock = 0;
let db: ElabDatabase;
let repo: ProjectRepository;
let versions: VersionRepository;

beforeEach(() => {
  clock = Date.parse('2026-12-21T10:00:00.000Z');
  db = openDatabase(`versiones-${++n}`);
  const options = { now: () => new Date(clock), newId: () => `v-${++n}` };
  repo = new ProjectRepository(db, options);
  versions = new VersionRepository(db, options);
});
afterEach(() => db.delete());

const withParts = (p: Project, count: number): Project => ({
  ...p,
  circuit: {
    ...p.circuit,
    components: Array.from({ length: count }, (_, i) => ({ id: `r${i}`, typeId: 'passive.resistor', typeVersion: 1, ref: `R${i + 1}`, position: { x: i * 4, y: 0 }, rotation: 0 as const, flipped: false, props: {} })),
  },
});

async function edit(p: Project, count: number, afterMs: number): Promise<Project> {
  clock += afterMs;
  const out = await repo.saveChecked(withParts(p, count), { base: p.updatedAt });
  if (!out.ok) throw new Error(out.reason);
  return out.project;
}
const counts = async (id: string) => (await versions.list(id)).map((v) => v.project.circuit.components.length);

describe('historial de versiones', () => {
  it('conserva lo que había al empezar otra sesión, no cada guardado', async () => {
    let p = await repo.create('A');
    p = await edit(p, 1, 1000); // lo anterior estaba vacío: no se guarda
    expect(await counts(p.id)).toEqual([]);
    p = await edit(p, 2, 1000); // primera versión con contenido
    p = await edit(p, 3, 1000);
    p = await edit(p, 4, 1000);
    expect(await counts(p.id)).toEqual([1]);
    p = await edit(p, 5, 60 * MIN); // al volver al día siguiente se conserva el final de ayer
    expect(await counts(p.id)).toEqual([4, 1]);
  });

  it('un cambio que solo toca el nombre no crea versiones', async () => {
    let p = await edit(await repo.create('A'), 1, 1000);
    clock += 60 * MIN;
    const out = await repo.saveChecked({ ...p, name: 'B' }, { base: p.updatedAt });
    if (out.ok) p = out.project;
    expect(await counts(p.id)).toEqual([]);
  });

  it('al pisar la versión de otra pestaña, la otra queda guardada', async () => {
    const p = await edit(await repo.create('A'), 1, 1000);
    await edit(await edit(p, 2, 1000), 7, 1000);
    clock += 1000;
    const mine = await repo.saveChecked(withParts(p, 3), { base: p.updatedAt, force: true });
    expect(mine.ok).toBe(true);
    expect(await counts(p.id)).toEqual([7, 1]);
  });

  it('las versiones con nombre no caducan y las automáticas sí', async () => {
    let p = await edit(await repo.create('A'), 1, 1000);
    await versions.capture(p, 'named', '  Primera  ');
    for (let i = 0; i < MAX_AUTO + 5; i++) p = await edit(p, 2 + (i % 7), 10 * MIN);
    const list = await versions.list(p.id);
    expect(list.filter((v) => v.kind === 'auto')).toHaveLength(MAX_AUTO);
    expect(list.at(-1)).toMatchObject({ kind: 'named', label: 'Primera' });
  });

  it('eliminar el proyecto elimina su historial', async () => {
    const p = await edit(await repo.create('A'), 1, 1000);
    await versions.capture(p, 'named', 'x');
    await repo.remove(p.id);
    expect(await versions.list(p.id)).toEqual([]);
  });
});

describe('archivo exportado', () => {
  it('no lleva el código de una placa borrada, que impediría importarlo', async () => {
    const p = withParts(await repo.create('A'), 1);
    const unit = (id: string) => ({ id: `code-${id}`, boardComponentId: id, language: 'arduino-cpp' as const, files: { 'sketch.ino': '' } });
    const project = { ...p, code: [unit('r0'), unit('borrada')] };
    expect(withoutOrphanCode(project).code).toEqual([unit('r0')]);
    const other = new ProjectRepository(openDatabase(`versiones-${++n}`));
    expect((await other.importText(await repo.exportText(project))).ok).toBe(true);
  });
});
