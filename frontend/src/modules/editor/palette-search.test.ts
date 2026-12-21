import { CATEGORY_LABELS, createCatalog } from '@elab/catalog';
import type { Circuit } from '@elab/schema';
import { describe, expect, it, vi } from 'vitest';
import { circuitItems, libraryItems, queryValue, searchPalette, type PaletteItem } from './palette-search';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);
const inst = (id: string, typeId: string, ref: string, props: Record<string, number | string | boolean> = {}) => ({
  id, typeId, typeVersion: 1, ref, position: { x: 0, y: 0 }, rotation: 0 as const, flipped: false, props,
});
const circuit: Circuit = {
  components: [
    inst('r1', 'passive.resistor', 'R1', { resistance: 10_000 }),
    inst('r2', 'passive.resistor', 'R2', { resistance: 4_700 }),
    inst('c1', 'passive.capacitor', 'C1', { capacitance: 4.7e-6 }),
    inst('d1', 'semiconductor.led', 'D1', { color: 'rojo' }),
  ],
  wires: [],
  junctions: [],
  labels: [{ id: 'l1', name: 'VCC', attachedTo: { componentId: 'r1', pinId: '1' }, position: { x: 0, y: 0 } }],
};

describe('paleta de comandos', () => {
  const pick = vi.fn();
  const items: PaletteItem[] = [
    { id: 'k:run', group: 'command', title: 'Iniciar simulación', keywords: 'simular', run: () => undefined },
    ...circuitItems(circuit, resolve, pick),
    ...libraryItems(catalog.list(), (d) => CATEGORY_LABELS[d.category], () => undefined),
  ];
  const titles = (q: string) => searchPalette(items, q).map((i) => i.title);

  it('lee valores con prefijo y unidad', () => {
    expect(queryValue('10k')).toBe(10_000);
    expect(queryValue('4,7 uF')).toBeCloseTo(4.7e-6);
    expect(queryValue('4k7')).toBe(4_700);
    expect(queryValue('100 Ω')).toBe(100);
    expect(queryValue('LED')).toBeNull();
  });

  it('encuentra una pieza del circuito por su referencia, valor o nombre', () => {
    expect(titles('R2')[0]).toBe('R2');
    expect(titles('10k')[0]).toBe('R1');
    expect(titles('4k7')[0]).toBe('R2');
    expect(titles('4.7uF')[0]).toBe('C1');
    expect(titles('rojo')[0]).toBe('D1');
    expect(titles('vcc')[0]).toBe('VCC');
  });

  it('elegir una pieza del circuito la señala', () => {
    searchPalette(items, '10k')[0]?.run();
    expect(pick).toHaveBeenCalledWith({ componentId: 'r1' });
  });

  it('ofrece piezas de la biblioteca y comandos sin tildes ni mayúsculas', () => {
    expect(titles('resistencia')).toContain('Resistencia');
    expect(titles('simulacion')[0]).toBe('Iniciar simulación');
  });
});
