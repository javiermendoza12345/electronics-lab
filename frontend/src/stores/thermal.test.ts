import { CircuitBuilder } from '@elab/academy';
import { lowerToAnalog, mnaOperatingPoint, settleHeat } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { resolveType } from '../app/catalog';
import { adviseCircuit } from './advice';
import { detectDamage } from './damage';
import { DEFAULT_AMBIENT, heatEnabled, heatParts, setHeatEnabled, thermalReport } from './thermal';

function solve(circuit: Circuit, ambient?: number) {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(circuit, { resolve: resolveType }), resolveType);
  expect(diagnostics).toEqual([]);
  const result = mnaOperatingPoint(analog);
  const advice = adviseCircuit(circuit.components, analog, result, ambient);
  return { rows: thermalReport(circuit.components, analog, result, ambient), advice, damage: detectDamage(circuit.components, analog, result, advice) };
}

/** 7805 a 12 V con una carga de `ohms`. */
const regulator = (ohms: number, heatsink = 0) =>
  new CircuitBuilder()
    .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
    .add('u1', 'power.regulator-7805', 8, 0, { heatsink })
    .add('r1', 'passive.resistor', 20, 0, { resistance: ohms }, { rotation: 90 })
    .add('gnd1', 'power.ground', 0, 12)
    .wire('v1.+', 'u1.IN')
    .wire('u1.OUT', 'r1.1')
    .chain('v1.-', 'u1.GND', 'r1.2', 'gnd1.G')
    .build();

describe('análisis térmico', () => {
  it('un 7805 disipa (12 − 5) V por la corriente de carga, más su consumo', () => {
    const [row] = solve(regulator(50)).rows;
    expect(row).toMatchObject({ ref: 'U1', state: 'ok', heatsinkNeeded: null });
    expect(row?.watts).toBeGreaterThan(0.7);
    expect(row?.watts).toBeLessThan(0.8);
    expect(row?.junction).toBeCloseTo(25 + 65 * (row?.watts ?? 0), 6);
  });

  it('con 0,5 A necesita disipador: se apagaría, pero no se quema', () => {
    const { rows, advice, damage } = solve(regulator(10));
    expect(rows[0]).toMatchObject({ state: 'over' });
    const a = advice.find((x) => x.componentId === 'u1');
    expect(a?.id).toBe('thermal-shutdown:u1');
    expect(a?.detail).toMatch(/Necesita un disipador de \d+ °C\/W o menos/);
    expect(damage.map((d) => d.componentId)).not.toContain('u1');
  });

  it('con el disipador recomendado trabaja con margen', () => {
    const needed = solve(regulator(10)).rows[0]?.heatsinkNeeded ?? 0;
    const { rows, advice } = solve(regulator(10, needed));
    expect(rows[0]?.state).toBe('ok');
    expect(advice.map((a) => a.componentId)).not.toContain('u1');
  });

  it('el aire caliente cuenta', () => {
    expect(solve(regulator(50), 70).rows[0]?.junction).toBeCloseTo((solve(regulator(50)).rows[0]?.junction ?? 0) + 45, 6);
  });

  it('un transistor pequeño con demasiada potencia se quema', () => {
    const circuit = new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('r1', 'passive.resistor', 6, 0, { resistance: 10_000 })
      .add('q1', 'semiconductor.npn', 16, 0, { model: '2N2222' })
      .add('gnd1', 'power.ground', 0, 12)
      .chain('v1.+', 'r1.1', 'q1.C')
      .wire('r1.2', 'q1.B')
      .chain('v1.-', 'q1.E', 'gnd1.G')
      .build();
    const { damage, rows } = solve(circuit);
    expect(rows[0]?.junction).toBeGreaterThan(150);
    expect(damage).toMatchObject([{ componentId: 'q1', kind: 'burnt', title: 'Q1 se quemó' }]);
  });
});

/** Como `solve`, pero con cada pieza a la temperatura que alcanza. */
async function solveHot(circuit: Circuit, ambient = DEFAULT_AMBIENT) {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(circuit, { resolve: resolveType }), resolveType);
  expect(diagnostics).toEqual([]);
  const out = await settleHeat(analog, (c) => Promise.resolve({ result: mnaOperatingPoint(c) }), { ambient, parts: heatParts(circuit.components) });
  const advice = adviseCircuit(circuit.components, out.circuit, out.run.result, ambient, out.heat);
  return { ...out, result: out.run.result, rows: thermalReport(circuit.components, out.circuit, out.run.result, ambient, out.heat), advice };
}

