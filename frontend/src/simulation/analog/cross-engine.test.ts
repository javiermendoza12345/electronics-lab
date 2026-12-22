/**
 * Criterio de salida de la Fase 3: ngspice WASM (el motor real compilado) y el solver
 * MNA propio resuelven los mismos circuitos dentro de tolerancia, y ambos coinciden con
 * la solución analítica.
 */
import {
  BJT_MODELS,
  DIODE_MODELS,
  MOS_MODELS,
  GROUND,
  LED_MODELS,
  PACKAGE_THERMAL,
  fromSpice,
  mnaOperatingPoint,
  mnaTransient,
  sampleAt,
  settleHeat,
  toSpice,
  type AnalogCircuit,
  type AnalogResult,
  type Analysis,
  type DiodeModel,
  type Element,
} from '@elab/analog';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS } from '../core/engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';

const dir = new URL('../../../public/engines/ngspice/', import.meta.url);
const wasmBinary = readFileSync(fileURLToPath(new URL('ngspice.wasm', dir)));
const factory: NgspiceFactory = async (opts) => {
  const mod = (await import(fileURLToPath(new URL('ngspice.mjs', dir)))) as { default: NgspiceFactory };
  return mod.default({ ...opts, wasmBinary });
};

let engine: NgspiceEngine;
beforeAll(async () => {
  engine = new NgspiceEngine(factory);
  await engine.init({ limits: DEFAULT_LIMITS });
});

async function ngspice(c: AnalogCircuit, analysis: Analysis): Promise<AnalogResult> {
  const deck = toSpice(c, analysis);
  expect(await engine.load({ netlist: deck.text })).toEqual([]);
  for await (const ev of engine.run({ analysis: analysis.kind })) {
    if (ev.type === 'error') throw new Error(`${ev.error.message}\n${ev.error.detail ?? ''}`);
    if (ev.type === 'done') return fromSpice(deck, analysis, ev.result.vectors);
  }
  throw new Error('sin resultado');
}

const el = (e: Record<string, unknown>): Element => ({ componentId: 'x', ...e }) as unknown as Element;
const circuit = (nodes: string[], elements: Element[]): AnalogCircuit => ({ nodes, elements, probes: [] });

/** Diferencia máxima entre dos transitorios muestreando el de MNA en los tiempos de ngspice. */
function maxTranDiff(a: AnalogResult, b: AnalogResult, node: string, from = 0): number {
  let worst = 0;
  const ta = a.axis!;
  for (let i = 0; i < ta.length; i++) {
    const t = ta[i]!;
    if (t < from) continue;
    worst = Math.max(worst, Math.abs(a.voltages[node]![i]! - sampleAt(b.axis!, b.voltages[node]!, t)));
  }
  return worst;
}

const divider = circuit(['in', 'mid'], [
  el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 9 }),
  el({ kind: 'R', name: 'R_R1', a: 'in', b: 'mid', value: 1000 }),
  el({ kind: 'R', name: 'R_R2', a: 'mid', b: GROUND, value: 2000 }),
]);

const diodeCircuit = (model: DiodeModel, v: number, r: number) =>
  circuit(['in', 'a'], [
    el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: v }),
    el({ kind: 'R', name: 'R_R1', a: 'in', b: 'a', value: r }),
    el({ kind: 'D', name: 'D_D1', a: 'a', k: GROUND, model }),
  ]);

const rc = circuit(['in', 'out'], [
  el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 5 }),
  el({ kind: 'R', name: 'R_R1', a: 'in', b: 'out', value: 1000 }),
  el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: 1e-6, ic: 0 }),
]);

const R = 10;
const L = 1e-3;
const C = 1e-6;
const rlc = circuit(['in', 'm', 'out'], [
  el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 1 }),
  el({ kind: 'R', name: 'R_R1', a: 'in', b: 'm', value: R }),
  el({ kind: 'L', name: 'L_L1', a: 'm', b: 'out', value: L, ic: 0 }),
  el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: C, ic: 0 }),
]);

