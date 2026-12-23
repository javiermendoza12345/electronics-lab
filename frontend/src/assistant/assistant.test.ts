import { buildNetlist, pinKey } from '@elab/netlist';
import { TUTORIALS } from '@elab/content';
import { PRACTICE_PROJECTS } from '@elab/content/practice';
import { Circuit, type Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { allTypes, editContext, resolveType } from '../app/catalog';
import { withArtBounds } from '../modules/editor/realistic/RealisticArt';
import { componentBounds, wirePath, type Rect } from '../stores/circuit/geometry';
import { EMPTY_CIRCUIT, insertFragment } from '../stores/circuit/operations';
import { draftFrom, type Draft } from './draft';
import { recipePrompt, repairPrompt } from './prompt';
import { extractJson } from './recipe';
import { recipeOf } from './recipe-of.test-util';
import { cellsOf } from './route';

const types = allTypes();
const draft = (reply: unknown): Draft => draftFrom(typeof reply === 'string' ? reply : JSON.stringify(reply), editContext, types, withArtBounds);
const ready = (reply: unknown) => {
  const d = draft(reply);
  if (d.kind !== 'ready') throw new Error(JSON.stringify(d));
  return d;
};
const problems = (reply: unknown): string => {
  const d = draft(reply);
  return d.kind === 'problems' ? d.problems.join('\n') : d.kind;
};

const LED = {
  title: 'LED',
  analysis: 'op',
  parts: [
    { ref: 'V1', type: 'power.dc-voltage', props: { voltage: 5 } },
    { ref: 'R1', type: 'passive.resistor', props: { resistance: 330 } },
    { ref: 'D1', type: 'semiconductor.led' },
  ],
  nets: [
    { name: 'VCC', pins: ['V1.+', 'R1.1'] },
    { name: 'LED', pins: ['R1.2', 'D1.A'] },
    { name: 'GND', pins: ['D1.K', 'V1.-'] },
  ],
};
const withPart = (i: number, change: object) => ({ ...LED, parts: LED.parts.map((p, k) => (k === i ? { ...p, ...change } : p)) });
const withNet = (i: number, pins: string[]) => ({ ...LED, nets: LED.nets.map((n, k) => (k === i ? { ...n, pins } : n)) });

/** Terminales unidos entre sí, por referencia y sin las tierras: lo que tiene que conservarse. */
function connections(circuit: Circuit, rename: ReadonlyMap<string, string> = new Map()): string[] {
  const ref = new Map(circuit.components.map((c) => [c.id, rename.get(c.id) ?? c.ref]));
  const drawn = new Set(circuit.components.filter((c) => c.typeId === 'power.ground').map((c) => c.id));
  return buildNetlist(circuit, { resolve: resolveType })
    .nets.map((n) => ({ ground: n.isGround, pins: n.pins.filter((p) => !drawn.has(p.componentId)).map((p) => pinKey(ref.get(p.componentId) ?? '', p.pinId)) }))
    .filter((n) => n.pins.length > 1 || (n.ground && n.pins.length > 0))
    .map((n) => `${n.ground ? 'GND ' : ''}${n.pins.sort((a, b) => a.localeCompare(b, 'en')).join(' ')}`)
    .sort((a, b) => a.localeCompare(b, 'en'));
}

/** Misma numeración que recipeOf para los ejemplos que repiten referencias. */
function uniqueRefs(circuit: Circuit): Map<string, string> {
  const taken = new Set<string>();
  return new Map(
    circuit.components.map((c) => {
      let ref = c.ref;
      while (taken.has(ref)) ref += 'x';
      taken.add(ref);
      return [c.id, ref] as const;
    }),
  );
}

const overlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const EXAMPLES: readonly (readonly [string, Project])[] = [...TUTORIALS, ...PRACTICE_PROJECTS]
  .filter((p) => p.project.kind !== 'plc' && !p.project.circuit.components.some((c) => c.typeId === 'board.breadboard'))
  .map((p) => [p.id, p.project] as const);

/** Cada ejemplo se monta una sola vez: montarlos todos de nuevo en una prueba roza su límite de tiempo. */
const assembled = new Map<Project, ReturnType<typeof ready>>();
function assemble(project: Project): ReturnType<typeof ready> {
  const known = assembled.get(project);
  if (known) return known;
  const result = ready(recipeOf(project));
  assembled.set(project, result);
  return result;
}

describe('asistente: monta cualquier circuito de la Academia a partir de sus piezas y conexiones', () => {
  it.each(EXAMPLES)('%s', (_id, project) => {
    const { built, recipe } = assemble(project);
    const { circuit } = built;
    expect(() => Circuit.parse(circuit)).not.toThrow();
    expect(connections(circuit)).toEqual(connections(project.circuit, uniqueRefs(project.circuit)));
    expect(built.simulation.analysis).toBe(recipe.analysis);

    // Ninguna pieza encima de otra ni cable por encima de una pieza.
    const boxes = circuit.components.flatMap((c) => {
      const def = resolveType(c.typeId);
      return def ? [{ id: c.id, box: componentBounds(c, withArtBounds(def)) }] : [];
    });
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) expect(overlap(a.box, b.box), `${a.id} ${b.id}`).toBe(false);
    });
    for (const w of circuit.wires) {
      const ends = new Set([w.from, w.to].flatMap((e) => ('componentId' in e ? [e.componentId] : [])));
      for (const p of cellsOf(wirePath(circuit, w, resolveType) ?? [])) {
        const hit = boxes.find(({ id, box }) => !ends.has(id) && p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height);
        expect(hit).toBeUndefined();
      }
    }
  });

  it('casi todo se une con cables: las etiquetas son la excepción', () => {
    // Los que ya se dibujaron con etiquetas (la impresora 3D) no miden al que traza los cables.
    const labelled = EXAMPLES.filter(([, p]) => p.circuit.labels.length === 0 && assemble(p).built.circuit.labels.length > 0);
    expect(labelled.length).toBeLessThanOrEqual(3);
  });
});

