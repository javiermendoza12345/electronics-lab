import { parseSpiceLibrary } from '@elab/analog';
import { createProjectFile, importProjectFile, serializeProjectFile, type Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { UA741_LIB } from '../../../packages/analog/src/fixtures/ua741';
import { resolvePins, resolveType } from './catalog';
import { boxSymbol, partFromImport, partsUsedBy, registerParts, userDefinition, withLibrary } from './user-parts';

const models = parseSpiceLibrary(UA741_LIB).models;
const opamp = partFromImport(models.find((m) => m.name === 'uA741')!, resolveType, 'user.ua741-test');
const diode = partFromImport(models.find((m) => m.name === '1N4148')!, resolveType, 'user.d1n4148-test');

const project = (typeIds: readonly string[]): Project => ({
  id: 'p1',
  name: 'Prueba',
  kind: 'analog',
  circuit: {
    components: typeIds.map((typeId, i) => ({ id: `c${i}`, typeId, typeVersion: 1, ref: `U${i + 1}`, position: { x: i * 10, y: 0 }, rotation: 0, flipped: false, props: {} })),
    wires: [],
    junctions: [],
    labels: [],
  },
  simulation: { analysis: 'op' },
  createdAt: '2026-12-21T00:00:00.000Z',
  updatedAt: '2026-12-21T00:00:00.000Z',
});

describe('piezas propias', () => {
  it('se registran en el catálogo de la aplicación', () => {
    expect(registerParts([opamp, diode])).toEqual([]);
    expect(resolveType('user.ua741-test')?.category).toBe('custom');
    expect(resolvePins('user.d1n4148-test')).toEqual(['A', 'K']);
    // El diodo reutiliza el símbolo del diodo del catálogo.
    expect(userDefinition('user.d1n4148-test')?.symbol.shapes.length).toBe(resolveType('semiconductor.diode')?.symbol.shapes.length);
  });

  it('una versión vieja no pisa a la nueva', () => {
    registerParts([{ ...opamp, version: 3, name: 'Nuevo' }]);
    registerParts([{ ...opamp, version: 2, name: 'Viejo' }]);
    expect(resolveType('user.ua741-test')?.name).toBe('Nuevo');
    registerParts([opamp], { replace: true });
  });

  it('el proyecto exportado lleva solo las piezas que usa y se importa sin avisos', async () => {
    registerParts([opamp, diode]);
    const p = withLibrary(project(['user.ua741-test', 'passive.resistor']));
    expect(p.library?.map((x) => x.typeId)).toEqual(['user.ua741-test']);
    expect(partsUsedBy(project(['passive.resistor']).circuit)).toEqual([]);
    const text = serializeProjectFile(await createProjectFile(p, { name: 'Electronics Lab', version: 'test' }));
    // Otro navegador no conoce la pieza: sus pines salen de la biblioteca del proyecto.
    const result = await importProjectFile(text, { resolvePins: (t) => (t.startsWith('user.') ? undefined : resolvePins(t)) });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.warnings).toEqual([]);
      expect(result.file.project.library?.[0]?.model.kind).toBe('spice');
    }
  });

  it('la caja automática pone un pin por puerto en la rejilla', () => {
    const box = boxSymbol('LM', ['IN+', 'IN-', 'V+', 'V-', 'OUT']);
    expect(box.pins.map((p) => p.id)).toEqual(['IN+', 'IN-', 'V+', 'V-', 'OUT']);
    expect(box.pins.every((p) => Number.isInteger(p.position.x) && Number.isInteger(p.position.y))).toBe(true);
    expect(boxSymbol('X', ['a b', 'a b']).pins.map((p) => p.id)).toEqual(['ab', 'ab_2']);
  });
});
