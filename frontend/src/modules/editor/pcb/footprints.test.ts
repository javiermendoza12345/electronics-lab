import { createCatalog } from '@elab/catalog';
import type { ComponentInstance } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { placeFootprint } from './footprints';
import { PITCH_MM } from './layout';

const catalog = createCatalog();

function inst(typeId: string, extra: Partial<ComponentInstance> = {}): { inst: ComponentInstance; def: NonNullable<ReturnType<typeof catalog.get>> } {
  const def = catalog.get(typeId);
  if (!def) throw new Error(typeId);
  return { def, inst: { id: 'x', typeId, typeVersion: def.version, ref: 'U1', position: { x: 10, y: 10 }, rotation: 0, flipped: false, props: {}, ...extra } as ComponentInstance };
}

const mm = (a: { x: number; y: number } | undefined, b: { x: number; y: number } | undefined) => Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0)) * PITCH_MM;

describe('huellas reales', () => {
  it('resistencia axial de 1/4 W: agujeros a 10,16 mm', () => {
    const { inst: i, def } = inst('passive.resistor');
    const fp = placeFootprint(i, def);
    expect(mm(fp.pads.get('1'), fp.pads.get('2'))).toBeCloseTo(10.16, 2);
    expect(fp.generic).toBe(false);
  });

  it('LED de 5 mm a 2,54 mm y con la cara plana del lado del cátodo', () => {
    const { inst: i, def } = inst('semiconductor.led');
    const fp = placeFootprint(i, def);
    expect(mm(fp.pads.get('A'), fp.pads.get('K'))).toBeCloseTo(2.54, 2);
    const k = fp.pads.get('K')!;
    expect((k.x - fp.center.x) * fp.mark!.x + (k.y - fp.center.y) * fp.mark!.y).toBeGreaterThan(0);
  });

  it('TO-92 en línea cada 2,54 mm; mirando la cara plana se ve E, B, C', () => {
    for (const rotation of [0, 90, 180, 270] as const)
      for (const flipped of [false, true]) {
        const { inst: i, def } = inst('semiconductor.npn', { rotation, flipped });
        const fp = placeFootprint(i, def);
        const e = fp.pads.get('E')!;
        const b = fp.pads.get('B')!;
        const c = fp.pads.get('C')!;
        expect(mm(e, b)).toBeCloseTo(2.54, 2);
        expect(mm(b, c)).toBeCloseTo(2.54, 2);
        // Observador delante de la cara plana (en center + mark), mirando hacia el centro:
        // su derecha es la normal girada, y E debe quedar a la izquierda de C.
        const m = fp.mark!;
        const right = { x: m.y, y: -m.x };
        const side = (p: { x: number; y: number }) => (p.x - fp.center.x) * right.x + (p.y - fp.center.y) * right.y;
        expect(side(e)).toBeLessThan(side(c));
      }
  });

  it('el 555 va en un DIP-8 con las patillas en su sitio, también girado o reflejado', () => {
    for (const rotation of [0, 90, 180, 270] as const)
      for (const flipped of [false, true]) {
        const { inst: i, def } = inst('semiconductor.timer-555', { rotation, flipped });
        const fp = placeFootprint(i, def);
        const p = (id: string) => fp.pads.get(id)!;
        // Filas a 7,62 mm, patillas a 2,54 mm.
        expect(mm(p('GND'), p('VCC'))).toBeCloseTo(7.62, 2);
        expect(mm(p('GND'), p('RST'))).toBeCloseTo(7.62, 2);
        expect(mm(p('GND'), p('TRIG'))).toBeCloseTo(2.54, 2);
        // Vista desde arriba: 1→4→5→8 en sentido antihorario (con y hacia abajo, producto vectorial negativo).
        const v1 = { x: p('RST').x - p('GND').x, y: p('RST').y - p('GND').y };
        const v2 = { x: p('CTRL').x - p('RST').x, y: p('CTRL').y - p('RST').y };
        expect(v1.x * v2.y - v1.y * v2.x).toBeLessThan(0);
        for (const q of fp.pads.values()) {
          expect(Number.isInteger(q.x)).toBe(true);
          expect(Number.isInteger(q.y)).toBe(true);
        }
      }
  });

  it('el ATtiny85 va en un DIP-8 con las patillas en su orden real', () => {
    const { inst: i, def } = inst('board.attiny85');
    const fp = placeFootprint(i, def);
    const order = ['PB5', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'].map((id) => fp.pads.get(id)!);
    order.slice(1).forEach((p, k) => expect(mm(order[k], p)).toBeCloseTo(k === 3 ? 7.62 : 2.54, 2));
    // Vista desde arriba, las patillas van en sentido antihorario (y hacia abajo).
    const area = order.reduce((sum, p, k) => sum + p.x * order[(k + 1) % 8]!.y - order[(k + 1) % 8]!.x * p.y, 0);
    expect(area).toBeLessThan(0);
  });

  it('el operacional deja agujeros libres para las patillas sin conectar', () => {
    const { inst: i, def } = inst('analog.opamp');
    const fp = placeFootprint(i, def);
    expect(fp.pads.size + fp.free.length).toBe(8);
    expect(fp.free.map((f) => f.label)).toEqual(['1', '5', '8']);
  });

  it('optoacopladores en DIP-4 y DIP-6, y tiristores según su modelo', () => {
    const place = (typeId: string, props: ComponentInstance['props'] = {}) => {
      const { inst: i, def } = inst(typeId, { props });
      return placeFootprint(i, def);
    };
    const pc817 = place('semiconductor.optocoupler');
    expect(pc817.name).toBe('DIP-4');
    expect(mm(pc817.pads.get('A'), pc817.pads.get('K'))).toBeCloseTo(2.54, 2);
    expect(mm(pc817.pads.get('A'), pc817.pads.get('C'))).toBeCloseTo(7.62, 2);
    const moc = place('semiconductor.optotriac');
    expect(moc.name).toBe('DIP-6');
    expect(moc.free.map((f) => f.label)).toEqual(['3', '5']);
    expect(mm(moc.pads.get('T1'), moc.pads.get('T2'))).toBeCloseTo(5.08, 2);
    expect(place('semiconductor.triac', { model: 'BT136' }).name).toBe('TO-220');
    const small = place('semiconductor.triac', { model: 'MAC97A8' });
    expect(small.name).toBe('TO-92');
    // La puerta del MAC97A8 va en el centro.
    expect(mm(small.pads.get('MT1'), small.pads.get('MT2'))).toBeCloseTo(5.08, 2);
    expect(mm(small.pads.get('G'), small.pads.get('MT2'))).toBeCloseTo(2.54, 2);
  });

  it('las piezas sin huella propia conservan los pines del esquema', () => {
    const { inst: i, def } = inst('logic.and');
    const fp = placeFootprint(i, def);
    expect(fp.generic).toBe(true);
    expect(fp.pads.get('A')).toEqual({ x: 10, y: 10 });
  });
});