describe('efecto del calor', () => {
  const output = (r: { circuit: { elements: readonly { kind: string; componentId: string }[] }; result: ReturnType<typeof mnaOperatingPoint> }) => {
    const load = r.circuit.elements.find((e) => e.componentId === 'r1') as unknown as { a: string; b: string };
    return (r.result.voltages[load.a]?.[0] ?? 0) - (r.result.voltages[load.b]?.[0] ?? 0);
  };

  it('un 7805 demasiado caliente baja su salida hasta quedarse en 150 °C', async () => {
    const hot = await solveHot(regulator(10));
    expect(hot.heat.settled).toBe(true);
    expect(hot.rows[0]?.junction).toBeGreaterThan(145);
    expect(hot.rows[0]?.junction).toBeLessThan(152);
    expect(output(hot)).toBeLessThan(3);
    expect(output(hot)).toBeCloseTo(5 * (hot.rows[0]?.level ?? 0), 1);
    expect(hot.advice.find((a) => a.componentId === 'u1')).toMatchObject({ id: 'thermal-shutdown:u1', title: 'U1 se protege del calor' });
  });

  it('recomienda el mismo disipador que sin protegerse, y con él vuelve a dar 5 V', async () => {
    const needed = (await solveHot(regulator(10))).rows[0]?.heatsinkNeeded ?? 0;
    expect(needed).toBeCloseTo(solve(regulator(10)).rows[0]?.heatsinkNeeded ?? 0, 6);
    const cooled = await solveHot(regulator(10, Math.floor(needed)));
    expect(cooled.rows[0]).toMatchObject({ state: 'ok', level: null });
    expect(output(cooled)).toBeCloseTo(5, 1);
  });

  it('si la corriente la impone la carga, protegerse no lo enfría', async () => {
    const circuit = new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('u1', 'power.regulator-7805', 8, 0)
      .add('i1', 'power.dc-current', 20, 0, { current: 0.5 })
      .add('gnd1', 'power.ground', 0, 12)
      .wire('v1.+', 'u1.IN')
      .wire('u1.OUT', 'i1.+')
      .chain('v1.-', 'u1.GND', 'i1.-', 'gnd1.G')
      .build();
    const { rows, advice } = await solveHot(circuit);
    expect(rows[0]).toMatchObject({ state: 'over', level: null });
    expect(advice.find((a) => a.componentId === 'u1')?.title).toBe('U1 se apagaría por exceso de calor');
  });

  it('avisa del embalamiento térmico cuando solo el calor lleva la pieza a su límite', async () => {
    const circuit = new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 12 })
      .add('v2', 'power.dc-voltage', 0, 8, { voltage: 0.71 })
      .add('q1', 'semiconductor.npn', 16, 0, { model: '2N2222' })
      .add('gnd1', 'power.ground', 0, 16)
      .wire('v1.+', 'q1.C')
      .wire('v2.+', 'q1.B')
      .chain('v1.-', 'v2.-', 'q1.E', 'gnd1.G')
      .build();
    expect(solve(circuit).rows[0]?.state).toBe('ok');
    const { rows, advice } = await solveHot(circuit);
    expect(rows[0]).toMatchObject({ state: 'over', runaway: true });
    expect(advice.find((a) => a.id === 'overheat:q1')?.detail).toMatch(/embalamiento térmico/);
  });

  it('un Zener de 12 V sube con el aire caliente y uno de 3,3 V baja', async () => {
    const zener = async (voltage: number, ambient: number) => {
      const circuit = new CircuitBuilder()
        .add('v1', 'power.dc-voltage', 0, 0, { voltage: 20 })
        .add('r1', 'passive.resistor', 8, 0, { resistance: 4700 })
        .add('d1', 'semiconductor.zener', 16, 0, { voltage })
        .add('gnd1', 'power.ground', 0, 12)
        .wire('v1.+', 'r1.1')
        .wire('r1.2', 'd1.K')
        .chain('v1.-', 'd1.A', 'gnd1.G')
        .build();
      return 20 - output(await solveHot(circuit, ambient));
    };
    expect((await zener(12, 77)) - (await zener(12, 27))).toBeGreaterThan(0.3);
    expect((await zener(3.3, 77)) - (await zener(3.3, 27))).toBeLessThan(-0.05);
  });

  it('está activado salvo que se desactive', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(heatEnabled(storage)).toBe(true);
    setHeatEnabled(false, storage);
    expect(heatEnabled(storage)).toBe(false);
  });
});