describe('ngspice y MNA frente a la solución analítica', () => {
  it('divisor (.op): ambos dan 6 V y −3 mA', async () => {
    const n = await ngspice(divider, { kind: 'op' });
    const m = mnaOperatingPoint(divider);
    for (const r of [n, m]) {
      expect(r.voltages['mid']![0]).toBeCloseTo(6, 6);
      expect(r.currents['V_V1']![0]).toBeCloseTo(-0.003, 9);
    }
  });

  it.each([
    ['1N4148', DIODE_MODELS['1N4148']!, 5, 1000],
    ['1N4007', DIODE_MODELS['1N4007']!, 12, 100],
    ['LED rojo', LED_MODELS['rojo']!, 5, 330],
    ['LED azul', LED_MODELS['azul']!, 5, 220],
  ])('diodo %s (.op): MNA y ngspice difieren menos de 0,1 mV', async (_name, model, v, r) => {
    const c = diodeCircuit(model, v, r);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    expect(Math.abs(n.voltages['a']![0]! - m.voltages['a']![0]!)).toBeLessThan(1e-4);
    expect(Math.abs(n.currents['V_V1']![0]! - m.currents['V_V1']![0]!) / Math.abs(m.currents['V_V1']![0]!)).toBeLessThan(1e-3);
  });

  it('carga RC (.tran): ambos dentro del 0,5 % de 5(1 − e^(−t/τ)) y entre sí < 10 mV', async () => {
    const analysis: Analysis = { kind: 'tran', step: 5e-6, stop: 5e-3 };
    const n = await ngspice(rc, analysis);
    const m = mnaTransient(rc, analysis.step, analysis.stop);
    for (const r of [n, m]) {
      for (const t of [1e-3, 2e-3, 5e-3]) {
        const exact = 5 * (1 - Math.exp(-t / 1e-3));
        expect(Math.abs(sampleAt(r.axis!, r.voltages['out']!, t) - exact) / exact).toBeLessThan(0.005);
      }
    }
    expect(maxTranDiff(n, m, 'out')).toBeLessThan(0.01);
  });

  it('RLC serie subamortiguado (.tran): ambos siguen la respuesta analítica y entre sí < 10 mV', async () => {
    const analysis: Analysis = { kind: 'tran', step: 2e-7, stop: 1e-3 };
    const n = await ngspice(rlc, analysis);
    const m = mnaTransient(rlc, analysis.step, analysis.stop);
    const a = R / (2 * L);
    const wd = Math.sqrt(1 / (L * C) - a * a);
    const exact = (t: number) => 1 - Math.exp(-a * t) * (Math.cos(wd * t) + (a / wd) * Math.sin(wd * t));
    for (const r of [n, m]) {
      for (const t of [5e-5, 1e-4, 2e-4, 4e-4, 8e-4]) expect(Math.abs(sampleAt(r.axis!, r.voltages['out']!, t) - exact(t))).toBeLessThan(0.01);
    }
    expect(maxTranDiff(n, m, 'out')).toBeLessThan(0.01);
  });

  it('rectificador de media onda con 1N4007 y filtro (.tran): MNA y ngspice < 20 mV', async () => {
    const c = circuit(['in', 'out'], [
      el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 0, sine: { offset: 0, amplitude: 10, frequency: 50, phaseDeg: 0 } }),
      el({ kind: 'D', name: 'D_D1', a: 'in', k: 'out', model: DIODE_MODELS['1N4007']! }),
      el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: 100e-6, ic: 0 }),
      el({ kind: 'R', name: 'R_R1', a: 'out', b: GROUND, value: 1000 }),
    ]);
    const analysis: Analysis = { kind: 'tran', step: 2e-5, stop: 0.06 };
    const n = await ngspice(c, analysis);
    const m = mnaTransient(c, analysis.step, analysis.stop);
    expect(maxTranDiff(n, m, 'out')).toBeLessThan(0.02);
    // Pico ≈ 10 V menos la caída del diodo.
    const peak = Math.max(...m.voltages['out']!);
    expect(peak).toBeGreaterThan(9);
    expect(peak).toBeLessThan(9.6);
  });

  it('paso bajo RC (.ac, solo ngspice): |H| = 1/√2 y −45° en fc', async () => {
    const c = circuit(['in', 'out'], [
      el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 0, ac: { magnitude: 1, phaseDeg: 0 } }),
      el({ kind: 'R', name: 'R_R1', a: 'in', b: 'out', value: 1000 }),
      el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: 1e-6, ic: 0 }),
    ]);
    const fc = 1 / (2 * Math.PI * 1e-3);
    const r = await ngspice(c, { kind: 'ac', sweep: 'lin', points: 1, fStart: fc, fStop: fc });
    const re = r.voltages['out']![0]!;
    const im = r.imag!.voltages['out']![0]!;
    expect(Math.hypot(re, im)).toBeCloseTo(Math.SQRT1_2, 4);
    expect((Math.atan2(im, re) * 180) / Math.PI).toBeCloseTo(-45, 2);
  });

  it.each([
    ['2N2222 en emisor común', BJT_MODELS['2N2222']!, 5, 1],
    ['2N3904 saturado', BJT_MODELS['2N3904']!, 5, 5],
  ])('BJT %s (.op): MNA y ngspice difieren menos de 0,1 mV', async (_name, model, vcc, vin) => {
    const c = circuit(['vcc', 'in', 'b', 'c'], [
      el({ kind: 'V', name: 'V_V1', p: 'vcc', n: GROUND, dc: vcc }),
      el({ kind: 'V', name: 'V_V2', p: 'in', n: GROUND, dc: vin }),
      el({ kind: 'R', name: 'R_RB', a: 'in', b: 'b', value: 47_000 }),
      el({ kind: 'R', name: 'R_RC', a: 'vcc', b: 'c', value: 1000 }),
      el({ kind: 'Q', name: 'Q_Q1', c: 'c', b: 'b', e: GROUND, model }),
    ]);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    for (const node of ['b', 'c']) expect(Math.abs(n.voltages[node]![0]! - m.voltages[node]![0]!)).toBeLessThan(1e-4);
  });

  // Saturado, el resultado de ngspice solo es exacto hasta su RELTOL (1e-3 sobre 9 V).
  it('BJT PNP 2N3906 como interruptor de lado alto (.op): MNA y ngspice < 1 mV', async () => {
    const c = circuit(['vcc', 'b', 'c'], [
      el({ kind: 'V', name: 'V_V1', p: 'vcc', n: GROUND, dc: 9 }),
      el({ kind: 'R', name: 'R_RB', a: 'b', b: GROUND, value: 100_000 }),
      el({ kind: 'R', name: 'R_RL', a: 'c', b: GROUND, value: 2200 }),
      el({ kind: 'Q', name: 'Q_Q1', c: 'c', b: 'b', e: 'vcc', model: BJT_MODELS['2N3906']! }),
    ]);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    for (const node of ['b', 'c']) expect(Math.abs(n.voltages[node]![0]! - m.voltages[node]![0]!)).toBeLessThan(1e-3);
  });

  it.each([
    ['2N7000 saturación', MOS_MODELS['2N7000']!, 3, 12, 'vdd'],
    ['2N7000 óhmica', MOS_MODELS['2N7000']!, 5, 5, 'vdd'],
    ['2N7000 cortado', MOS_MODELS['2N7000']!, 1, 5, 'vdd'],
  ])('MOSFET %s (.op): MNA y ngspice < 0,1 mV', async (_name, model, vg, vdd) => {
    const c = circuit(['vdd', 'g', 'd'], [
      el({ kind: 'V', name: 'V_V1', p: 'vdd', n: GROUND, dc: vdd }),
      el({ kind: 'V', name: 'V_V2', p: 'g', n: GROUND, dc: vg }),
      el({ kind: 'R', name: 'R_RD', a: 'vdd', b: 'd', value: 100 }),
      el({ kind: 'M', name: 'M_M1', d: 'd', g: 'g', s: GROUND, model }),
    ]);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    expect(Math.abs(n.voltages['d']![0]! - m.voltages['d']![0]!)).toBeLessThan(1e-4);
  });

  it('MOSFET de canal P BS250 (.op): MNA y ngspice < 0,1 mV', async () => {
    const c = circuit(['vdd', 'd'], [
      el({ kind: 'V', name: 'V_V1', p: 'vdd', n: GROUND, dc: 10 }),
      el({ kind: 'R', name: 'R_RL', a: 'd', b: GROUND, value: 100 }),
      el({ kind: 'M', name: 'M_M1', d: 'd', g: GROUND, s: 'vdd', model: MOS_MODELS['BS250']! }),
    ]);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    expect(Math.abs(n.voltages['d']![0]! - m.voltages['d']![0]!)).toBeLessThan(1e-4);
  });

  it.each([
    ['inversor de ganancia −4,7', 0.5, 4700],
    ['inversor saturado en el raíl', 3, 4700],
  ])('operacional %s (.op): MNA y ngspice < 0,1 mV', async (_name, vin, rf) => {
    const c = circuit(['vcc', 'vee', 'in', 'n', 'out'], [
      el({ kind: 'V', name: 'V_V1', p: 'vcc', n: GROUND, dc: 12 }),
      el({ kind: 'V', name: 'V_V2', p: GROUND, n: 'vee', dc: 12 }),
      el({ kind: 'V', name: 'V_V3', p: 'in', n: GROUND, dc: vin }),
      el({ kind: 'R', name: 'R_R1', a: 'in', b: 'n', value: 1000 }),
      el({ kind: 'R', name: 'R_R2', a: 'n', b: 'out', value: rf }),
      el({ kind: 'OA', name: 'B_U1', p: GROUND, n: 'n', out: 'out', vcc: 'vcc', vee: 'vee', gain: 1e5 }),
    ]);
    const n = await ngspice(c, { kind: 'op' });
    const m = mnaOperatingPoint(c);
    expect(Math.abs(n.voltages['out']![0]! - m.voltages['out']![0]!)).toBeLessThan(1e-4);
    const ideal = Math.max(-12, Math.min(12, (-vin * rf) / 1000));
    expect(Math.abs(m.voltages['out']![0]! - ideal)).toBeLessThan(0.05 * Math.abs(ideal));
  });

  it('seguidor con operacional ante una senoide (.tran): MNA y ngspice < 1 mV', async () => {
    const c = circuit(['vcc', 'in', 'out'], [
      el({ kind: 'V', name: 'V_V1', p: 'vcc', n: GROUND, dc: 5 }),
      el({ kind: 'V', name: 'V_V2', p: 'in', n: GROUND, dc: 2.5, sine: { offset: 2.5, amplitude: 1, frequency: 1000, phaseDeg: 0 } }),
      el({ kind: 'OA', name: 'B_U1', p: 'in', n: 'out', out: 'out', vcc: 'vcc', vee: GROUND, gain: 1e5 }),
      el({ kind: 'R', name: 'R_RL', a: 'out', b: GROUND, value: 10_000 }),
    ]);
    const analysis: Analysis = { kind: 'tran', step: 1e-5, stop: 2e-3 };
    const n = await ngspice(c, analysis);
    const m = mnaTransient(c, analysis.step, analysis.stop);
    expect(maxTranDiff(n, m, 'out')).toBeLessThan(1e-3);
  });
});

