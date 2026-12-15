/**
 * Pruebas de precisión del motor ngspice WASM real (no simulado). Comparan contra la
 * solución analítica de cada circuito. Requieren el artefacto compilado en
 * public/engines/ngspice (ver engines-build/ngspice).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, type SimulationEvent } from '../../core/engine';
import { NgspiceEngine, validateNetlist, type SpiceResult } from './ngspice-engine';
import type { NgspiceFactory } from './ngspice-module';

const dir = new URL('../../../../public/engines/ngspice/', import.meta.url);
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

async function simulate(netlist: string): Promise<SpiceResult> {
  expect(await engine.load({ netlist })).toEqual([]);
  const events: SimulationEvent<SpiceResult>[] = [];
  for await (const e of engine.run({ analysis: 'op' })) events.push(e);
  const done = events.find((e) => e.type === 'done');
  if (!done || done.type !== 'done') throw new Error(`Sin resultado: ${JSON.stringify(events.filter((e) => e.type === 'error'))}`);
  return done.result;
}

const relErr = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);
const at = (time: Float64Array, values: Float64Array, t: number): number => {
  // Interpolación lineal en el instante t.
  let i = time.findIndex((x) => x >= t);
  if (i <= 0) i = 1;
  const t0 = time[i - 1]!, t1 = time[i]!, v0 = values[i - 1]!, v1 = values[i]!;
  return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
};

describe('ngspice WASM', () => {
  it('divisor de tensión (.op): 9 V, 1 kΩ y 2 kΩ dan 6 V y 3 mA', async () => {
    const r = await simulate(['divisor', 'V1 in 0 DC 9', 'R1 in mid 1k', 'R2 mid 0 2k', '.op', '.end'].join('\n'));
    expect(r.plot).toMatch(/^op/);
    expect(r.vectors['mid']?.real[0]).toBeCloseTo(6, 9);
    expect(r.vectors['in']?.real[0]).toBeCloseTo(9, 9);
    // ngspice reporta la corriente que entra por el terminal + de la fuente.
    expect(r.vectors['v1#branch']?.real[0]).toBeCloseTo(-0.003, 12);
  });

  it('carga de un RC (.tran): v(τ) = 5·(1 − e⁻¹) con error < 0,5 %', async () => {
    const r = await simulate(
      ['rc', 'V1 in 0 PULSE(0 5 0 1n 1n 1 2)', 'R1 in out 1k', 'C1 out 0 1u IC=0', '.tran 1u 5m uic', '.end'].join('\n'),
    );
    const time = r.vectors['time']!.real;
    const out = r.vectors['out']!.real;
    expect(relErr(at(time, out, 1e-3), 5 * (1 - Math.exp(-1)))).toBeLessThan(0.005);
    expect(relErr(at(time, out, 5e-3), 5 * (1 - Math.exp(-5)))).toBeLessThan(0.005);
  });

  it('paso bajo RC (.ac): |H(fc)| = 1/√2 y fase −45° en fc = 1/(2πRC)', async () => {
    const fc = 1 / (2 * Math.PI * 1e3 * 1e-6);
    const r = await simulate(['ac', 'V1 in 0 DC 0 AC 1', 'R1 in out 1k', 'C1 out 0 1u', `.ac lin 1 ${fc} ${fc}`, '.end'].join('\n'));
    const re = r.vectors['out']!.real[0]!;
    const im = r.vectors['out']!.imag![0]!;
    expect(relErr(Math.hypot(re, im), Math.SQRT1_2)).toBeLessThan(1e-6);
    expect((Math.atan2(im, re) * 180) / Math.PI).toBeCloseTo(-45, 4);
  });

  it('diodo 1N4148 en serie con 1 kΩ a 5 V: Vd entre 0,6 y 0,75 V y KCL se cumple', async () => {
    const r = await simulate(
      ['diodo', 'V1 in 0 DC 5', 'R1 in a 1k', 'D1 a 0 D1N4148', '.model D1N4148 D(IS=2.52n RS=0.568 N=1.752 BV=100 IBV=100u CJO=4p M=0.4 TT=20n)', '.op', '.end'].join('\n'),
    );
    const vd = r.vectors['a']!.real[0]!;
    expect(vd).toBeGreaterThan(0.6);
    expect(vd).toBeLessThan(0.75);
    // Corriente por la resistencia = corriente de la fuente.
    expect(relErr((5 - vd) / 1e3, -r.vectors['v1#branch']!.real[0]!)).toBeLessThan(1e-6);
  });

  it('informa de una netlist inválida como diagnóstico del motor', async () => {
    const d = await engine.load({ netlist: ['mal', 'R1 a', '.op', '.end'].join('\n') });
    expect(d[0]).toMatchObject({ source: 'engine', severity: 'error', code: 'NETLIST_REJECTED' });
  });

  it('un análisis abortado (dos fuentes ideales en paralelo) es error, no un resultado viejo', async () => {
    expect(await engine.load({ netlist: ['lazo', 'V1 a 0 1', 'V2 a 0 2', '.op', '.end'].join('\n') })).toEqual([]);
    const events: SimulationEvent<SpiceResult>[] = [];
    for await (const e of engine.run({ analysis: 'op' })) events.push(e);
    expect(events.some((e) => e.type === 'done')).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: 'error', error: { code: 'RUN_FAILED' } });
  });

  it('se recupera tras un error y vuelve a simular correctamente', async () => {
    const r = await simulate(['divisor', 'V1 in 0 DC 10', 'R1 in mid 1k', 'R2 mid 0 1k', '.op', '.end'].join('\n'));
    expect(r.vectors['mid']?.real[0]).toBeCloseTo(5, 9);
  });
});

describe('validateNetlist', () => {
  it('rechaza .control, .include, .lib y .shell; exige .end', () => {
    const d = validateNetlist(['t', '.include /etc/passwd', '.lib x', '.control', 'shell ls', '.endc', 'R1 a 0 1'].join('\n'));
    expect(d.map((x) => x.code)).toEqual(['DIRECTIVE_NOT_ALLOWED', 'DIRECTIVE_NOT_ALLOWED', 'DIRECTIVE_NOT_ALLOWED', 'DIRECTIVE_NOT_ALLOWED', 'MISSING_END']);
  });

  it('acepta una netlist normal', () => {
    expect(validateNetlist(['t', 'R1 a 0 1k', '.model D D', '.op', '.end'].join('\n'))).toEqual([]);
  });
});
