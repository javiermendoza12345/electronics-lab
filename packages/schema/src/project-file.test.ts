import { describe, expect, it } from 'vitest';
import {
  CURRENT_FORMAT_VERSION,
  canonicalJson,
  cloneWithNewIds,
  createProjectFile,
  importProjectFile,
  migrate,
  serializeProjectFile,
  type Migration,
  type Project,
} from './index.js';

const project: Project = {
  id: 'p1',
  name: 'Divisor de tensión',
  kind: 'analog',
  circuit: {
    components: [
      { id: 'v1', typeId: 'power.dc-voltage', typeVersion: 1, ref: 'V1', position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: { voltage: 9 } },
      { id: 'r1', typeId: 'passive.resistor', typeVersion: 1, ref: 'R1', position: { x: 4, y: 0 }, rotation: 90, flipped: false, props: { resistance: 1000 } },
    ],
    wires: [{ id: 'w1', from: { componentId: 'v1', pinId: '+' }, to: { componentId: 'r1', pinId: '1' }, points: [{ x: 2, y: 0 }] }],
    junctions: [],
    labels: [],
  },
  simulation: { analysis: 'op' },
  createdAt: '2026-12-15T20:00:00.000Z',
  updatedAt: '2026-12-15T20:30:00.000Z',
};

const app = { name: 'Electronics Lab', version: '0.1.0' };
const pins: Record<string, string[]> = { 'power.dc-voltage': ['+', '-'], 'passive.resistor': ['1', '2'] };
const resolvePins = (t: string) => pins[t];

async function exported(p: Project = project): Promise<string> {
  return serializeProjectFile(await createProjectFile(p, app, new Date('2026-12-15T21:00:00Z')));
}

describe('canonicalJson', () => {
  it('ordena claves y omite undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, undefined], c: undefined } })).toBe('{"a":{"d":[1,null]},"b":1}');
  });
});

