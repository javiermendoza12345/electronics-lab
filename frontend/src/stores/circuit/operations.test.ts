import { createCatalog } from '@elab/catalog';
import { buildNetlist, pinKey, type Netlist } from '@elab/netlist';
import { Circuit as CircuitSchema, type Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { orient, orthogonalPath, pinPosition, wirePath } from './geometry';
import { canRedo, createHistory, push, redo, undo } from './history';
import {
  EMPTY_CIRCUIT,
  EditError,
  addComponent,
  addLabel,
  addWire,
  deleteItems,
  extractFragment,
  flipItems,
  junctionEnd,
  moveItems,
  pasteFragment,
  pinEnd,
  renameLabel,
  rotateItems,
  setProperty,
  setRef,
  splitWire,
  type EditContext,
} from './operations';
import { key } from './selection';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

function context(): EditContext {
  let n = 0;
  return { resolve, newId: () => `id${++n}` };
}

/** Construye circuitos con las mismas operaciones que usa el editor. */
class Builder {
  circuit: Circuit = EMPTY_CIRCUIT;
  readonly ctx = context();

  add(typeId: string, x: number, y: number): string {
    const r = addComponent(this.circuit, this.ctx, typeId, { x, y });
    this.circuit = r.circuit;
    return r.id;
  }

  wire(a: [string, string], b: [string, string]): string {
    const r = addWire(this.circuit, this.ctx, pinEnd(...a), pinEnd(...b));
    this.circuit = r.circuit;
    return r.id!;
  }

  netlist(): Netlist {
    return buildNetlist(this.circuit, { resolve });
  }
}

const net = (nl: Netlist, comp: string, pin: string): string => nl.netOfPin.get(pinKey(comp, pin))!;

describe('geometría', () => {
  it('orienta puntos: giro horario con y hacia abajo y espejo antes del giro', () => {
    expect(orient({ x: 6, y: 0 }, 90, false)).toEqual({ x: 0, y: 6 });
    expect(orient({ x: 6, y: 0 }, 180, false)).toEqual({ x: -6, y: 0 });
    expect(orient({ x: 6, y: 0 }, 270, false)).toEqual({ x: 0, y: -6 });
    expect(orient({ x: 6, y: 0 }, 0, true)).toEqual({ x: -6, y: 0 });
    expect(orient({ x: 6, y: 1 }, 90, true)).toEqual({ x: -1, y: -6 });
  });

  it('inserta codos y elimina vértices colineales', () => {
    expect(orthogonalPath([{ x: 0, y: 0 }, { x: 4, y: 3 }])).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }]);
    expect(orthogonalPath([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0 }])).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }]);
  });
});

