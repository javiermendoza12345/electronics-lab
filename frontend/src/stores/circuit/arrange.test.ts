import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import { Circuit as CircuitSchema, type Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { circuitSvg } from '../../modules/editor/export-image';
import { withArtBounds } from '../../modules/editor/realistic/RealisticArt';
import { ARRANGE_GAP, alignItems, deselectWithGroup, footprint, expandGroups, groupItems, setWireColor, ungroupItems } from './arrange';
import { componentBounds } from './geometry';
import { describeChange } from './history-labels';
import { EMPTY_CIRCUIT, addComponent, addWire, deleteItems, moveItems, pasteFragment, extractFragment, pinEnd, setProperty, type EditContext } from './operations';
import { key } from './selection';
import { autoNetColors, roundedPath } from './wire-style';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

function context(): EditContext {
  let n = 0;
  return { resolve, newId: () => `id${++n}` };
}

function threeResistors(): { circuit: Circuit; ctx: EditContext; ids: string[] } {
  const ctx = context();
  let circuit = EMPTY_CIRCUIT;
  const ids: string[] = [];
  for (const [x, y] of [
    [0, 0],
    [7, 5],
    [30, -3],
  ] as const) {
    const r = addComponent(circuit, ctx, 'passive.resistor', { x, y });
    circuit = r.circuit;
    ids.push(r.id);
  }
  return { circuit, ctx, ids };
}

const sel = (ids: readonly string[]) => new Set(ids.map((id) => key('c', id)));

describe('organizar componentes', () => {
  it('alinea por arriba y por la izquierda en la rejilla', () => {
    const { circuit, ctx, ids } = threeResistors();
    const top = alignItems(circuit, ctx, sel(ids), 'top');
    const tops = top.components.map((c) => componentBounds(c, resolve(c.typeId)!).y);
    expect(new Set(tops).size).toBe(1);
    const left = alignItems(circuit, ctx, sel(ids), 'left');
    expect(new Set(left.components.map((c) => c.position.x))).toEqual(new Set([0]));
    expect(left.components.every((c) => Number.isInteger(c.position.x) && Number.isInteger(c.position.y))).toBe(true);
  });

  it('reparte con la misma separación entre piezas', () => {
    const { circuit, ctx, ids } = threeResistors();
    const out = alignItems(circuit, ctx, sel(ids), 'hspread');
    const boxes = out.components.map((c) => componentBounds(c, resolve(c.typeId)!)).sort((a, b) => a.x - b.x);
    const gaps = boxes.slice(1).map((b, i) => b.x - (boxes[i]!.x + boxes[i]!.width));
    expect(Math.abs(gaps[0]! - gaps[1]!)).toBeLessThanOrEqual(1);
    expect(alignItems(circuit, ctx, sel(ids.slice(0, 2)), 'hspread')).toBe(circuit);
  });

  it('un grupo se selecciona, se alinea y se pega como una sola pieza', () => {
    const { circuit, ctx, ids } = threeResistors();
    const grouped = groupItems(circuit, ctx, sel(ids.slice(0, 2)));
    const group = grouped.components[0]!.group;
    expect(group).toBeDefined();
    expect(grouped.components[1]!.group).toBe(group);
    expect(expandGroups(grouped, sel([ids[0]!]))).toEqual(sel(ids.slice(0, 2)));
    expect(deselectWithGroup(grouped, sel(ids), key('c', ids[1]!))).toEqual(sel([ids[2]!]));
    // Alinear el grupo con la tercera pieza conserva la posición relativa dentro del grupo.
    const aligned = alignItems(grouped, ctx, sel(ids), 'top');
    const [a, b] = aligned.components;
    expect(b!.position.y - a!.position.y).toBe(5);
    // Al pegar, las copias forman un grupo nuevo.
    const pasted = pasteFragment(grouped, ctx, extractFragment(grouped, sel(ids.slice(0, 2))), { x: 4, y: 4 }).circuit;
    const copies = pasted.components.slice(3);
    expect(copies[0]!.group).toBeDefined();
    expect(copies[0]!.group).not.toBe(group);
    expect(copies[1]!.group).toBe(copies[0]!.group);
    const ungrouped = ungroupItems(grouped, sel(ids));
    expect(ungrouped.components.every((c) => !('group' in c))).toBe(true);
    expect(CircuitSchema.safeParse(grouped).success).toBe(true);
  });
});

/** Circuito de la captura del fallo: piezas horizontales y verticales en dos columnas. */
function mixedColumns(): { circuit: Circuit; ctx: EditContext; ids: string[] } {
  const ctx = context();
  let circuit = EMPTY_CIRCUIT;
  const ids: string[] = [];
  for (const [type, x, y, rotation] of [
    ['semiconductor.led', 0, 0, 0],
    ['passive.resistor', 9, 1, 0],
    ['electromechanical.switch-spst', 2, 6, 90],
    ['power.dc-voltage', 10, 6, 0],
    ['semiconductor.led', 0, 16, 0],
    ['passive.resistor', 10, 15, 90],
    ['electromechanical.switch-spst', 1, 24, 0],
  ] as const) {
    const r = addComponent(circuit, ctx, type, { x, y });
    circuit = r.circuit;
    if (rotation) circuit = { ...circuit, components: circuit.components.map((c) => (c.id === r.id ? { ...c, rotation } : c)) };
    ids.push(r.id);
  }
  return { circuit, ctx, ids };
}

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function expectNoOverlap(circuit: Circuit, measure: (d: NonNullable<ReturnType<typeof resolve>>) => NonNullable<ReturnType<typeof resolve>> = (d) => d): void {
  const boxes = circuit.components.map((c) => footprint(c, measure(resolve(c.typeId)!)));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      expect(overlaps(boxes[i]!, boxes[j]!), `${circuit.components[i]!.ref} y ${circuit.components[j]!.ref}`).toBe(false);
    }
  }
}

