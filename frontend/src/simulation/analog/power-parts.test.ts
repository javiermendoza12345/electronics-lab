/**
 * Tiristor, triac, optoacopladores, batería y panel solar: se construyen como en el editor y se
 * resuelven con los dos motores, que deben coincidir entre sí y con la hoja de datos.
 */
import { CircuitBuilder, resolveType } from '@elab/academy';
import { BATTERY_TYPES, lowerToAnalog, mnaOperatingPoint, sampleAt, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import { ArduinoSimulation } from '@elab/arduino';
import { BATTERY_OPTIONS } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { connectInMemory } from '../core/in-memory-worker';
import { MnaEngine } from '../engines/mna/mna-engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';
import { AnalogSimulator } from './simulator';

const dir = new URL('../../../public/engines/ngspice/', import.meta.url);
const wasmBinary = readFileSync(fileURLToPath(new URL('ngspice.wasm', dir)));
const factory: NgspiceFactory = async (opts) => {
  const mod = (await import(fileURLToPath(new URL('ngspice.mjs', dir)))) as { default: NgspiceFactory };
  return mod.default({ ...opts, wasmBinary });
};
const sim = new AnalogSimulator({
  factories: {
    ngspice: () => connectInMemory(new NgspiceEngine(factory) as never).worker,
    mna: () => connectInMemory(new MnaEngine() as never).worker,
  },
});
afterAll(() => sim.dispose());

const ENGINES = ['ngspice', 'mna'] as const;

type Part = readonly [id: string, typeId: string, props?: Record<string, number | string | boolean>];

/** Circuito descrito por sus piezas y las listas de pines unidos; «0» es la tierra. */
function circuit(parts: readonly Part[], nets: readonly (readonly string[])[], realtime = false) {
  let b = new CircuitBuilder().add('gnd', 'power.ground', -20, 0);
  parts.forEach(([id, type, props], i) => (b = b.add(id, type, 20 * i, 20 * i, props ?? {})));
  for (const [first = '', ...rest] of nets.map((n) => n.map((p) => (p === '0' ? 'gnd.G' : p)))) for (const p of rest) b = b.wire(first, p);
  const netlist = buildNetlist(b.build(), { resolve: resolveType });
  const { circuit: analog, diagnostics } = lowerToAnalog(netlist, resolveType, { realtime });
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return { analog, net: (pin: string) => netlist.netOfPin.get(pin.replace('.', ':')) ?? '0' };
}

const run = async (analog: AnalogCircuit, analysis: Analysis, engine: (typeof ENGINES)[number]): Promise<AnalogResult> => (await sim.run(analog, analysis, engine)).result;
const at = (r: AnalogResult, net: string, t: number): number => (net === '0' ? 0 : sampleAt(r.axis!, r.voltages[net]!, t));
const op = (r: AnalogResult, net: string): number => r.voltages[net]?.[0] ?? 0;

describe.each(ENGINES)('control de potencia con %s', (engine) => {
  it('el tiristor se dispara con un pulso de puerta y sigue conduciendo sin él', async () => {
    const { analog, net } = circuit(
      [['v', 'power.dc-voltage', { voltage: 12 }], ['rl', 'passive.resistor', { resistance: 100 }], ['q', 'semiconductor.thyristor'], ['fg', 'instrument.function-generator', { shape: 'cuadrada', frequency: 10, amplitude: 2.5, offset: 2.5, duty: 1 }], ['rg', 'passive.resistor', { resistance: 470 }], ['c', 'passive.capacitor', { capacitance: 1e-7 }], ['rk', 'passive.resistor', { resistance: 1000 }]],
      [['v.+', 'rl.1'], ['rl.2', 'q.A'], ['0', 'v.-', 'fg.-', 'q.K', 'rk.2'], ['fg.+', 'c.1'], ['c.2', 'rg.1'], ['rg.2', 'q.G', 'rk.1']],
    );
    const r = await run(analog, { kind: 'tran', step: 2e-6, stop: 5e-3 }, engine);
    expect(at(r, net('q.A'), 4e-3)).toBeGreaterThan(0.6);
    expect(at(r, net('q.A'), 4e-3)).toBeLessThan(1.1);
  });

  it('sin disparo el tiristor bloquea, también en el punto de operación; con puerta conduce', async () => {
    const make = (gate: number) =>
      circuit(
        [['v', 'power.dc-voltage', { voltage: 12 }], ['rl', 'passive.resistor', { resistance: 100 }], ['q', 'semiconductor.thyristor'], ['vg', 'power.dc-voltage', { voltage: gate }], ['rg', 'passive.resistor', { resistance: 470 }]],
        [['v.+', 'rl.1'], ['rl.2', 'q.A'], ['0', 'v.-', 'vg.-', 'q.K'], ['vg.+', 'rg.1'], ['rg.2', 'q.G']],
      );
    const off = make(0);
    expect(op(await run(off.analog, { kind: 'op' }, engine), off.net('q.A'))).toBeGreaterThan(11.9);
    const on = make(5);
    expect(op(await run(on.analog, { kind: 'op' }, engine), on.net('q.A'))).toBeLessThan(1.1);
  });

  it.each([['BT151', 2e-3], ['2N5064', 0.1e-3]] as const)('el %s se dispara con la corriente de puerta de su hoja de datos', async (model, amps) => {
    const make = (gate: number) =>
      circuit(
        [['v', 'power.dc-voltage', { voltage: 12 }], ['rl', 'passive.resistor', { resistance: 100 }], ['q', 'semiconductor.thyristor', { model }], ['ig', 'power.dc-current', { current: gate }]],
        [['v.+', 'rl.1'], ['rl.2', 'q.A'], ['0', 'v.-', 'ig.+', 'q.K'], ['ig.-', 'q.G']],
      );
    const under = make(amps * 0.8);
    expect(op(await run(under.analog, { kind: 'op' }, engine), under.net('q.A'))).toBeGreaterThan(11.9);
    const over = make(amps * 1.3);
    expect(op(await run(over.analog, { kind: 'op' }, engine), over.net('q.A'))).toBeLessThan(1.1);
  });

  it('en alterna el tiristor rectifica y se apaga solo al pasar por cero', async () => {
    const { analog, net } = circuit(
      [['v', 'power.ac-voltage', { amplitude: 24, frequency: 60 }], ['rl', 'passive.resistor', { resistance: 50 }], ['q', 'semiconductor.thyristor'], ['rg', 'passive.resistor', { resistance: 1000 }], ['d', 'semiconductor.diode', { model: '1N4007' }]],
      [['v.+', 'rl.1'], ['rl.2', 'q.A', 'rg.1'], ['rg.2', 'd.A'], ['d.K', 'q.G'], ['0', 'v.-', 'q.K']],
    );
    const T = 1 / 60;
    const r = await run(analog, { kind: 'tran', step: 1e-5, stop: 3 * T }, engine);
    for (const k of [0, 1, 2]) {
      expect(at(r, net('q.A'), (k + 0.25) * T)).toBeLessThan(1.2);
      expect(at(r, net('q.A'), (k + 0.75) * T)).toBeLessThan(-23);
    }
  });

  it.each(['BT136', 'BTA16', 'MAC97A8'])('el triac %s conduce los dos semiciclos si se dispara y ninguno si no', async (model) => {
    const make = (gate: boolean) =>
      circuit(
        [['v', 'power.ac-voltage', { amplitude: 170, frequency: 60 }], ['rl', 'passive.resistor', { resistance: 300 }], ['q', 'semiconductor.triac', { model }], ['rg', 'passive.resistor', { resistance: 330 }]],
        [['v.+', 'rl.1'], ['rl.2', 'q.MT2', ...(gate ? ['rg.1'] : [])], ['rg.2', 'q.G', ...(gate ? [] : ['rg.1'])], ['0', 'v.-', 'q.MT1']],
      );
    const T = 1 / 60;
    const on = make(true);
    const r = await run(on.analog, { kind: 'tran', step: 2e-5, stop: 2 * T }, engine);
    for (const k of [0.25, 0.75, 1.25, 1.75]) expect(Math.abs(at(r, on.net('q.MT2'), k * T))).toBeLessThan(1.6);
    const off = make(false);
    const s = await run(off.analog, { kind: 'tran', step: 2e-5, stop: 2 * T }, engine);
    expect(at(s, off.net('q.MT2'), 1.25 * T)).toBeCloseTo(170, 0);
    expect(at(s, off.net('q.MT2'), 1.75 * T)).toBeCloseTo(-170, 0);
  });

  it('un triac con carga inductiva (motor, transformador) se apaga sin que el simulador se atasque', { timeout: 60_000 }, async () => {
    const { analog, net } = circuit(
      [['v', 'power.ac-voltage', { amplitude: 170, frequency: 60 }], ['rl', 'passive.resistor', { resistance: 50 }], ['l', 'passive.inductor', { inductance: 0.1 }], ['q', 'semiconductor.triac'], ['rg', 'passive.resistor', { resistance: 330 }], ['rs', 'passive.resistor', { resistance: 100 }], ['cs', 'passive.capacitor', { capacitance: 1e-7 }]],
      [['v.+', 'rl.1'], ['rl.2', 'l.1'], ['l.2', 'q.MT2', 'rg.1', 'rs.1'], ['rs.2', 'cs.1'], ['rg.2', 'q.G'], ['0', 'v.-', 'q.MT1', 'cs.2']],
    );
    const r = await run(analog, { kind: 'tran', step: 2e-5, stop: 0.05 }, engine);
    expect(Math.abs(at(r, net('q.MT2'), 0.045))).toBeLessThan(170);
  });

  it('el optoacoplador da CTR veces la corriente del LED y aísla los dos lados', async () => {
    const { analog } = circuit(
      [['v1', 'power.dc-voltage', { voltage: 5 }], ['r1', 'passive.resistor', { resistance: 1000 }], ['u', 'semiconductor.optocoupler', { ctr: 100 }], ['v2', 'power.dc-voltage', { voltage: 12 }], ['am', 'instrument.ammeter'], ['r2', 'passive.resistor', { resistance: 470 }]],
      [['v1.+', 'r1.1'], ['r1.2', 'u.A'], ['0', 'v1.-', 'u.K'], ['v2.+', 'am.+'], ['am.-', 'r2.1'], ['r2.2', 'u.C'], ['u.E', 'v2.-']],
    );
    const r = await run(analog, { kind: 'op' }, engine);
    const led = -(r.currents['V_v1'] ?? r.currents['V_V1'])![0]!;
    const out = r.currents[analog.probes[0]!.kind === 'current' ? analog.probes[0]!.element : '']![0]!;
    expect(led).toBeGreaterThan(3.7e-3);
    expect(out / led).toBeCloseTo(1, 1);
  });

  it.each([
    ['MOC3021 (disparo inmediato)', 0.27],
    ['MOC3041 (cruce por cero)', 0.55],
  ])('el optotriac %s dispara un triac de potencia', async (model, firstOn) => {
    // El LED se enciende a 1/4 de ciclo, con la tensión en su pico.
    const T = 1 / 60;
    const { analog, net } = circuit(
      [['v', 'power.ac-voltage', { amplitude: 170, frequency: 60 }], ['rl', 'passive.resistor', { resistance: 200 }], ['q', 'semiconductor.triac'], ['u', 'semiconductor.optotriac', { model }], ['r', 'passive.resistor', { resistance: 330 }], ['fg', 'instrument.function-generator', { shape: 'cuadrada', frequency: 60 / 4, amplitude: 2.5, offset: 2.5, duty: 99 }], ['rf', 'passive.resistor', { resistance: 220 }]],
      [['v.+', 'rl.1'], ['rl.2', 'q.MT2', 'r.1'], ['r.2', 'u.T2'], ['u.T1', 'q.G'], ['0', 'v.-', 'q.MT1', 'u.K', 'fg.-'], ['fg.+', 'rf.1'], ['rf.2', 'u.A']],
    );
    const shifted: AnalogCircuit = { ...analog, elements: analog.elements.map((e) => (e.kind === 'V' && e.sine ? { ...e, sine: { ...e.sine, phaseDeg: 90 }, dc: 170 } : e)) };
    const r = await run(shifted, { kind: 'tran', step: 1e-5, stop: 1.5 * T }, engine);
    const mt2 = net('q.MT2');
    // Con la fase a 90° el primer paso por cero llega a T/4.
    const early = Math.abs(at(r, mt2, 0.05 * T));
    if (firstOn < 0.5) expect(early).toBeLessThan(2);
    else expect(early).toBeGreaterThan(150);
    for (const k of [0.5, 1, 1.45]) expect(Math.abs(at(r, mt2, k * T))).toBeLessThan(2);
  });
});

describe.each(ENGINES)('energía con %s', (engine) => {
  it('las pilas dan su tensión nueva en vacío y caen con la carga', async () => {
    const { analog, net } = circuit([['b', 'power.battery'], ['r', 'passive.resistor', { resistance: 100 }]], [['b.+', 'r.1'], ['0', 'b.-', 'r.2']]);
    expect(op(await run(analog, { kind: 'op' }, engine), net('b.+'))).toBeCloseTo((9.48 * 100) / 101.7, 2);
  });

  it('una batería se descarga a la velocidad que dice su capacidad y al acabarse se apaga', async () => {
    // 1000 mAh a unos 0,4 A: dos horas y media.
    const { analog, net } = circuit([['b', 'power.battery', { type: 'Li-ion 18650 (3,7 V)', capacity: 1000 }], ['r', 'passive.resistor', { resistance: 10 }]], [['b.+', 'r.1'], ['0', 'b.-', 'r.2']]);
    const r = await run(analog, { kind: 'tran', step: 20, stop: 4 * 3600 }, engine);
    const charge = r.voltages[analog.supplies![0]!.battery!.charge]!;
    expect(sampleAt(r.axis!, charge, 3600)).toBeGreaterThan(0.58);
    expect(sampleAt(r.axis!, charge, 3600)).toBeLessThan(0.62);
    expect(at(r, net('b.+'), 3600)).toBeCloseTo(3.8, 1);
    expect(at(r, net('b.+'), 3.5 * 3600)).toBeLessThan(0.1);
  });

  it('el panel da su corriente de cortocircuito, su tensión en vacío y menos con menos luz', async () => {
    const make = async (ohms: number, irradiance: number) => {
      const { analog, net } = circuit([['p', 'power.solar-panel', { irradiance }], ['r', 'passive.resistor', { resistance: ohms }]], [['p.+', 'r.1'], ['0', 'p.-', 'r.2']]);
      const v = op(await run(analog, { kind: 'op' }, engine), net('p.+'));
      return { v, i: v / ohms };
    };
    expect((await make(1e6, 1000)).v).toBeCloseTo(7.2, 1);
    expect((await make(0.1, 1000)).i).toBeCloseTo(0.2, 2);
    expect((await make(0.1, 500)).i).toBeCloseTo(0.1, 2);
    expect((await make(100, 0)).v).toBeLessThan(0.01);
    const best = Math.max(...(await Promise.all([25, 28, 30, 33, 36, 40].map((r) => make(r, 1000)))).map((x) => x.v * x.i));
    // Factor de forma de un panel de silicio: del 70 al 80 %.
    expect(best / (7.2 * 0.2)).toBeGreaterThan(0.68);
    expect(best / (7.2 * 0.2)).toBeLessThan(0.82);
  });

  it('el panel carga la batería a través de un diodo', async () => {
    const { analog } = circuit(
      [['p', 'power.solar-panel'], ['d', 'semiconductor.diode', { model: '1N4007' }], ['b', 'power.battery', { type: 'Li-ion 18650 (3,7 V)', charge: 20 }]],
      [['p.+', 'd.A'], ['d.K', 'b.+'], ['0', 'p.-', 'b.-']],
    );
    const r = await run(analog, { kind: 'tran', step: 10, stop: 3600 }, engine);
    const charge = r.voltages[analog.supplies!.find((s) => s.battery)!.battery!.charge]!;
    // 0,2 A durante una hora en una de 2600 mAh: casi 8 puntos más.
    expect(charge[charge.length - 1]).toBeGreaterThan(0.27);
    expect(charge[charge.length - 1]).toBeLessThan(0.28);
  });
});

it('los tipos de batería del catálogo son los del simulador', () => {
  expect([...BATTERY_OPTIONS]).toEqual(Object.keys(BATTERY_TYPES));
});

describe('en tiempo real', () => {
  it('un tiristor se queda enganchado al soltar el pulsador', () => {
    const { analog, net } = circuit(
      [['v', 'power.dc-voltage', { voltage: 9 }], ['rl', 'passive.resistor', { resistance: 220 }], ['q', 'semiconductor.thyristor', { model: '2N5064' }], ['s', 'electromechanical.pushbutton'], ['rg', 'passive.resistor', { resistance: 1000 }]],
      [['v.+', 'rl.1', 's.1'], ['rl.2', 'q.A'], ['s.2', 'rg.1'], ['rg.2', 'q.G'], ['0', 'v.-', 'q.K']],
      true,
    );
    const live = new ArduinoSimulation(analog, new Map());
    live.run(0.01);
    expect(live.voltage(net('q.A'))).toBeGreaterThan(8.9);
    live.setClosed('s', true);
    live.run(0.01);
    live.setClosed('s', false);
    live.run(0.05);
    expect(live.voltage(net('q.A'))).toBeLessThan(1.1);
  });

  it('la luz del panel se cambia con su mando', () => {
    const { analog, net } = circuit([['p', 'power.solar-panel'], ['r', 'passive.resistor', { resistance: 10 }]], [['p.+', 'r.1'], ['0', 'p.-', 'r.2']], true);
    const live = new ArduinoSimulation(analog, new Map());
    live.run(0.001);
    expect(live.voltage(net('p.+'))).toBeCloseTo(2, 1);
    live.setSensor('p', 250);
    live.run(0.001);
    expect(live.voltage(net('p.+'))).toBeCloseTo(0.5, 1);
    expect(mnaOperatingPoint(analog).voltages[net('p.+')]![0]).toBeCloseTo(2, 1);
  });
});