describe('operaciones del editor', () => {
  it('asigna referencias consecutivas y propiedades por defecto', () => {
    const b = new Builder();
    b.add('passive.resistor', 0, 0);
    const r2 = b.add('passive.resistor', 10, 0);
    const c1 = b.add('passive.capacitor', 20, 0);
    expect(b.circuit.components.map((c) => c.ref)).toEqual(['R1', 'R2', 'C1']);
    expect(b.circuit.components.find((c) => c.id === r2)?.props).toEqual({ resistance: 1000 });
    expect(b.circuit.components.find((c) => c.id === c1)?.typeVersion).toBe(1);
    expect(() => addComponent(b.circuit, b.ctx, 'nope.nope', { x: 0, y: 0 })).toThrow(EditError);
  });

  it('no crea cables a sí mismos ni duplicados, en ningún sentido', () => {
    const b = new Builder();
    const r = b.add('passive.resistor', 0, 0);
    const c = b.add('passive.capacitor', 10, 0);
    b.wire([r, '2'], [c, '1']);
    expect(addWire(b.circuit, b.ctx, pinEnd(c, '1'), pinEnd(r, '2')).id).toBeNull();
    expect(addWire(b.circuit, b.ctx, pinEnd(r, '1'), pinEnd(r, '1')).id).toBeNull();
    expect(() => addWire(b.circuit, b.ctx, pinEnd(r, 'X'), pinEnd(c, '2'))).toThrow(EditError);
  });

  it('parte un cable con una unión sin cambiar su recorrido', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0); // pines en (0,0) y (6,0)
    const r2 = b.add('passive.resistor', 20, 10); // pines en (20,10) y (26,10)
    const w = b.wire([r1, '2'], [r2, '1']);
    const before = wirePath(b.circuit, b.circuit.wires[0]!, resolve)!;
    expect(before).toEqual([{ x: 6, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }]);

    const { circuit, end } = splitWire(b.circuit, b.ctx, w, { x: 20.4, y: 4.2 });
    expect(end).toHaveProperty('junctionId');
    expect(circuit.junctions[0]!.position).toEqual({ x: 20, y: 4 });
    expect(circuit.wires).toHaveLength(2);
    const paths = circuit.wires.map((x) => wirePath(circuit, x, resolve));
    expect(paths[0]).toEqual([{ x: 6, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 4 }]);
    expect(paths[1]).toEqual([{ x: 20, y: 4 }, { x: 20, y: 10 }]);

    // Conectar sobre un extremo no crea unión: devuelve el extremo existente.
    const atPin = splitWire(b.circuit, b.ctx, w, { x: 6, y: 0 });
    expect(atPin.end).toEqual(pinEnd(r1, '2'));
    expect(atPin.circuit).toBe(b.circuit);
  });

  it('borra en cascada cables, etiquetas y uniones huérfanas', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0);
    const r2 = b.add('passive.resistor', 20, 0);
    const r3 = b.add('passive.resistor', 10, 10);
    const w = b.wire([r1, '2'], [r2, '1']);
    const split = splitWire(b.circuit, b.ctx, w, { x: 10, y: 0 });
    b.circuit = split.circuit;
    b.circuit = addWire(b.circuit, b.ctx, split.end, pinEnd(r3, '1')).circuit;
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(r3, '2'), 'OUT').circuit;
    expect(b.circuit.wires).toHaveLength(3);

    const noR3 = deleteItems(b.circuit, new Set([key('c', r3)]));
    expect(noR3.wires).toHaveLength(2);
    expect(noR3.labels).toHaveLength(0);
    expect(noR3.junctions).toHaveLength(1);

    const noJunction = deleteItems(b.circuit, new Set([key('j', (split.end as { junctionId: string }).junctionId)]));
    expect(noJunction.wires).toHaveLength(0);
    expect(noJunction.junctions).toHaveLength(0);
    expect(noJunction.components).toHaveLength(3);
  });

  it('mueve la selección y arrastra los vértices de los cables internos', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0);
    const r2 = b.add('passive.resistor', 10, 5);
    const ext = b.add('passive.resistor', 30, 0);
    b.circuit = addWire(b.circuit, b.ctx, pinEnd(r1, '2'), pinEnd(r2, '1'), [{ x: 8, y: 0 }, { x: 8, y: 5 }]).circuit;
    b.circuit = addWire(b.circuit, b.ctx, pinEnd(r2, '2'), pinEnd(ext, '1'), [{ x: 20, y: 0 }]).circuit;
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(r1, '1'), 'IN').circuit;
    const moved = moveItems(b.circuit, b.ctx, new Set([key('c', r1), key('c', r2)]), 3, 2);
    expect(moved.components.map((c) => c.position)).toEqual([{ x: 3, y: 2 }, { x: 13, y: 7 }, { x: 30, y: 0 }]);
    expect(moved.wires[0]!.points).toEqual([{ x: 11, y: 2 }, { x: 11, y: 7 }]);
    expect(moved.wires[1]!.points).toEqual([{ x: 20, y: 5 }, { x: 20, y: 0 }]);
    expect(moved.labels[0]!.position).toEqual({ x: 3, y: 2 });
  });

  it('rota y refleja manteniendo el centro, y los pines siguen en la rejilla', () => {
    const b = new Builder();
    const r = b.add('passive.resistor', 10, 10);
    const sel = new Set([key('c', r)]);
    const rotated = rotateItems(b.circuit, b.ctx, sel);
    const inst = rotated.components[0]!;
    expect(inst.rotation).toBe(90);
    const def = resolve('passive.resistor')!;
    const p1 = pinPosition(inst, def, '1')!;
    const p2 = pinPosition(inst, def, '2')!;
    expect(p1.x).toBe(p2.x);
    expect(Math.abs(p2.y - p1.y)).toBe(6);
    expect((p1.y + p2.y) / 2).toBe(10);
    for (const p of [p1, p2]) expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
    let c = rotated;
    for (let i = 0; i < 3; i++) c = rotateItems(c, b.ctx, sel);
    expect(c.components[0]).toEqual(b.circuit.components[0]);
    const flipped = flipItems(b.circuit, b.ctx, sel).components[0]!;
    expect(flipped.flipped).toBe(true);
    expect(pinPosition(flipped, def, '1')).toEqual({ x: 16, y: 10 });
  });

  it('valida referencias, propiedades y nombres de red', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0);
    b.add('passive.resistor', 10, 0);
    expect(() => setRef(b.circuit, r1, 'R2')).toThrow(/en uso/);
    expect(() => setRef(b.circuit, r1, '1R')).toThrow(EditError);
    expect(setRef(b.circuit, r1, 'Rcarga').components[0]!.ref).toBe('Rcarga');
    expect(() => setProperty(b.circuit, b.ctx, r1, 'resistance', 0)).toThrow(/mínimo/);
    expect(setProperty(b.circuit, b.ctx, r1, 'resistance', 4700).components[0]!.props['resistance']).toBe(4700);
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(r1, '1')).circuit;
    expect(b.circuit.labels[0]!.name).toBe('NET1');
    expect(() => renameLabel(b.circuit, b.circuit.labels[0]!.id, 'V out')).toThrow(EditError);
  });

  it('copia y pega con ids y referencias nuevas, conservando la conectividad interna', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0);
    const c1 = b.add('passive.capacitor', 10, 0);
    const other = b.add('passive.resistor', 30, 0);
    b.wire([r1, '2'], [c1, '1']);
    b.wire([c1, '2'], [other, '1']); // sale de la selección: no se copia
    const fragment = extractFragment(b.circuit, new Set([key('c', r1), key('c', c1)]));
    expect(fragment.wires).toHaveLength(1);
    const pasted = pasteFragment(b.circuit, b.ctx, fragment, { x: 0, y: 10 });
    expect(pasted.circuit.components.map((c) => c.ref)).toEqual(['R1', 'C1', 'R2', 'R3', 'C2']);
    expect(pasted.selection.size).toBe(3);
    const nl = buildNetlist(pasted.circuit, { resolve });
    const [newR, newC] = pasted.circuit.components.slice(3);
    expect(net(nl, newR!.id, '2')).toBe(net(nl, newC!.id, '1'));
    expect(net(nl, newR!.id, '2')).not.toBe(net(nl, r1, '2'));
    expect(CircuitSchema.safeParse(pasted.circuit).success).toBe(true);
  });
});