describe('efecto del calor', () => {
  const v = (name: string, p: string, dc: number): Element => el({ kind: 'V', name, componentId: name, p, n: '0', dc });
  const r = (name: string, a: string, b: string, value: number): Element => el({ kind: 'R', name, componentId: name, a, b, value });
  const heated: [string, string, AnalogCircuit][] = [
    ['diodo', '1N4007', circuit(['vcc', 'a'], [v('V1', 'vcc', 5), r('R1', 'vcc', 'a', 5), el({ kind: 'D', name: 'D1', componentId: 'x', a: 'a', k: '0', model: DIODE_MODELS['1N4007'] })])],
    ['bipolar', '2N2222', circuit(['vcc', 'b', 'e'], [v('V1', 'vcc', 12), v('V2', 'b', 1.71), r('R1', 'e', '0', 47), el({ kind: 'Q', name: 'Q1', componentId: 'x', c: 'vcc', b: 'b', e: 'e', model: BJT_MODELS['2N2222'] })])],
    ['MOSFET', '2N7000', circuit(['vcc', 'g', 'd'], [v('V1', 'vcc', 5), v('V2', 'g', 5), r('R1', 'vcc', 'd', 12), el({ kind: 'M', name: 'M1', componentId: 'x', d: 'd', g: 'g', s: '0', model: MOS_MODELS['2N7000'] })])],
  ];
  it.each(heated)('%s: los dos motores llegan al mismo equilibrio', async (_, model, c) => {
    const options = { ambient: 25, parts: new Map([['x', { package: PACKAGE_THERMAL[model]!, heatsink: 0 }]]) };
    const spice = await settleHeat(c, async (h) => ({ result: await ngspice(h, { kind: 'op' }) }), options);
    const mna = await settleHeat(c, (h) => Promise.resolve({ result: mnaOperatingPoint(h) }), options);
    expect(mna.heat.settled).toBe(true);
    expect(mna.heat.temperatures.get('x')).toBeGreaterThan(40);
    expect(Math.abs(spice.heat.temperatures.get('x')! - mna.heat.temperatures.get('x')!)).toBeLessThan(1);
    // El mismo circuito caliente, resuelto por los dos.
    const [a, b] = [await ngspice(mna.circuit, { kind: 'op' }), mnaOperatingPoint(mna.circuit)];
    for (const n of c.nodes) expect(Math.abs(a.voltages[n]![0]! - b.voltages[n]![0]!)).toBeLessThan(2e-3);
  });
});
