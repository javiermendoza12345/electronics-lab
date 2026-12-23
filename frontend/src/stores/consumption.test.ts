import { CircuitBuilder, resolveType } from '@elab/academy';
import { BATTERY_TYPES, averageVoltage, batteryPack, exhaustedAt, lowerToAnalog, mnaOperatingPoint, mnaTransient, openVoltage, runtimeHours } from '@elab/analog';
import { ArduinoSimulation, parseIntelHex } from '@elab/arduino';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adviseCircuit } from './advice';
import { DEFAULT_CHOICE, batteryOutlook, circuitConsumption, estimateRuntime, formatDuration, liveConsumption, loadChoice, saveChoice, type Consumption } from './consumption';

const lower = (circuit: Circuit, realtime = false) => {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(circuit, { resolve: resolveType }), resolveType, { realtime });
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  return analog;
};
const measure = (circuit: Circuit): Consumption => {
  const analog = lower(circuit);
  return circuitConsumption(circuit.components, analog, mnaOperatingPoint(analog));
};

/** Una fuente entre + y − con una resistencia. */
const loaded = (type: string, props: Record<string, number | string>, ohms: number) =>
  new CircuitBuilder().add('v1', type, 0, 0, props).add('r1', 'passive.resistor', 6, 0, { resistance: ohms }, { rotation: 90 }).add('gnd', 'power.ground', 0, 8).chain('v1.+', 'r1.1').chain('v1.-', 'r1.2').wire('v1.-', 'gnd.G').build();

describe('consumo del circuito', () => {
  it('mide lo que entrega la fuente y en qué pieza se va', () => {
    const c = measure(loaded('power.dc-voltage', { voltage: 5 }, 100));
    expect(c.watts).toBeCloseTo(0.25, 6);
    expect(c.supplies).toHaveLength(1);
    expect(c.supplies[0]).toMatchObject({ ref: 'V1', kind: 'dc', output: '' });
    expect(c.supplies[0]?.amps).toBeCloseTo(0.05, 6);
    expect(c.loads.map((l) => l.ref)).toEqual(['R1']);
    expect(c.loads[0]?.watts).toBeCloseTo(0.25, 6);
  });

  it('en alterna promedia la potencia de ciclos completos', () => {
    const circuit = loaded('power.ac-voltage', { amplitude: 10, frequency: 50 }, 100);
    const analog = lower(circuit);
    const c = circuitConsumption(circuit.components, analog, mnaTransient(analog, 1e-4, 0.08));
    // Vp² / 2R
    expect(c.watts).toBeCloseTo(0.5, 2);
    expect(c.supplies[0]?.amps).toBeCloseTo(0.1 / Math.SQRT2, 3);
  });

  it('la batería del circuito dice lo que le queda y, con un panel, lo que tarda en cargarse', () => {
    const flashlight = measure(loaded('power.battery', { type: 'Pila de 9 V', charge: 50 }, 1000));
    const outlook = batteryOutlook(flashlight.supplies[0]!);
    // 7,6 V / 1 kΩ = 7,6 mA de 550 mAh: medio llena, algo menos de 36 h.
    expect(outlook?.state).toBe('draining');
    expect(outlook && 'hours' in outlook ? outlook.hours : 0).toBeGreaterThan(25);
    expect(outlook && 'hours' in outlook ? outlook.hours : 0).toBeLessThan(36);

    const charger = measure(
      new CircuitBuilder()
        .add('ps', 'power.solar-panel', 0, 0)
        .add('bt', 'power.battery', 6, 0, { type: 'Li-ion 18650 (3,7 V)', charge: 50 })
        .add('gnd', 'power.ground', 0, 8)
        .chain('ps.+', 'bt.+')
        .chain('ps.-', 'bt.-')
        .wire('ps.-', 'gnd.G')
        .build(),
    );
    const charging = batteryOutlook(charger.supplies.find((s) => s.kind === 'battery')!);
    // Faltan 1,3 Ah a unos 0,2 A.
    expect(charging?.state).toBe('charging');
    expect(charging && 'hours' in charging ? charging.hours : 0).toBeCloseTo(6.5, 0);
  });

  it('en tiempo real cuenta los pines de la placa y lo que gasta ella', () => {
    const hex = readFileSync(new URL('../../../packages/arduino/examples/parpadeo/parpadeo.hex', import.meta.url), 'utf8');
    const circuit = new CircuitBuilder()
      .add('u', 'board.arduino-uno', 0, 0)
      .add('r', 'passive.resistor', 40, 0, { resistance: 475 })
      .add('gnd', 'power.ground', 50, 8)
      .wire('u.D13', 'r.1')
      .wire('r.2', 'gnd.G')
      .build();
    const analog = lower(circuit, true);
    const sim = new ArduinoSimulation(analog, new Map([['u', parseIntelHex(hex, 32 * 1024)]]));
    const averages: number[] = [];
    for (let i = 0; i < 4; i++) {
      sim.run(0.5);
      averages.push(sim.snapshot().supplies.find((s) => s.pin === 'pins')?.amps ?? -1);
    }
    expect(Math.max(...averages)).toBeGreaterThan(0.004);
    const snapshot = sim.snapshot();
    const c = liveConsumption(circuit.components, { circuit: analog, supplies: snapshot.supplies, time: snapshot.time });
    const pins = c.supplies.find((s) => s.output === 'Pines');
    const own = c.supplies.find((s) => s.typical);
    // Parpadeo: 10 mA la mitad del tiempo.
    expect(pins?.watts).toBeCloseTo(5 * 0.01 * 0.5, 2);
    expect(own?.watts).toBeCloseTo(0.225, 6);
    expect(c.watts).toBeCloseTo((pins?.watts ?? 0) + 0.225, 6);
  });
});

