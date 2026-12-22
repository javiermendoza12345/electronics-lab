import { describe, expect, it, vi } from 'vitest';
import { bjtAt, diodeAt, heatedCircuit, mosAt, settleHeat, type ThermalPart } from './heat.js';
import type { AnalogCircuit, Element } from './ir.js';
import { mnaOperatingPoint } from './mna/solver.js';
import { BJT_MODELS, DIODE_MODELS, LED_MODELS, MOS_MODELS } from './models.js';
import { PACKAGE_THERMAL } from './thermal.js';

const make = (nodes: string[], elements: Element[]): AnalogCircuit => ({ nodes, elements, probes: [] });
const V = (name: string, p: string, dc: number): Element => ({ kind: 'V', name, componentId: name, p, n: '0', dc });
const R = (name: string, a: string, b: string, value: number): Element => ({ kind: 'R', name, componentId: name, a, b, value });
const I = (name: string, n: string, dc: number): Element => ({ kind: 'I', name, componentId: name, p: '0', n, dc });

const solve = (c: AnalogCircuit) => Promise.resolve({ result: mnaOperatingPoint(c) });
const part = (model: string, heatsink = 0): ThermalPart => ({ package: PACKAGE_THERMAL[model]!, heatsink });
const volts = (c: AnalogCircuit, net: string): number => mnaOperatingPoint(c).voltages[net]?.[0] ?? Number.NaN;

/** Tensión de una unión a corriente fija, a 27 °C y 50 °C más caliente: deriva en mV/°C. */
const drift = (c: AnalogCircuit, id: string, net: string): number => (volts(heatedCircuit(c, new Map([[id, 77]])), net) - volts(c, net)) * 20;

describe('modelos calientes', () => {
  it('a 27 °C no cambian', () => {
    const m = BJT_MODELS['2N3904']!;
    expect(bjtAt(m, 27)).toMatchObject({ is: m.is, bf: m.bf, br: m.br, nf: 1 });
    const mos = MOS_MODELS.IRLZ44N!;
    const hot = mosAt(mos, 27);
    expect(hot.kp).toBe(mos.kp);
    expect(hot.vto).toBe(mos.vto);
    expect(hot.is / mos.is).toBeCloseTo(1, 9);
    expect(diodeAt(DIODE_MODELS['1N4148']!, 27).is).toBe(DIODE_MODELS['1N4148']!.is);
  });

  it.each([
    ['1N4148', DIODE_MODELS['1N4148']!, -2.5, -1.5],
    ['1N34A', DIODE_MODELS['1N34A']!, -2.5, -1],
    ['LED rojo', LED_MODELS.rojo!, -2.5, -1.5],
    ['LED azul', LED_MODELS.azul!, -2.5, -1.5],
  ])('la caída de un %s baja unos 2 mV por grado', (_, model, min, max) => {
    const mv = drift(make(['a'], [I('i1', 'a', 5e-3), { kind: 'D', name: 'd1', componentId: 'd1', a: 'a', k: '0', model }]), 'd1', 'a');
    expect(mv).toBeGreaterThan(min);
    expect(mv).toBeLessThan(max);
  });

  it('VBE baja unos 2 mV por grado y la ganancia sube', () => {
    const model = BJT_MODELS['2N3904']!;
    const c = make(['b', 'c'], [I('i1', 'b', 10e-6), V('v1', 'c', 5), { kind: 'Q', name: 'q1', componentId: 'q1', c: 'c', b: 'b', e: '0', model }]);
    expect(drift(c, 'q1', 'b')).toBeGreaterThan(-2.5);
    expect(drift(c, 'q1', 'b')).toBeLessThan(-1.4);
    expect(bjtAt(model, 125).bf / model.bf).toBeCloseTo(1.53, 1);
  });

  it('un MOSFET conduce peor saturado de puerta y su diodo parásito cae menos', () => {
    const model = MOS_MODELS.IRLZ44N!;
    const on = make(['d', 'g'], [V('v1', 'g', 5), I('i1', 'd', 10), { kind: 'M', name: 'm1', componentId: 'm1', d: 'd', g: 'g', s: '0', model }]);
    const hot = volts(heatedCircuit(on, new Map([['m1', 150]])), 'd') / volts(on, 'd');
    // Hoja de datos del IRLZ44N: RDS(on) a 150 °C es de 1,6 a 2 veces la de 25 °C.
    expect(hot).toBeGreaterThan(1.4);
    expect(hot).toBeLessThan(2);
    const body = make(['s'], [I('i1', 's', 0.1), { kind: 'M', name: 'm1', componentId: 'm1', d: '0', g: 's', s: 's', model }]);
    expect(drift(body, 'm1', 's')).toBeLessThan(-1);
  });
});

