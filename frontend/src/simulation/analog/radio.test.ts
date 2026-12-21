/**
 * Piezas de radio (antenas con emisoras de AM y de FM, condensador variable, auricular y diodo
 * de germanio): el receptor de la Academia se resuelve con los dos motores, que deben
 * coincidir entre sí, sintonizar la emisora elegida y rechazar la otra.
 */
import { resolveType, withProps } from '@elab/academy';
import { amValue, fmValue, lowerToAnalog, probeValues, toSpice, tuningReport, type AnalogResult, type Probe } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { radioAm } from '../../../../content/tutorials/avanzado/11-radio-am';
import { radioFm } from '../../../../content/tutorials/avanzado/12-radio-fm';
import { connectInMemory } from '../core/in-memory-worker';
import { MnaEngine } from '../engines/mna/mna-engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';
import { nodeSpice } from '../engines/ngspice/native-harness.test-util';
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

function lower(project: Project) {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(project.circuit, { resolve: resolveType }), resolveType);
  expect(diagnostics).toEqual([]);
  return circuit;
}

/** Amplitud de la componente de frecuencia f de una lectura (detección síncrona) desde t0. */
function toneAmplitude(r: AnalogResult, probe: Probe, f: number, t0: number): number {
  const t = r.axis ?? new Float64Array();
  const v = probeValues(r, probe) ?? new Float64Array();
  let s = 0;
  let c = 0;
  let span = 0;
  for (let i = 1; i < t.length; i++) {
    const ti = t[i] ?? 0;
    if (ti < t0) continue;
    const dt = ti - (t[i - 1] ?? 0);
    const x = v[i] ?? 0;
    s += x * Math.sin(2 * Math.PI * f * ti) * dt;
    c += x * Math.cos(2 * Math.PI * f * ti) * dt;
    span += dt;
  }
  return (2 * Math.hypot(s, c)) / span;
}

const ANALYSIS = { kind: 'tran', step: 25e-9, stop: 3e-3 } as const;

describe('radio de AM (ngspice y MNA)', () => {
  it('la antena suma las dos emisoras moduladas y ngspice recibe la misma expresión', () => {
    const circuit = lower(radioAm.project);
    const antenna = circuit.elements.find((e) => e.kind === 'V' && e.am !== undefined);
    expect(antenna?.kind === 'V' ? antenna.am : undefined).toEqual([
      { amplitude: 1, carrier: 1e6, audio: 1000, depth: 0.5 },
      { amplitude: 1, carrier: 1.5e6, audio: 3000, depth: 0.5 },
    ]);
    // A t = 1/(4·1 MHz) la portadora 1 está en su máximo: 1·(1 + 0,5·sen(π/2000)) más la 2.
    const t = 0.25e-6;
    const expected = (1 + 0.5 * Math.sin(2 * Math.PI * 1000 * t)) + (1 + 0.5 * Math.sin(2 * Math.PI * 3000 * t)) * Math.sin(2 * Math.PI * 1.5e6 * t);
    expect(amValue(antenna?.kind === 'V' ? (antenna.am ?? []) : [], t)).toBeCloseTo(expected, 12);
    expect(toSpice(circuit, ANALYSIS).text).toMatch(/^BV_ANT1_am v_ant1_am 0 V=0\+1\*\(1\+0\.5\*sin\(6\.283185307179586\*1000\*time\)\)/m);
  });

  it('el condensador variable va de la capacidad mínima a la máxima con el mando', () => {
    const cap = (position: number) => {
      const c = lower(withProps(radioAm.project, 'cv1', { position })).elements.find((e) => e.componentId === 'cv1');
      return c?.kind === 'C' ? c.value : Number.NaN;
    };
    expect(cap(0)).toBeCloseTo(10e-12, 18);
    expect(cap(100)).toBeCloseTo(365e-12, 18);
    expect(cap(50)).toBeCloseTo(187.5e-12, 18);
  });

  it.each([
    ['emisora 1 (mando al 68,5 %): tono de 1 kHz', 68.5, 1000, 3000],
    ['emisora 2 (mando al 28,9 %): tono de 3 kHz', 28.9, 3000, 1000],
  ])('%s en el auricular; los dos motores coinciden', { timeout: 60_000 }, async (_name, position, wanted, rejected) => {
    const circuit = lower(withProps(radioAm.project, 'cv1', { position }));
    const probe = circuit.probes.find((p) => p.componentId === 'aur1');
    expect(probe).toBeDefined();
    if (!probe) return;
    const n = (await sim.run(circuit, ANALYSIS, 'ngspice')).result;
    const m = (await sim.run(circuit, ANALYSIS, 'mna')).result;
    for (const r of [n, m]) {
      expect(toneAmplitude(r, probe, wanted, 1e-3)).toBeGreaterThan(0.4);
      expect(toneAmplitude(r, probe, rejected, 1e-3)).toBeLessThan(0.05);
    }
    expect(Math.abs(toneAmplitude(n, probe, wanted, 1e-3) - toneAmplitude(m, probe, wanted, 1e-3))).toBeLessThan(0.01);
  });

  it('entre las dos emisoras el auricular apenas suena', { timeout: 60_000 }, async () => {
    const circuit = lower(withProps(radioAm.project, 'cv1', { position: 45 }));
    const probe = circuit.probes.find((p) => p.componentId === 'aur1');
    if (!probe) throw new Error('sin lectura del auricular');
    const r = (await sim.run(circuit, ANALYSIS, 'ngspice')).result;
    expect(toneAmplitude(r, probe, 1000, 1e-3)).toBeLessThan(0.05);
    expect(toneAmplitude(r, probe, 3000, 1e-3)).toBeLessThan(0.05);
  });
});

