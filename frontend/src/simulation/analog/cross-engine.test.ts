/**
 * Criterio de salida de la Fase 3: ngspice WASM (el motor real compilado) y el solver
 * MNA propio resuelven los mismos circuitos dentro de tolerancia, y ambos coinciden con
 * la solución analítica.
 */
import {
  DIODE_MODELS,
  GROUND,
  LED_MODELS,
  fromSpice,
  mnaOperatingPoint,
  mnaTransient,
  sampleAt,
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
});