describe('exportar e importar', () => {
  it('ida y vuelta sin pérdida, con huella verificada', async () => {
    const text = await exported();
    const res = await importProjectFile(text, { resolvePins });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.file.project).toEqual(project);
    expect(res.file.formatVersion).toBe(CURRENT_FORMAT_VERSION);
    expect(res.file.integrity?.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(res.warnings).toEqual([]);
  });

  it('detecta un archivo editado (huella distinta)', async () => {
    const text = (await exported()).replace('"Divisor de tensión"', '"Otro nombre"');
    const res = await importProjectFile(text);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.code).toBe('INTEGRITY_MISMATCH');
  });

  it('rechaza tamaño excesivo, JSON inválido, formato ajeno y versión futura', async () => {
    const codes = async (text: string, maxBytes?: number) => {
      const r = await importProjectFile(text, maxBytes === undefined ? {} : { maxBytes });
      return r.ok ? 'ok' : r.errors[0]?.code;
    };
    expect(await codes('{}', 1)).toBe('TOO_LARGE');
    expect(await codes('{nope')).toBe('INVALID_JSON');
    expect(await codes('[1]')).toBe('NOT_AN_OBJECT');
    expect(await codes('{"format":"otra.app","formatVersion":1}')).toBe('WRONG_FORMAT');
    expect(await codes('{"format":"elab.project","formatVersion":99}')).toBe('UNSUPPORTED_VERSION');
    expect(await codes('{"format":"elab.project","formatVersion":1.5}')).toBe('UNSUPPORTED_VERSION');
  });

  it('rechaza claves desconocidas y valores fuera de esquema con su ruta', async () => {
    const file = JSON.parse(await exported());
    delete file.integrity;
    file.project.circuit.components[0].rotation = 45;
    file.project.extra = true;
    const res = await importProjectFile(JSON.stringify(file));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const paths = res.errors.map((e) => `${e.code}@${e.path}`);
    expect(paths).toContain('SCHEMA@project.circuit.components.0.rotation');
    expect(paths.some((p) => p.startsWith('SCHEMA@project'))).toBe(true);
  });

  it('valida integridad referencial: componentes, pines y placas', async () => {
    const bad: Project = {
      ...project,
      circuit: {
        ...project.circuit,
        wires: [
          { id: 'w1', from: { componentId: 'v1', pinId: '+' }, to: { componentId: 'nope', pinId: '1' }, points: [] },
          { id: 'w2', from: { componentId: 'r1', pinId: '7' }, to: { junctionId: 'j9' }, points: [] },
        ],
      },
      code: [{ id: 'k1', boardComponentId: 'ghost', language: 'arduino-cpp', files: { 'sketch.ino': '' } }],
    };
    const res = await importProjectFile(await exported(bad), { resolvePins });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toEqual(['DANGLING_REFERENCE', 'UNKNOWN_PIN', 'DANGLING_REFERENCE', 'DANGLING_REFERENCE']);
    }
  });

  it('conserva tipos desconocidos con un aviso, sin descartarlos', async () => {
    const p: Project = {
      ...project,
      circuit: { ...project.circuit, components: [...project.circuit.components, { ...project.circuit.components[1]!, id: 'x', ref: 'X1', typeId: 'future.part' }] },
    };
    const res = await importProjectFile(await exported(p), { resolvePins });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.map((w) => w.code)).toEqual(['UNKNOWN_COMPONENT_TYPE']);
      expect(res.file.project.circuit.components).toHaveLength(3);
    }
  });

  it('importar como copia regenera ids y mantiene las referencias coherentes', async () => {
    let n = 0;
    const res = await importProjectFile(await exported(), { asCopy: true, newId: () => `id${++n}` });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const p = res.file.project;
    expect(p.id).not.toBe(project.id);
    const ids = new Set(p.circuit.components.map((c) => c.id));
    expect(ids.has('v1')).toBe(false);
    const w = p.circuit.wires[0]!;
    expect('componentId' in w.from && ids.has(w.from.componentId)).toBe(true);
    expect('componentId' in w.to && ids.has(w.to.componentId)).toBe(true);
  });

  it('cloneWithNewIds reescribe uniones, etiquetas y código', () => {
    const p: Project = {
      ...project,
      circuit: {
        ...project.circuit,
        junctions: [{ id: 'j1', position: { x: 0, y: 0 } }],
        wires: [{ id: 'w', from: { junctionId: 'j1' }, to: { componentId: 'r1', pinId: '2' }, points: [] }],
        labels: [{ id: 'l', name: 'VCC', attachedTo: { junctionId: 'j1' }, position: { x: 0, y: 0 } }],
      },
      code: [{ id: 'k', boardComponentId: 'r1', language: 'micropython', files: { 'main.py': '' } }],
    };
    let n = 0;
    const c = cloneWithNewIds(p, () => `n${++n}`);
    const jid = c.circuit.junctions[0]!.id;
    expect(c.circuit.wires[0]!.from).toEqual({ junctionId: jid });
    expect(c.circuit.labels[0]!.attachedTo).toEqual({ junctionId: jid });
    const r1 = c.circuit.components.find((x) => x.ref === 'R1')!.id;
    expect(c.code?.[0]?.boardComponentId).toBe(r1);
  });

  it('cloneWithNewIds mantiene el barrido sobre la misma pieza', () => {
    const sweep = { componentId: 'r1', property: 'resistance', from: 100, to: 1000, steps: 5, scale: 'lin' as const };
    const c = cloneWithNewIds({ ...project, simulation: { analysis: 'op', variation: { mode: 'sweep', sweep } } });
    const r1 = c.circuit.components.find((x) => x.ref === 'R1')!.id;
    expect(r1).not.toBe('r1');
    expect(c.simulation.variation?.sweep).toEqual({ ...sweep, componentId: r1 });
  });
});

describe('migrate', () => {
  it('aplica migraciones en cadena y actualiza formatVersion', () => {
    const migrations = new Map<number, Migration>([
      [1, (d) => ({ ...d, a: 1 })],
      [2, (d) => ({ ...d, b: (d['a'] as number) + 1 })],
    ]);
    expect(migrate({ formatVersion: 1 }, 1, 3, migrations)).toEqual({ formatVersion: 3, a: 1, b: 2 });
  });

  it('falla con un mensaje claro si falta un paso', () => {
    expect(() => migrate({}, 1, 2, new Map())).toThrow(/de la versión 1 a la 2/);
  });
});
