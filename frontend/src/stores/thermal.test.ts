import { CircuitBuilder } from '@elab/academy';
import { lowerToAnalog, mnaOperatingPoint } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { resolveType } from '../app/catalog';
import { adviseCircuit } from './advice';
import { detectDamage } from './damage';
import { thermalReport } from './thermal';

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