const FM_ANALYSIS = { kind: 'tran', step: 3e-9, stop: 5e-4 } as const;

describe('radio de FM (ngspice y MNA)', () => {
  it('la antena da una portadora de amplitud constante cuya fase sigue al tono', () => {
    const circuit = lower(radioFm.project);
    const antenna = circuit.elements.find((e) => e.kind === 'V' && e.fm !== undefined);
    const fm = antenna?.kind === 'V' ? (antenna.fm ?? []) : [];
    expect(fm).toEqual([{ amplitude: 1, carrier: 10.7e6, audio: 5000, deviation: 75_000 }]);
    const t = 37e-6;
    expect(fmValue(fm, t)).toBeCloseTo(Math.sin(2 * Math.PI * 10.7e6 * t + 15 * Math.sin(2 * Math.PI * 5000 * t)), 12);
    expect(toSpice(circuit, FM_ANALYSIS).text).toContain('*sin(6.283185307179586*10700000*time+15*sin(6.283185307179586*5000*time))');
  });

  it('el detector de pendiente da el tono de 5 kHz y los dos motores coinciden', { timeout: 60_000 }, async () => {
    const circuit = lower(radioFm.project);
    const probe = circuit.probes.find((p) => p.componentId === 'aur1');
    if (!probe) throw new Error('sin lectura del auricular');
    const n = (await sim.run(circuit, FM_ANALYSIS, 'ngspice')).result;
    const m = (await sim.run(circuit, FM_ANALYSIS, 'mna')).result;
    const tone = (r: AnalogResult) => toneAmplitude(r, probe, 5000, 1e-4);
    expect(tone(n)).toBeGreaterThan(0.6);
    expect(Math.abs(tone(n) - tone(m))).toBeLessThan(0.02);
  });

  it('sintonizado en la cima de la curva, el tono casi desaparece', { timeout: 60_000 }, async () => {
    const circuit = lower(withProps(radioFm.project, 'cv1', { position: 70 }));
    const probe = circuit.probes.find((p) => p.componentId === 'aur1');
    if (!probe) throw new Error('sin lectura del auricular');
    const r = (await sim.run(circuit, FM_ANALYSIS, 'ngspice')).result;
    expect(toneAmplitude(r, probe, 5000, 1e-4)).toBeLessThan(0.2);
  });
});