describe('asistente: lectura de la respuesta', () => {
  it('encuentra el JSON entre texto y bloques de código, aunque el programa tenga llaves', () => {
    const reply = `Claro {con gusto}:\n\`\`\`json\n${JSON.stringify({ a: 'void loop() { if (x) { "}" } }' })}\n\`\`\`\nListo.`;
    expect(extractJson(reply)).toEqual({ a: 'void loop() { if (x) { "}" } }' });
    expect(extractJson('sin nada')).toBeUndefined();
    expect(extractJson('{"parts": [')).toBeUndefined();
    expect(problems('hola')).toContain('JSON');
  });

  it('monta un LED con su resistencia y el tutor no tiene nada que decir', () => {
    const { built, findings } = ready(LED);
    expect(findings).toEqual([]);
    expect(built.simulation).toEqual({ analysis: 'op' });
    expect(built.circuit.components.filter((c) => c.typeId === 'power.ground')).toHaveLength(2);
    expect(built.circuit.labels).toEqual([]);
  });

  it('la misma receta da siempre el mismo dibujo', () => {
    const shape = () => ready(LED).built.circuit.components.map((c) => [c.ref, c.position, c.rotation]);
    expect(shape()).toEqual(shape());
  });

  it('admite valores con prefijo y unidad, y terminales por su nombre', () => {
    const { recipe } = ready({ ...withPart(1, { props: { resistance: '4k7 ohm' } }), nets: withNet(1, ['R1.2', 'D1.ánodo']).nets });
    expect(recipe.parts[1]?.props['resistance']).toBe(4700);
  });

  it('una pieza de tierra en la lista equivale a la conexión GND', () => {
    const d = ready({ ...LED, parts: [...LED.parts, { ref: 'GND1', type: 'power.ground' }], nets: [...LED.nets.slice(0, 2), { name: 'N3', pins: ['D1.K', 'V1.-', 'GND1.G'] }] });
    expect(connections(d.built.circuit)).toEqual(connections(ready(LED).built.circuit));
  });

  it('avisa, sin impedirlo, de un LED que se quemaría', () => {
    const { findings } = ready(withPart(1, { props: { resistance: 10 } }));
    expect(findings.map((f) => f.id.split(':')[0])).toContain('led-burn');
  });

  it('explica cada error con lo que hace falta para corregirlo', () => {
    expect(problems(withPart(2, { type: 'display.led' }))).toContain('semiconductor.led');
    // Las conexiones de una pieza rechazada no repiten el mismo problema.
    expect(problems(withPart(2, { type: 'display.led' })).split('\n')).toHaveLength(1);
    expect(problems(withPart(1, { props: { ohms: 3 } }))).toContain('resistance');
    expect(problems(withPart(1, { props: { resistance: -3 } }))).toContain('mínimo');
    expect(problems(withPart(1, { ref: 'V1' }))).toContain('repetida');
    expect(problems(withPart(1, { ref: '1R' }))).toContain('1R');
    expect(problems(withNet(1, ['R1.2', 'D1.X']))).toContain('A, K');
    expect(problems(withNet(1, ['R1.2', 'R9.1']))).toContain('R9.1');
    expect(problems(withNet(1, ['R1.2', 'D1.A', 'R1.1']))).toContain('dos conexiones');
    expect(problems(withNet(1, ['R1.2']))).toContain('solo tiene');
    expect(problems({ ...LED, nets: LED.nets.slice(0, 2) })).toContain('tierra');
    expect(problems({ ...LED, nets: [{ name: 'GND', pins: ['V1.+', 'V1.-', 'R1.1', 'D1.K'] }, LED.nets[1]] })).toContain('cortocircuito');
    expect(problems({ ...LED, parts: [...LED.parts, { ref: 'R2', type: 'passive.resistor' }] })).toContain('R2');
    expect(problems({ ...LED, parts: [...LED.parts, { ref: 'U1', type: 'logic.and' }] })).toContain('logic.');
    expect(problems({ ...LED, programs: [{ board: 'R1', source: 'x' }] })).toContain('R1');
    expect(problems({ ...LED, parts: Array.from({ length: 200 }, (_, i) => ({ ref: `R${i}`, type: 'passive.resistor' })) })).toContain('200');
    expect(problems({ parts: 3, nets: [null, 4] })).toContain('parts');
  });

  it('recoge el motivo cuando el modelo dice que no se puede', () => {
    expect(draft({ cannot: 'No hay cámaras.' })).toEqual({ kind: 'refused', reason: 'No hay cámaras.' });
  });

  it('una placa lleva su programa y se simula en tiempo real', () => {
    const { built } = ready({
      analysis: 'op',
      parts: [{ ref: 'U1', type: 'board.raspberry-pi-pico' }, LED.parts[1], LED.parts[2]],
      nets: [{ name: 'S', pins: ['U1.GP15', 'R1.1'] }, LED.nets[1], { name: 'GND', pins: ['D1.K', 'U1.GND'] }],
      programs: [{ board: 'U1', source: 'print("hola")' }],
    });
    expect(built.simulation).toEqual({ analysis: 'interactive' });
    const board = built.circuit.components.find((c) => c.ref === 'U1');
    expect(built.code).toMatchObject([{ boardComponentId: board?.id, language: 'micropython', files: { 'main.py': 'print("hola")' } }]);
  });
});