describe('alinear sin amontonar', () => {
  for (const mode of ['left', 'hcenter', 'right', 'top', 'vcenter', 'bottom', 'hspread', 'vspread'] as const) {
    for (const realistic of [false, true]) {
      it(`${mode} (${realistic ? 'realista' : 'esquema'}): ninguna pieza ni rótulo queda encima de otra`, () => {
        const { circuit, ctx, ids } = mixedColumns();
        const measure = realistic ? withArtBounds : undefined;
        const out = alignItems(circuit, ctx, sel(ids), mode, measure ? { measure } : {});
        expectNoOverlap(out, measure);
        expect(out.components.every((c) => Number.isInteger(c.position.x) && Number.isInteger(c.position.y))).toBe(true);
      });
    }
  }

  it('alinear a la izquierda deja el mismo borde y apila en el orden original', () => {
    const { circuit, ctx, ids } = mixedColumns();
    const out = alignItems(circuit, ctx, sel(ids), 'left', { measure: withArtBounds });
    const boxes = out.components.map((c) => footprint(c, withArtBounds(resolve(c.typeId)!)));
    // Las piezas quedan en la rejilla, así que el borde coincide con menos de media celda de error.
    const xs = boxes.map((b) => b.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(0.5);
    // El orden de arriba abajo se conserva y entre piezas queda al menos la separación mínima.
    const before = circuit.components.map((c) => footprint(c, withArtBounds(resolve(c.typeId)!)).y);
    const order = (ys: number[]) => ys.map((y, i) => [y, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
    const sorted = [...boxes].sort((a, b) => a.y - b.y);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.y - (sorted[i - 1]!.y + sorted[i - 1]!.height)).toBeGreaterThanOrEqual(ARRANGE_GAP - 1e-9);
    expect(order(boxes.map((b) => b.y))).toEqual(order(before));
  });

  it('las piezas que ya no chocan no se mueven en el otro eje', () => {
    const { circuit, ctx, ids } = threeResistors();
    const out = alignItems(circuit, ctx, sel(ids), 'top');
    expect(out.components.map((c) => c.position.x)).toEqual(circuit.components.map((c) => c.position.x));
  });

  it('repartir sin sitio separa lo mínimo en vez de solapar', () => {
    const ctx = context();
    let circuit = EMPTY_CIRCUIT;
    const ids: string[] = [];
    for (const x of [0, 1, 2]) {
      const r = addComponent(circuit, ctx, 'passive.resistor', { x, y: 0 });
      circuit = r.circuit;
      ids.push(r.id);
    }
    const out = alignItems(circuit, ctx, sel(ids), 'hspread');
    expectNoOverlap(out);
  });
});

describe('cables', () => {
  it('color propio o automático según la red', () => {
    const ctx = context();
    let c = EMPTY_CIRCUIT;
    const v = addComponent(c, ctx, 'power.dc-voltage', { x: 0, y: 0 });
    c = v.circuit;
    const r = addComponent(c, ctx, 'passive.resistor', { x: 10, y: 0 });
    c = r.circuit;
    const g = addComponent(c, ctx, 'power.ground', { x: 0, y: 10 });
    c = g.circuit;
    const w1 = addWire(c, ctx, pinEnd(v.id, '+'), pinEnd(r.id, resolve('passive.resistor')!.pins[0]!.id));
    c = w1.circuit;
    const w2 = addWire(c, ctx, pinEnd(v.id, '-'), pinEnd(g.id, resolve('power.ground')!.pins[0]!.id));
    c = w2.circuit;
    const w3 = addWire(c, ctx, pinEnd(r.id, resolve('passive.resistor')!.pins[1]!.id), pinEnd(g.id, resolve('power.ground')!.pins[0]!.id));
    c = w3.circuit;
    const netlist = buildNetlist(c, { resolve });
    const colors = autoNetColors(c, netlist);
    const net = (pin: string) => netlist.netOfPin.get(pin)!;
    expect(colors.get(net(`${v.id}:+`))).toBe('#dc2626');
    expect(colors.get(net(`${v.id}:-`))).toBe('#1f2937');

    const colored = setWireColor(c, new Set([key('w', w1.id!)]), '#2563eb');
    expect(colored.wires.find((w) => w.id === w1.id)?.color).toBe('#2563eb');
    expect(describeChange(c, colored)).toBe('Color de cable');
    const auto = setWireColor(colored, new Set([key('w', w1.id!)]), null);
    expect(auto.wires.find((w) => w.id === w1.id)).not.toHaveProperty('color');
    expect(setWireColor(auto, new Set([key('w', w1.id!)]), null)).toBe(auto);

    const svg = circuitSvg(colored, resolve, 10);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('stroke="#2563eb"');
    expect(svg).toContain('>R1<');
  });

  it('esquinas redondeadas sin pasar de la mitad de cada tramo', () => {
    expect(roundedPath([0, 0, 100, 0], 12)).toBe('M 0 0 L 100 0');
    expect(roundedPath([0, 0, 100, 0, 100, 100], 12)).toBe('M 0 0 L 88 0 Q 100 0 100 12 L 100 100');
    expect(roundedPath([0, 0, 10, 0, 10, 100], 12)).toBe('M 0 0 L 5 0 Q 10 0 10 5 L 10 100');
  });
});

describe('historial', () => {
  it('describe cada cambio', () => {
    const { circuit, ctx, ids } = threeResistors();
    const r1 = circuit.components[0]!;
    expect(describeChange(EMPTY_CIRCUIT, addComponent(EMPTY_CIRCUIT, ctx, 'passive.resistor', { x: 0, y: 0 }).circuit)).toBe('Añadir R1');
    expect(describeChange(circuit, moveItems(circuit, ctx, sel([r1.id]), 2, 0))).toBe('Mover R1');
    expect(describeChange(circuit, deleteItems(circuit, sel(ids.slice(0, 2))))).toBe('Borrar R1, R2');
    expect(describeChange(circuit, setProperty(circuit, ctx, r1.id, 'resistance', 220))).toBe('Cambiar R1 (resistance)');
    expect(describeChange(circuit, groupItems(circuit, ctx, sel(ids)))).toBe('Agrupar R1, R2, R3');
  });
});
