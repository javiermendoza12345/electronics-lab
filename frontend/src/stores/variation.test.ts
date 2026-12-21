import { CircuitBuilder } from '@elab/academy';
import { lowerToAnalog, mnaOperatingPoint, statistics } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { SimulationConfig } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { resolveType } from '../app/catalog';
import { DEFAULT_MONTE_CARLO, defaultSweep, planVariation, summarize, sweepTargets, type SweepConfig } from './variation';

/** Divisor de 10 V con dos resistencias iguales y un voltímetro. */
const divider = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 0, { voltage: 10 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 1000 })
  .add('r2', 'passive.resistor', 14, 0, { resistance: 1000 }, { rotation: 90 })
  .add('vm1', 'instrument.voltmeter', 20, 0, {}, { rotation: 90 })
  .add('gnd1', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .chain('r1.2', 'r2.1', 'vm1.+')
  .chain('v1.-', 'r2.2', 'vm1.-', 'gnd1.G')
  .build();

const OP = { kind: 'op' } as const;

function outputs(config: SimulationConfig['variation']) {
  const plan = planVariation({ analysis: 'op', variation: config }, OP, divider, resolveType);
  if (!plan || 'problem' in plan) throw new Error(plan?.problem ?? 'sin plan');
  const runs = plan.cases.map((c) => {
    const { circuit, diagnostics } = lowerToAnalog(buildNetlist(c.schematic, { resolve: resolveType }), resolveType);
    expect(diagnostics).toEqual([]);
    const varied = c.transform(circuit);
    return summarize(varied, mnaOperatingPoint(varied), c);
  });
  return { plan, values: runs.map((r) => r.metrics.get('probe:0')?.value ?? Number.NaN) };
}

describe('barrido de un valor', () => {
  const sweep: SweepConfig = { componentId: 'r2', property: 'resistance', from: 1000, to: 9000, steps: 3, scale: 'lin' };

  it('simula el circuito con cada valor', () => {
    const { plan, values } = outputs({ mode: 'sweep', sweep });
    expect(plan.sweep).toEqual({ label: 'R2 · Resistencia', unit: 'Ω', log: false });
    expect(plan.cases.map((c) => c.value)).toEqual([1000, 5000, 9000]);
    [5, 50 / 6, 9].forEach((v, i) => expect(values[i]).toBeCloseTo(v, 6));
  });

  it('propone de la mitad al doble del valor y la propiedad principal primero', () => {
    const [first] = sweepTargets(divider.components.filter((c) => c.id === 'r1'), resolveType);
    expect(first?.property.key).toBe('resistance');
    expect(first && defaultSweep(first)).toMatchObject({ componentId: 'r1', from: 500, to: 2000 });
  });

  it.each<[string, Partial<SweepConfig>]>([
    ['una pieza que ya no existe', { componentId: 'r9' }],
    ['extremos iguales', { to: 1000 }],
    ['un valor fuera de rango', { from: -5 }],
    ['un barrido logarítmico desde cero', { from: 0, scale: 'log' }],
  ])('explica el problema con %s', (_name, change) => {
    const plan = planVariation({ analysis: 'op', variation: { mode: 'sweep', sweep: { ...sweep, ...change } } }, OP, divider, resolveType);
    expect(plan).toHaveProperty('problem');
  });
});

describe('Monte Carlo', () => {
  it('un divisor con resistencias del 5 % se queda a ±5 % y su media es la nominal', () => {
    const { plan, values } = outputs({ mode: 'montecarlo', monteCarlo: { ...DEFAULT_MONTE_CARLO, runs: 300 } });
    expect([...plan.refs.values()]).toEqual(['R1', 'R2']);
    const s = statistics(values);
    expect(s.count).toBe(300);
    expect(s.mean).toBeCloseTo(5, 1);
    expect(s.min).toBeGreaterThan(4.75);
    expect(s.max).toBeLessThan(5.25);
    // Dos resistencias independientes de σ = 5 %/3: σ(V) = 5 V · 0,5 · √2 · 0,0167.
    expect(s.deviation).toBeCloseTo(0.059, 2);
  });

  it('se niega a pedir más puntos de los que se pueden simular en un rato', () => {
    const plan = planVariation({ analysis: 'tran', variation: { mode: 'montecarlo', monteCarlo: { ...DEFAULT_MONTE_CARLO, runs: 500 } } }, { kind: 'tran', step: 1e-7, stop: 1e-2 }, divider, resolveType);
    expect(plan).toHaveProperty('problem');
  });

  it('sin variación no hay nada más que simular', () => {
    expect(planVariation({ analysis: 'op' }, OP, divider, resolveType)).toBeNull();
    expect(planVariation({ analysis: 'op', variation: { mode: 'none' } }, OP, divider, resolveType)).toBeNull();
  });
});
