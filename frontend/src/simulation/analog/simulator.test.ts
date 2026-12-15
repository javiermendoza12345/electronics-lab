import { GROUND, type AnalogCircuit, type Element } from '@elab/analog';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { connectInMemory } from '../core/in-memory-worker';
import { MnaEngine } from '../engines/mna/mna-engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';
import { AnalogSimulator, SimulationFailure } from './simulator';

const dir = new URL('../../../public/engines/ngspice/', import.meta.url);
const wasmBinary = readFileSync(fileURLToPath(new URL('ngspice.wasm', dir)));
const factory: NgspiceFactory = async (opts) => {
  const mod = (await import(fileURLToPath(new URL('ngspice.mjs', dir)))) as { default: NgspiceFactory };
  return mod.default({ ...opts, wasmBinary });
};

const el = (e: Record<string, unknown>): Element => ({ componentId: 'x', ...e }) as unknown as Element;
const divider: AnalogCircuit = {
  nodes: ['VOUT', 'in'],
  elements: [
    el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 10 }),
    el({ kind: 'R', name: 'R_R1', a: 'in', b: 'VOUT', value: 1000 }),
    el({ kind: 'R', name: 'R_R2', a: 'VOUT', b: GROUND, value: 1000 }),
  ],
  probes: [],
};

function simulator() {
  return new AnalogSimulator({
    factories: {
      ngspice: () => connectInMemory(new NgspiceEngine(factory) as never).worker,
      mna: () => connectInMemory(new MnaEngine() as never).worker,
    },
  });
}

describe('AnalogSimulator (a través del protocolo de Workers)', () => {
  it('ngspice y MNA devuelven el mismo resultado con ids de red del esquema', async () => {
    const sim = simulator();
    const n = await sim.run(divider, { kind: 'op' }, 'ngspice');
    const m = await sim.run(divider, { kind: 'op' }, 'mna');
    expect(n.spice).toContain('R_R1 n_in n_vout 1000');
    for (const r of [n, m]) {
      expect(r.result.voltages['VOUT']![0]).toBeCloseTo(5, 6);
      expect(r.result.currents['V_V1']![0]).toBeCloseTo(-0.005, 9);
    }
    await sim.dispose();
  });

  it('traduce los errores del motor: AC en MNA y circuito sin solución', async () => {
    const sim = simulator();
    await expect(sim.run(divider, { kind: 'ac', sweep: 'dec', points: 10, fStart: 1, fStop: 1e3 }, 'mna')).rejects.toThrow(/AC/);
    const bad: AnalogCircuit = {
      nodes: ['a'],
      elements: [el({ kind: 'V', name: 'V_V1', p: 'a', n: GROUND, dc: 1 }), el({ kind: 'V', name: 'V_V2', p: 'a', n: GROUND, dc: 2 })],
      probes: [],
    };
    const failure = await sim.run(bad, { kind: 'op' }, 'mna').catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(SimulationFailure);
    expect((failure as SimulationFailure).message).toMatch(/solución única/);
    const spiceFailure = await sim.run(bad, { kind: 'op' }, 'ngspice').catch((e: unknown) => e);
    expect(spiceFailure).toBeInstanceOf(SimulationFailure);
    // Tras un fallo, el motor sigue sirviendo.
    expect((await sim.run(divider, { kind: 'op' }, 'ngspice')).result.voltages['VOUT']![0]).toBeCloseTo(5, 6);
    await sim.dispose();
  });
});