/** Mando del condensador variable que pone la resonancia en `f`. */
const positionFor = (f: number, L: number, min: number, max: number) => ((1 / ((2 * Math.PI * f) ** 2 * L) - min) / (max - min)) * 100;

function heard(project: Project, r: AnalogResult) {
  const circuit = lower(project);
  const probe = circuit.probes.find((p) => p.componentId === 'aur1');
  const values = probe && probeValues(r, probe);
  const report = values && r.axis ? tuningReport(circuit, r.axis, values) : 'no-stations';
  if (typeof report === 'string') throw new Error(report);
  return report;
}

describe('cuatro emisoras y ruido a la vez', () => {
  const band = withProps(radioAm.project, 'ant1', { carrier1: 0.9e6, audio1: 1000, carrier2: 1.2e6, audio2: 2000, carrier3: 1.5e6, audio3: 3000, level3: 60, carrier4: 1.8e6, audio4: 4000, level4: 40, noise: 0.5 });
  const tuned = (f: number, noise = 0.5) => withProps(withProps(band, 'ant1', { noise }), 'cv1', { position: positionFor(f, 100e-6, 10e-12, 365e-12) });
  const analysis = { kind: 'tran', step: 25e-9, stop: 2e-3 } as const;

  it.each([0.9e6, 1.2e6, 1.5e6, 1.8e6])('sintonizada en %d Hz, esa es la que más se oye', { timeout: 60_000 }, async (f) => {
    const project = tuned(f);
    const report = heard(project, (await sim.run(lower(project), analysis, 'ngspice')).result);
    expect(report.stations[0]?.carrier).toBe(f);
    expect(report.separationDb).toBeGreaterThan(5);
  });

  it('los dos motores resuelven el mismo ruido', { timeout: 60_000 }, async () => {
    const project = tuned(1.2e6);
    const n = heard(project, (await sim.run(lower(project), analysis, 'ngspice')).result);
    const m = heard(project, (await sim.run(lower(project), analysis, 'mna')).result);
    expect(m.stations[0]?.level).toBeCloseTo(n.stations[0]?.level ?? 0, 2);
    expect(m.signalToNoiseDb).toBeCloseTo(n.signalToNoiseDb, 0);
  });

  it('con más ruido la emisora se oye peor', { timeout: 60_000 }, async () => {
    const snr = async (noise: number) => {
      const project = tuned(1.5e6, noise);
      return heard(project, (await sim.run(lower(project), analysis, 'ngspice')).result).signalToNoiseDb;
    };
    const [clean, noisy] = [await snr(0), await snr(2)];
    expect(clean - noisy).toBeGreaterThan(15);
  });
});

// Solo donde se haya preparado el ejecutable (engines-build/ngspice/native.sh).
describe.skipIf(nodeSpice === null)('FM a su frecuencia real con ngspice nativo', () => {
  const native = new AnalogSimulator({ native: nodeSpice });
  const L = 50e-9;
  const stations = { amplitude: 3, resistance: 10_000, carrier1: 98e6, audio1: 5000, carrier2: 92e6, audio2: 10_000, carrier3: 104e6, audio3: 15_000 };
  const receiver = withProps(withProps(radioFm.project, 'ant1', stations), 'l1', { inductance: L });

  it.each([
    [92e6, 92.2e6],
    [98e6, 98.3e6],
    [104e6, 104.4e6],
  ])('separa la emisora de %d Hz', { timeout: 60_000 }, async (carrier, resonance) => {
    const project = withProps(receiver, 'cv1', { minCapacitance: 40e-12, maxCapacitance: 65e-12, position: positionFor(resonance, L, 40e-12, 65e-12) });
    const run = await native.run(lower(project), { kind: 'tran', step: 0.25e-9, stop: 0.35e-3 }, 'ngspice');
    expect(run.native).toBe(true);
    const report = heard(project, run.result);
    expect(report.stations[0]?.carrier).toBe(carrier);
    expect(report.separationDb).toBeGreaterThan(20);
  });
});