describe('equilibrio térmico', () => {
  /** Diodo alimentado por una resistencia pequeña: se calienta y su caída baja. */
  const diode = make(['vcc', 'a'], [V('v1', 'vcc', 5), R('r1', 'vcc', 'a', 5), { kind: 'D', name: 'd1', componentId: 'd1', a: 'a', k: '0', model: DIODE_MODELS['1N4007']! }]);

  it('la temperatura simulada y la que resulta coinciden', async () => {
    const out = await settleHeat(diode, solve, { ambient: 25, parts: new Map([['d1', part('1N4007')]]) });
    const t = out.heat.temperatures.get('d1')!;
    const va = out.run.result.voltages.a![0]!;
    expect(out.heat.settled).toBe(true);
    expect(Math.abs(25 + 100 * va * ((5 - va) / 5) - t)).toBeLessThan(0.6);
    expect(t).toBeGreaterThan(70);
    expect(t).toBeLessThan(out.heat.cold.get('d1')!);
  });

  it('si nada se calienta, no repite ni toca el circuito', async () => {
    const cool = make(['vcc', 'a'], [V('v1', 'vcc', 5), R('r1', 'vcc', 'a', 1000), diode.elements[2]!]);
    const run = vi.fn(solve);
    const out = await settleHeat(cool, run, { ambient: 25, parts: new Map([['d1', part('1N4007')]]) });
    expect(run).toHaveBeenCalledTimes(1);
    expect(out.circuit).toBe(cool);
    expect(out.heat.temperatures.size).toBe(0);
  });

  it('el aire caliente cambia también las piezas sin datos térmicos', async () => {
    const led = make(['vcc', 'a'], [V('v1', 'vcc', 5), R('r1', 'vcc', 'a', 330), { kind: 'D', name: 'd1', componentId: 'd1', a: 'a', k: '0', model: LED_MODELS.rojo! }]);
    const out = await settleHeat(led, solve, { ambient: 85, parts: new Map() });
    expect(out.heat.temperatures.get('d1')).toBe(85);
    expect(out.run.result.voltages.a![0]!).toBeLessThan(volts(led, 'a') - 0.08);
  });

  /** Polarización con la base a tensión fija; con resistencia de emisor o sin ella. */
  const biased = (vb: number, re: number) =>
    make(['vcc', 'b', 'e'], [V('v1', 'vcc', 12), V('v2', 'b', vb), R('re', 'e', '0', re), { kind: 'Q', name: 'q1', componentId: 'q1', c: 'vcc', b: 'b', e: 'e', model: BJT_MODELS['2N2222']! }]);

  it('sin resistencia de emisor un transistor se embala; con ella se estabiliza', async () => {
    const options = { ambient: 25, parts: new Map([['q1', part('2N2222')]]) };
    const loose = await settleHeat(biased(0.71, 0.001), solve, options);
    expect(loose.heat.cold.get('q1')).toBeLessThan(100);
    expect(loose.heat.temperatures.get('q1')).toBe(250);
    const held = await settleHeat(biased(1.71, 100), solve, options);
    expect(held.heat.settled).toBe(true);
    expect(held.heat.temperatures.get('q1')).toBeLessThan(65);
  });

  it('si una repetición falla, se queda con la última buena', async () => {
    let n = 0;
    const flaky = (c: AnalogCircuit) => (++n > 1 ? Promise.reject(new Error('no converge')) : solve(c));
    const options = { ambient: 25, parts: new Map([['d1', part('1N4007')]]) };
    const out = await settleHeat(diode, flaky, options);
    expect(out.heat.settled).toBe(false);
    expect(out.circuit.elements).toEqual(diode.elements);
    n = 0;
    await expect(settleHeat(diode, flaky, options, () => true)).rejects.toThrow('no converge');
  });
});
