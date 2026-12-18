/**
 * Piezas de radio (antenas con emisoras de AM y de FM, condensador variable, auricular y diodo
 * de germanio): el receptor de la Academia se resuelve con los dos motores, que deben
 * coincidir entre sí, sintonizar la emisora elegida y rechazar la otra.
 */
import { resolveType, withProps } from '@elab/academy';
import { amValue, fmValue, lowerToAnalog, probeValues, toSpice, type AnalogResult, type Probe } from '@elab/analog';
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
