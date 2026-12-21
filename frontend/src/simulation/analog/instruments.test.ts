/**
 * Generador de funciones, multímetro y fusible: se construyen como en el editor y se
 * resuelven con ngspice y MNA, que deben dar la misma forma de onda.
 */
import { CircuitBuilder, resolveType } from '@elab/academy';
import { bodeMetrics, lowerToAnalog, waveValue, measure, probeValues, sampleAt, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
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

function lower(circuit: Circuit, damaged?: ReadonlySet<string>) {
  const netlist = buildNetlist(circuit, { resolve: resolveType });
  const { circuit: analog, diagnostics } = lowerToAnalog(netlist, resolveType, damaged ? { damaged } : {});
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return { analog, netOf: (pin: string) => netlist.netOfPin.get(pin.replace('.', ':')) ?? '0' };
}

/** Generador FG con un RC de paso bajo (1 kΩ, 100 nF: fc ≈ 1,59 kHz) y un multímetro en la salida. */
function rcWith(props: Record<string, string | number>, meterMode = 'V alterna (RMS)'): Circuit {
  return new CircuitBuilder()
    .add('fg', 'instrument.function-generator', 0, 0, props)
    .add('g', 'power.ground', 0, 10)
    .add('r', 'passive.resistor', 6, 0, { resistance: 1000 })
    .add('c', 'passive.capacitor', 16, 0, { capacitance: 100e-9 }, { rotation: 90 })
    .add('g2', 'power.ground', 16, 10)
    .add('mm', 'instrument.multimeter', 24, 0, { mode: meterMode })
    .wire('fg.-', 'g.G')
    .wire('fg.+', 'r.1')
    .wire('r.2', 'c.1')
    .wire('c.2', 'g2.G')
    .wire('r.2', 'mm.+')
    .wire('mm.-', 'g2.G')
    .build();
}

async function both(analog: AnalogCircuit, analysis: Analysis): Promise<readonly [AnalogResult, AnalogResult]> {
  const n = await sim.run(analog, analysis, 'ngspice');
  const m = await sim.run(analog, analysis, 'mna');
  return [n.result, m.result];
}

function maxDiff(a: AnalogResult, b: AnalogResult, net: string, from: number): number {
  let worst = 0;
  const t = a.axis!;
  for (let i = 0; i < t.length; i++) {
    if (t[i]! < from) continue;
    worst = Math.max(worst, Math.abs(a.voltages[net]![i]! - sampleAt(b.axis!, b.voltages[net]!, t[i]!)));
  }
  return worst;
}

describe('generador de funciones', () => {
  const tran: Analysis = { kind: 'tran', step: 2e-6, stop: 4e-3 };
  for (const shape of ['cuadrada', 'triangular', 'diente de sierra', 'barrido'] as const) {
    it(`${shape}: ngspice y MNA coinciden`, async () => {
      const { analog, netOf } = lower(rcWith({ shape, frequency: 1000, amplitude: 2, offset: 1, duty: 30, sweepTo: 5000, sweepTime: 3e-3 }));
      const [n, m] = await both(analog, tran);
      // Cada motor reproduce la forma de onda exacta en sus propios instantes.
      const src = analog.elements.find((e) => e.kind === 'V')!;
      const wave = src.kind === 'V' && src.wave ? src.wave : undefined;
      expect(wave).toBeDefined();
      for (const r of [n, m]) {
        const v = r.voltages[netOf('fg.+')]!;
        r.axis!.forEach((t, i) => expect(Math.abs(v[i]! - waveValue(wave!, t))).toBeLessThan(1e-3));
      }
      expect(maxDiff(n, m, netOf('r.2'), 0)).toBeLessThan(0.03);
    });
  }

  it('la cuadrada tiene la media que marca su ciclo de trabajo', async () => {
    const { analog, netOf } = lower(rcWith({ shape: 'cuadrada', frequency: 1000, amplitude: 2, offset: 1, duty: 30 }, 'V continua'));
    const [n] = await both(analog, tran);
    // Media = offset + A·(2·duty − 1) = 1 + 2·(−0,4) = 0,2 V.
    expect(measure(n.axis!, n.voltages[netOf('fg.+')]!, 1e-3).mean).toBeCloseTo(0.2, 1);
  });

  it('el multímetro en alterna da el valor eficaz de la salida del RC', async () => {
    const { analog } = lower(rcWith({ shape: 'senoidal', frequency: 1000, amplitude: 2 }));
    const probe = analog.probes.find((p) => p.meter === 'ac')!;
    const [n] = await both(analog, tran);
    const fc = 1 / (2 * Math.PI * 1000 * 100e-9);
    const expected = 2 / Math.SQRT2 / Math.sqrt(1 + (1000 / fc) ** 2);
    expect(measure(n.axis!, probeValues(n, probe)!, 2e-3).acRms).toBeCloseTo(expected, 2);
  });

  it('Bode del RC: corte a −3 dB en 1,59 kHz', async () => {
    const { analog, netOf } = lower(rcWith({ shape: 'senoidal', frequency: 1000, amplitude: 1 }));
    const r = (await sim.run(analog, { kind: 'ac', sweep: 'dec', points: 50, fStart: 10, fStop: 1e6 }, 'ngspice')).result;
    const out = netOf('r.2');
    const re = r.voltages[out]!;
    const im = r.imag!.voltages[out]!;
    const b = { db: Float64Array.from(re, (x, i) => 20 * Math.log10(Math.hypot(x, im[i]!))), phase: Float64Array.from(re, (x, i) => (Math.atan2(im[i]!, x) * 180) / Math.PI) };
    const m = bodeMetrics(r.axis!, b.db, b.phase);
    expect(m.highCutoff / 1591.5).toBeCloseTo(1, 1);
    expect(m.phaseAtCutoff).toBeCloseTo(-45, 0);
  });
});

describe('fusible y piezas dañadas', () => {
  const shorted = new CircuitBuilder()
    .add('v', 'power.dc-voltage', 0, 0, { voltage: 9 })
    .add('g', 'power.ground', 0, 10)
    .add('f', 'passive.fuse', 4, 0, { rating: 0.5 })
    .add('r', 'passive.resistor', 12, 0, { resistance: 1 })
    .add('g2', 'power.ground', 20, 6)
    .wire('v.-', 'g.G')
    .wire('v.+', 'f.1')
    .wire('f.2', 'r.1')
    .wire('r.2', 'g2.G')
    .build();

  it('un fusible entero conduce; dañado, abre el circuito', async () => {
    const ok = lower(shorted);
    const [n] = await both(ok.analog, { kind: 'op' });
    expect(n.voltages[ok.netOf('r.1')]![0]).toBeGreaterThan(8);
    const fuseId = shorted.components.find((c) => c.typeId === 'passive.fuse')!.id;
    const blown = lower(shorted, new Set([fuseId]));
    const [n2, m2] = await both(blown.analog, { kind: 'op' });
    expect(Math.abs(n2.voltages[blown.netOf('r.1')]?.[0] ?? 0)).toBeLessThan(1e-6);
    expect(Math.abs(m2.voltages[blown.netOf('r.1')]?.[0] ?? 0)).toBeLessThan(1e-6);
  });
});