describe('asistente: instrucciones', () => {
  it('llevan la descripción, las reglas y todas las piezas que se pueden montar', () => {
    const p = recipePrompt('  Un timbre  ', types);
    expect(p).toContain('\nUn timbre\n');
    for (const d of types) expect(p.includes(`- ${d.typeId}:`), d.typeId).toBe(!['power.ground', 'board.breadboard', 'custom.block-port'].includes(d.typeId));
  });

  it('su ejemplo de respuesta se puede montar', () => {
    expect(ready(extractJson(recipePrompt('x', types).split('Ejemplo de respuesta:')[1] ?? '')).findings).toEqual([]);
  });

  it('la corrección lista los problemas', () => {
    expect(repairPrompt(['Falta A.', 'Sobra B.'])).toContain('- Falta A.\n- Sobra B.');
  });
});

describe('insertar un circuito montado', () => {
  it('vacío: centrado y con sus referencias; con piezas: al lado, sin repetir referencias ni unir etiquetas', () => {
    const piece = ready(LED).built.circuit;
    const first = insertFragment(EMPTY_CIRCUIT, editContext, piece).circuit;
    expect(first.components.map((c) => c.ref)).toEqual(piece.components.map((c) => c.ref));

    const label = (c: Circuit): Circuit => ({ ...c, labels: [{ id: editContext.newId(), name: 'VCC', attachedTo: { componentId: c.components[0]!.id, pinId: '+' }, position: { x: 0, y: 0 } }] });
    const both = insertFragment(label(first), editContext, label(ready(LED).built.circuit)).circuit;
    expect(new Set(both.components.map((c) => c.ref)).size).toBe(both.components.length);
    expect(both.labels.map((l) => l.name)).toEqual(['VCC', 'VCC_2']);
    expect(() => Circuit.parse(both)).not.toThrow();
    const nets = connections(both);
    expect(nets).toHaveLength(5);
    expect(nets.filter((n) => n.startsWith('GND'))).toHaveLength(1);
  });
});
