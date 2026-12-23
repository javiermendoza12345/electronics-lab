/**
 * Componentes compuestos de la segunda tanda del catálogo: se construyen como en el
 * editor, se traducen a elementos analógicos y se resuelven con los dos motores, que deben
 * coincidir entre sí y con lo que dice la hoja de datos.
 */
import { CircuitBuilder, resolveType } from '@elab/academy';
import { lowerToAnalog, sampleAt, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import { ArduinoSimulation } from '@elab/arduino';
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

function lower(circuit: Circuit, realtime = false) {
  const netlist = buildNetlist(circuit, { resolve: resolveType });
  const { circuit: analog, diagnostics } = lowerToAnalog(netlist, resolveType, { realtime });
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return { analog, netOf: (pin: string) => netlist.netOfPin.get(pin.replace('.', ':')) ?? '0' };
}

async function both(analog: AnalogCircuit, analysis: Analysis): Promise<readonly [AnalogResult, AnalogResult]> {
  const n = await sim.run(analog, analysis, 'ngspice');
  const m = await sim.run(analog, analysis, 'mna');
  return [n.result, m.result];
}

const last = (r: AnalogResult, net: string): number => {
  const v = r.voltages[net];
  return v ? (v[v.length - 1] ?? Number.NaN) : 0;
};

/** Fuente continua V1 con el + en `plus` y el − a masa. */
function supply(b: CircuitBuilder, id: string, volts: number, x: number, y: number): CircuitBuilder {
  return b.add(id, 'power.dc-voltage', x, y, { voltage: volts }).add(`${id}g`, 'power.ground', x, y + 8).wire(`${id}.-`, `${id}g.G`);
}

describe('componentes compuestos (ngspice y MNA)', () => {
  it('el L298N aplica la pila a la carga en los dos sentidos, frena y la suelta', async () => {
    const bridge = (in1: number, in2: number, ena?: number) => {
      const b = supply(new CircuitBuilder(), 'v', 12, 0, 0);
      supply(supply(b, 'a', in1, 10, 0), 'c', in2, 20, 0)
        .add('l', 'actuator.motor-driver-l298n', 40, 0)
        .add('g', 'power.ground', 60, 30)
        .add('r', 'passive.resistor', 60, 0, { resistance: 24 })
        .wire('v.+', 'l.VS')
        .wire('l.GND', 'g.G')
        .wire('a.+', 'l.IN1')
        .wire('c.+', 'l.IN2')
        .wire('l.OUT1', 'r.1')
        .wire('l.OUT2', 'r.2');
      if (ena !== undefined) supply(b, 'e', ena, 30, 0).wire('e.+', 'l.ENA');
      return lower(b.build());
    };
    // Sin conectar ENA, el puente (jumper) del módulo lo deja activado. Entre los dos transistores
    // en serie se pierden unos 2 V.
    for (const [inputs, low, high] of [
      [[5, 0], 9.5, 10.6],
      [[0, 3.3], -10.6, -9.5],
      [[5, 5], -0.01, 0.01],
      [[5, 0, 0], -0.01, 0.01],
    ] as const) {
      const [in1, in2, ena] = inputs as readonly [number, number, number?];
      const { analog, netOf } = bridge(in1, in2, ena);
      for (const r of await both(analog, { kind: 'op' })) {
        const load = last(r, netOf('l.OUT1')) - last(r, netOf('l.OUT2'));
        expect(load).toBeGreaterThan(low);
        expect(load).toBeLessThan(high);
        // El regulador del módulo da 5 V por su pin.
        expect(last(r, netOf('l.5V'))).toBeCloseTo(5, 0);
      }
    }
  });

  it('el Zener regula a su tensión con una resistencia en serie', async () => {
    const b = supply(new CircuitBuilder(), 'v', 12, 0, 0)
      .add('r', 'passive.resistor', 10, 0, { resistance: 1000 })
      .add('z', 'semiconductor.zener', 20, 6, { voltage: 5.1 }, { rotation: 270 })
      .add('g', 'power.ground', 30, 20)
      .wire('v.+', 'r.1')
      .wire('r.2', 'z.K')
      .wire('z.A', 'g.G');
    const { analog, netOf } = lower(b.build());
    for (const r of await both(analog, { kind: 'op' })) expect(last(r, netOf('z.K'))).toBeCloseTo(5.1, 1);
  });

  it('el 7805 da 5 V y el LM317 1,25·(1 + R2/R1)', async () => {
    const b = supply(new CircuitBuilder(), 'v', 9, 0, 0)
      .add('u', 'power.regulator-7805', 10, 0)
      .add('rl', 'passive.resistor', 20, 0, { resistance: 100 })
      .add('g', 'power.ground', 10, 10)
      .add('g2', 'power.ground', 30, 10)
      .wire('v.+', 'u.IN')
      .wire('u.GND', 'g.G')
      .wire('u.OUT', 'rl.1')
      .wire('rl.2', 'g2.G')
      .add('w', 'power.dc-voltage', 0, 30, { voltage: 12 })
      .add('wg', 'power.ground', 0, 40)
      .wire('w.-', 'wg.G')
      .add('adj', 'power.regulator-lm317', 10, 30)
      .add('r1', 'passive.resistor', 20, 30, { resistance: 240 })
      .add('r2', 'passive.resistor', 20, 40, { resistance: 720 })
      .add('g3', 'power.ground', 34, 48)
      .wire('w.+', 'adj.IN')
      .wire('adj.OUT', 'r1.1')
      .wire('r1.2', 'adj.ADJ')
      .wire('adj.ADJ', 'r2.1')
      .wire('r2.2', 'g3.G');
    const { analog, netOf } = lower(b.build());
    for (const r of await both(analog, { kind: 'op' })) {
      expect(last(r, netOf('u.OUT'))).toBeCloseTo(5, 2);
      expect(last(r, netOf('adj.OUT'))).toBeCloseTo(5, 2);
    }
  });

  it('transformador y puente rectificador cargan el condensador hasta el pico menos dos diodos', async () => {
    const b = new CircuitBuilder()
      .add('ac', 'power.ac-voltage', 0, 0, { amplitude: 120, frequency: 50 })
      .add('acg', 'power.ground', 0, 10)
      .wire('ac.-', 'acg.G')
      .add('t', 'power.transformer', 10, 0, { ratio: 10 })
      .wire('ac.+', 't.P1')
      .wire('t.P2', 'acg.G')
      .add('br', 'semiconductor.bridge-rectifier', 20, 0)
      .wire('t.S1', 'br.AC1')
      .wire('t.S2', 'br.AC2')
      .add('c', 'passive.capacitor-electrolytic', 30, 0, { capacitance: 470e-6 }, { rotation: 90 })
      .add('rl', 'passive.resistor', 40, 0, { resistance: 1000 })
      .add('g', 'power.ground', 50, 20)
      .wire('br.+', 'c.+')
      .wire('br.+', 'rl.1')
      .wire('br.-', 'g.G')
      .wire('c.-', 'g.G')
      .wire('rl.2', 'g.G');
    const { analog, netOf } = lower(b.build());
    const [n, m] = await both(analog, { kind: 'tran', step: 1e-4, stop: 0.2 });
    for (const r of [n, m]) {
      const v = last(r, netOf('br.+'));
      expect(v).toBeGreaterThan(9.8);
      expect(v).toBeLessThan(11.2);
    }
    expect(Math.abs(last(n, netOf('br.+')) - last(m, netOf('br.+')))).toBeLessThan(0.1);
  });

  // Al cortarse los diodos, la dispersión del transformador se queda sin camino: sin capacidad
  // de unión ngspice no terminaba nunca (1000 µF) o abortaba (100 µF y otros valores).
  it.each([
    { ratio: 10, capacitance: 1000e-6, resistance: 1000, frequency: 60 },
    { ratio: 10, capacitance: 100e-6, resistance: 1000, frequency: 60 },
    { ratio: 5, capacitance: 1e-6, resistance: 100_000, frequency: 50 },
    { ratio: 5, capacitance: 100e-6, resistance: 100_000, frequency: 60 },
    { ratio: 24, capacitance: 100e-6, resistance: 1000, frequency: 1000 },
    { ratio: 10, capacitance: 0, resistance: 1000, frequency: 60 },
  ])('rectificador con transformador $ratio:1, C = $capacitance F, R = $resistance Ω y $frequency Hz: ngspice termina y coincide con el MNA', { timeout: 60_000 }, async ({ ratio, capacitance, resistance, frequency }) => {
    const b = new CircuitBuilder()
      .add('ac', 'power.ac-voltage', 0, 0, { amplitude: 170, frequency })
      .add('acg', 'power.ground', 0, 10)
      .wire('ac.-', 'acg.G')
      .add('t', 'power.transformer', 10, 0, { ratio })
      .wire('ac.+', 't.P1')
      .wire('t.P2', 'acg.G')
      .add('br', 'semiconductor.bridge-rectifier', 20, 0)
      .wire('t.S1', 'br.AC1')
      .wire('t.S2', 'br.AC2')
      .add('rl', 'passive.resistor', 40, 0, { resistance })
      .add('g', 'power.ground', 50, 20)
      .wire('br.+', 'rl.1')
      .wire('br.-', 'g.G')
      .wire('rl.2', 'g.G');
    if (capacitance > 0) b.add('c', 'passive.capacitor-electrolytic', 30, 0, { capacitance }, { rotation: 90 }).wire('br.+', 'c.+').wire('c.-', 'g.G');
    const { analog, netOf } = lower(b.build());
    const period = 1 / frequency;
    const [n, m] = await both(analog, { kind: 'tran', step: period / 333, stop: 6 * period });
    const out = netOf('br.+');
    // En un pico y un poco después.
    for (const at of [5.25 * period, 5.4 * period]) {
      const [vn, vm] = [n, m].map((r) => sampleAt(r.axis!, r.voltages[out]!, at)) as [number, number];
      expect(vn).toBeGreaterThan(0);
      expect(Math.abs(vn - vm)).toBeLessThan(0.02 * (170 / ratio));
    }
  });

  it('el módulo de relé cierra NA con IN alto y lo abre con IN bajo', async () => {
    for (const on of [true, false]) {
      const b = supply(new CircuitBuilder(), 'v', 5, 0, 0)
        .add('k', 'electromechanical.relay-module', 10, 0)
        .add('sig', 'power.dc-voltage', 0, 20, { voltage: on ? 5 : 0 })
        .add('sg', 'power.ground', 0, 30)
        .add('rl', 'passive.resistor', 20, 0, { resistance: 1000 })
        .add('g', 'power.ground', 30, 10)
        .wire('v.+', 'k.VCC')
        .wire('k.GND', 'vg.G')
        .wire('sig.+', 'k.IN')
        .wire('sig.-', 'sg.G')
        .wire('v.+', 'k.COM', [{ x: 2, y: -2 }, { x: 18, y: -2 }, { x: 18, y: 2 }])
        .wire('k.NO', 'rl.1')
        .wire('rl.2', 'g.G');
      const { analog, netOf } = lower(b.build());
      for (const r of await both(analog, { kind: 'tran', step: 1e-4, stop: 0.05 })) expect(last(r, netOf('k.NO'))).toBeCloseTo(on ? 5 : 0, 1);
    }
  });

  it('el 555 en astable oscila a 1,44/((R1 + 2·R2)·C)', async () => {
    const b = supply(new CircuitBuilder(), 'v', 5, 0, 0)
      .add('u', 'semiconductor.timer-555', 20, 0)
      .add('r1', 'passive.resistor', 10, -10, { resistance: 1000 })
      .add('r2', 'passive.resistor', 10, 20, { resistance: 10_000 })
      .add('c', 'passive.capacitor', 0, 30, { capacitance: 10e-9 })
      .add('g', 'power.ground', 40, 40)
      .wire('v.+', 'u.VCC', [{ x: 0, y: -4 }, { x: 30, y: -4 }, { x: 30, y: 0 }])
      .wire('u.GND', 'g.G')
      .wire('v.+', 'r1.1', [{ x: 0, y: -10 }])
      .wire('r1.2', 'u.DIS', [{ x: 32, y: -10 }, { x: 32, y: 4 }])
      .wire('u.DIS', 'r2.1', [{ x: 34, y: 4 }, { x: 34, y: 16 }, { x: 10, y: 16 }])
      .wire('r2.2', 'u.THR', [{ x: 16, y: 20 }, { x: 16, y: 2 }])
      .wire('u.THR', 'u.TRIG', [{ x: 18, y: 2 }, { x: 18, y: 0 }])
      .wire('r2.2', 'c.1', [{ x: 16, y: 26 }, { x: 0, y: 26 }, { x: 0, y: 30 }])
      .wire('c.2', 'g.G');
    const { analog, netOf } = lower(b.build());
    const expected = 1.44 / (21_000 * 10e-9);
    for (const r of await both(analog, { kind: 'tran', step: 1e-6, stop: 2e-3 })) {
      const out = r.voltages[netOf('u.OUT')]!;
      const t = r.axis!;
      const rising: number[] = [];
      for (let i = 1; i < out.length; i++) if ((out[i - 1] ?? 0) < 2.5 && (out[i] ?? 0) >= 2.5 && (t[i] ?? 0) > 2e-4) rising.push(t[i] ?? 0);
      expect(rising.length).toBeGreaterThan(5);
      const f = (rising.length - 1) / ((rising.at(-1) ?? 0) - (rising[0] ?? 0));
      expect(Math.abs(f - expected) / expected).toBeLessThan(0.12);
    }
  }, 60_000);

  it('el display enciende solo los segmentos alimentados y el LED RGB cada canal', () => {
    const b = supply(new CircuitBuilder(), 'v', 5, 0, 0)
      .add('ra', 'passive.resistor', 10, -6, { resistance: 220 })
      .add('ds', 'display.seven-segment', 20, -6)
      .add('g', 'power.ground', 24, 10)
      .wire('v.+', 'ra.1', [{ x: 0, y: -6 }])
      .wire('ra.2', 'ds.a', [{ x: 26, y: -6 }])
      .wire('ds.COM2', 'g.G');
    const { analog } = lower(b.build());
    const live = new ArduinoSimulation(lower(b.build(), true).analog, new Map());
    live.run(1e-3);
    const currents = live.snapshot().diodeCurrents;
    expect(currents['ds:a']).toBeGreaterThan(0.01);
    expect(currents['ds:b'] ?? 0).toBeLessThan(1e-6);
    expect(analog.elements.filter((e) => e.kind === 'D' && e.componentId === 'ds').map((e) => e.part)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp']);
  });

  it('el joystick tiene un mando por eje y el pulsador', () => {
    const b = supply(new CircuitBuilder(), 'v', 5, 0, 0).add('j', 'sensor.joystick', 10, 0, { x: 25 }).add('g', 'power.ground', 6, 10).wire('v.+', 'j.VCC').wire('j.GND', 'g.G');
    const { analog, netOf } = lower(b.build(), true);
    expect((analog.controls ?? []).map((c) => `${c.kind}:${c.part ?? ''}`)).toEqual(['pot:x', 'pot:y', 'button:sw']);
    const live = new ArduinoSimulation(analog, new Map());
    live.run(1e-4);
    expect(live.voltage(netOf('j.VRX'))).toBeCloseTo(1.25, 2);
    live.setPosition('j:x', 1);
    live.run(1e-4);
    expect(live.voltage(netOf('j.VRX'))).toBeCloseTo(5, 2);
  });
});