describe('historial', () => {
  it('deshace y rehace instantáneas y descarta el futuro al editar', () => {
    let h = createHistory(EMPTY_CIRCUIT);
    const ctx = context();
    const a = addComponent(h.present, ctx, 'passive.resistor', { x: 0, y: 0 }).circuit;
    h = push(h, a);
    const bCirc = addComponent(h.present, ctx, 'passive.capacitor', { x: 5, y: 0 }).circuit;
    h = push(h, bCirc);
    h = undo(undo(h));
    expect(h.present).toBe(EMPTY_CIRCUIT);
    h = redo(h);
    expect(h.present).toBe(a);
    h = push(h, deleteItems(h.present, new Set([key('c', a.components[0]!.id)])));
    expect(canRedo(h)).toBe(false);
    expect(push(h, h.present)).toBe(h);
  });
});

/**
 * Criterio de salida de la Fase 2: la netlist derivada del editor es correcta en
 * circuitos de prueba trazados con las operaciones reales del editor.
 */
describe('netlist de circuitos de prueba', () => {
  it('divisor de tensión con dos tierras separadas', () => {
    const b = new Builder();
    const v1 = b.add('power.dc-voltage', 0, 0);
    const r1 = b.add('passive.resistor', 4, 0);
    const r2 = b.add('passive.resistor', 14, 0);
    const g1 = b.add('power.ground', 0, 10);
    const g2 = b.add('power.ground', 24, 10);
    b.wire([v1, '+'], [r1, '1']);
    b.wire([r1, '2'], [r2, '1']);
    b.wire([v1, '-'], [g1, 'G']);
    b.wire([r2, '2'], [g2, 'G']);
    const nl = b.netlist();
    expect(nl.diagnostics).toEqual([]);
    expect(nl.nets).toHaveLength(3);
    expect(net(nl, v1, '-')).toBe('0');
    expect(net(nl, r2, '2')).toBe('0');
    expect(net(nl, v1, '+')).toBe(net(nl, r1, '1'));
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(new Set([net(nl, v1, '+'), net(nl, r1, '2'), '0']).size).toBe(3);
  });

  it('filtro RC con derivación en T sobre un cable (unión)', () => {
    const b = new Builder();
    const v = b.add('power.ac-voltage', 0, 0);
    const r = b.add('passive.resistor', 4, 0);
    const c = b.add('passive.capacitor', 20, 4);
    const out = b.add('passive.resistor', 30, 0); // carga
    const g = b.add('power.ground', 0, 12);
    b.wire([v, '+'], [r, '1']);
    const w = b.wire([r, '2'], [out, '1']);
    const split = splitWire(b.circuit, b.ctx, w, { x: 20, y: 0 });
    b.circuit = split.circuit;
    b.circuit = addWire(b.circuit, b.ctx, split.end, pinEnd(c, '1')).circuit;
    b.wire([v, '-'], [g, 'G']);
    b.wire([c, '2'], [g, 'G']);
    b.wire([out, '2'], [g, 'G']);
    const nl = b.netlist();
    expect(nl.diagnostics).toEqual([]);
    const mid = net(nl, r, '2');
    expect(net(nl, c, '1')).toBe(mid);
    expect(net(nl, out, '1')).toBe(mid);
    expect(nl.nets.find((n) => n.id === mid)!.pins).toHaveLength(3);
    expect(net(nl, c, '2')).toBe('0');
  });

  it('etiquetas de red unen partes sin cable y GND equivale a tierra', () => {
    const b = new Builder();
    const v = b.add('power.dc-voltage', 0, 0);
    const r = b.add('passive.resistor', 20, 0);
    const led = b.add('semiconductor.led', 30, 0);
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(v, '+'), 'VCC').circuit;
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(r, '1'), 'VCC').circuit;
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(v, '-'), 'GND').circuit;
    b.circuit = addLabel(b.circuit, b.ctx, pinEnd(led, 'K'), 'GND').circuit;
    b.wire([r, '2'], [led, 'A']);
    const nl = b.netlist();
    expect(nl.diagnostics).toEqual([]);
    expect(net(nl, v, '+')).toBe('VCC');
    expect(net(nl, r, '1')).toBe('VCC');
    expect(net(nl, led, 'K')).toBe('0');
    expect(nl.nets).toHaveLength(3);
  });

  it('puente de Wheatstone: cuatro nodos y el potenciómetro en el centro', () => {
    const b = new Builder();
    const v = b.add('power.dc-voltage', 0, 0);
    const g = b.add('power.ground', 0, 10);
    const [ra, rb, rc, rd] = [b.add('passive.resistor', 10, -5), b.add('passive.resistor', 10, 5), b.add('passive.resistor', 20, -5), b.add('passive.resistor', 20, 5)];
    const pot = b.add('passive.potentiometer', 30, 0);
    b.wire([v, '+'], [ra!, '1']);
    b.wire([v, '+'], [rb!, '1']);
    b.wire([ra!, '2'], [rc!, '1']);
    b.wire([rb!, '2'], [rd!, '1']);
    b.wire([rc!, '2'], [g, 'G']);
    b.wire([rd!, '2'], [g, 'G']);
    b.wire([v, '-'], [g, 'G']);
    b.wire([ra!, '2'], [pot, '1']);
    b.wire([rb!, '2'], [pot, '2']);
    b.wire([pot, 'W'], [g, 'G']);
    const nl = b.netlist();
    expect(nl.diagnostics).toEqual([]);
    expect(nl.nets).toHaveLength(4);
    expect(net(nl, ra!, '2')).not.toBe(net(nl, rb!, '2'));
    expect(net(nl, pot, 'W')).toBe('0');
  });

  it('señala pines flotantes y la falta de tierra', () => {
    const b = new Builder();
    const v = b.add('power.dc-voltage', 0, 0);
    const r = b.add('passive.resistor', 10, 0);
    b.wire([v, '+'], [r, '1']);
    const codes = b.netlist().diagnostics.map((d) => `${d.code}:${d.targets[0]?.pinId ?? ''}`);
    expect(codes).toContain('FLOATING_PIN:-');
    expect(codes).toContain('FLOATING_PIN:2');
    expect(codes).toContain('NO_GROUND:');
  });

  it('borrar el cable de una derivación desconecta solo esa rama', () => {
    const b = new Builder();
    const r1 = b.add('passive.resistor', 0, 0);
    const r2 = b.add('passive.resistor', 20, 0);
    const r3 = b.add('passive.resistor', 10, 10);
    const g = b.add('power.ground', 40, 0);
    const w = b.wire([r1, '2'], [r2, '1']);
    const split = splitWire(b.circuit, b.ctx, w, { x: 10, y: 0 });
    b.circuit = split.circuit;
    const branch = addWire(b.circuit, b.ctx, split.end, pinEnd(r3, '1'));
    b.circuit = branch.circuit;
    b.wire([r2, '2'], [g, 'G']);
    expect(net(b.netlist(), r3, '1')).toBe(net(b.netlist(), r1, '2'));
    b.circuit = deleteItems(b.circuit, new Set([key('w', branch.id!)]));
    const nl = b.netlist();
    expect(net(nl, r1, '2')).toBe(net(nl, r2, '1'));
    expect(net(nl, r3, '1')).not.toBe(net(nl, r1, '2'));
    expect(b.circuit.junctions).toHaveLength(1);
    expect(junctionEnd(b.circuit.junctions[0]!.id)).toEqual(split.end);
  });
});