describe('autonomía', () => {
  const aa = BATTERY_TYPES['AA alcalina (1,5 V)']!;

  it('es la carga útil entre la corriente, y con más corriente se aprovecha menos', () => {
    const pack = batteryPack(aa, 4);
    expect(openVoltage(pack.curve, 1)).toBeCloseTo(6.32, 6);
    expect(openVoltage(pack.curve, exhaustedAt(pack, 0.1))).toBeCloseTo(pack.cutoff + 0.1 * pack.resistance, 6);
    const slow = runtimeHours(pack, 0.01) * 0.01;
    const fast = runtimeHours(pack, 1) * 1;
    expect(slow).toBeGreaterThan(fast);
    expect(slow).toBeLessThan(aa.capacity);
    expect(runtimeHours(pack, 0)).toBe(Number.POSITIVE_INFINITY);
    expect(runtimeHours(pack, 0.1, 0)).toBe(0);
  });

  it('propone las pilas en serie que hacen falta y avisa del convertidor y de la sobrecarga', () => {
    const c = measure(loaded('power.dc-voltage', { voltage: 5 }, 100));
    const direct = estimateRuntime(c, DEFAULT_CHOICE);
    expect(direct).toMatchObject({ cells: 4, converter: false, overloaded: false });
    expect(direct?.amps).toBeCloseTo(0.05, 6);
    const single = estimateRuntime(c, { ...DEFAULT_CHOICE, cells: 1 });
    expect(single?.converter).toBe(true);
    // Con convertidor se conserva la potencia, no la corriente.
    expect((single?.amps ?? 0) * averageVoltage(batteryPack(aa, 1))).toBeCloseTo(0.25 / 0.85, 6);
    expect(estimateRuntime(c, { ...DEFAULT_CHOICE, type: 'Botón CR2032 (3 V)' })?.overloaded).toBe(true);
    expect(estimateRuntime({ supplies: [], loads: [], watts: 0 }, DEFAULT_CHOICE)).toBeNull();
  });

  it('recuerda la elección y descarta lo que no vale', () => {
    let saved = '';
    const storage = { getItem: () => saved, setItem: (_: string, v: string) => void (saved = v) };
    const choice = { type: 'Pila de 9 V', cells: 2, capacity: 800, hoursPerDay: 3 };
    saveChoice(choice, storage);
    expect(loadChoice(storage)).toEqual(choice);
    saved = '{"type":"toString","cells":-4,"hoursPerDay":99}';
    expect(loadChoice(storage)).toEqual(DEFAULT_CHOICE);
    saved = 'null';
    expect(loadChoice(storage)).toEqual(DEFAULT_CHOICE);
  });

  it('escribe las duraciones con la unidad que toca', () => {
    expect([0, 0.001, 0.75, 3 + 1 / 3, 5, 30, 100, 20_000, 1e6].map(formatDuration)).toEqual(['nada', 'menos de 1 min', '45 min', '3 h 20 min', '5 h', '30 h', '4 días', '2 años', 'más de 5 años']);
  });
});

describe('avisos de energía y potencia', () => {
  const advise = (circuit: Circuit): string[] => {
    const analog = lower(circuit);
    return adviseCircuit(circuit.components, analog, mnaOperatingPoint(analog)).map((a) => a.id);
  };

  it('batería forzada, agotada o pila no recargable que se carga', () => {
    expect(advise(loaded('power.battery', { type: 'Pila de 9 V' }, 10_000))).toEqual([]);
    expect(advise(loaded('power.battery', { type: 'Pila de 9 V' }, 10))).toContain('battery-current:v1');
    expect(advise(loaded('power.battery', { type: 'Pila de 9 V', charge: 0 }, 10_000))).toContain('battery-empty:v1');
    const charging = new CircuitBuilder()
      .add('ps', 'power.solar-panel', 0, 0, { voc: 12 })
      .add('bt', 'power.battery', 6, 0, { type: 'Pila de 9 V', charge: 50 })
      .add('gnd', 'power.ground', 0, 8)
      .chain('ps.+', 'bt.+')
      .chain('ps.-', 'bt.-')
      .wire('ps.-', 'gnd.G')
      .build();
    expect(advise(charging)).toContain('battery-charge:bt');
  });

  it('un tiristor con más tensión de la que bloquea', () => {
    const at = (voltage: number) =>
      advise(
        new CircuitBuilder()
          .add('v', 'power.dc-voltage', 0, 0, { voltage })
          .add('r', 'passive.resistor', 4, 0, { resistance: 1e6 })
          .add('q', 'semiconductor.thyristor', 14, 0, { model: '2N5064' })
          .add('rg', 'passive.resistor', 19, 6, { resistance: 1000 })
          .add('gnd', 'power.ground', 0, 8)
          .wire('v.+', 'r.1')
          .wire('r.2', 'q.A')
          .wire('q.G', 'rg.1')
          .wire('rg.2', 'q.K')
          .wire('q.K', 'v.-')
          .wire('v.-', 'gnd.G')
          .build(),
      );
    expect(at(100)).toEqual([]);
    expect(at(300)).toContain('blocking:q');
  });
});
