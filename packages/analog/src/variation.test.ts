import { describe, expect, it } from 'vitest';
import type { AnalogCircuit } from './ir.js';
import { BJT_MODELS } from './models.js';
import { toSpice } from './spice.js';
import { applyFactors, correlation, drawFactors, envelope, histogram, seededRandom, statistics, sweepValues } from './variation.js';

const circuit: AnalogCircuit = {
  nodes: ['a', 'b'],
  probes: [],
  elements: [
    { kind: 'R', name: 'R_R1', componentId: 'r1', a: 'a', b: 'b', value: 1000 },
    { kind: 'C', name: 'C_C1', componentId: 'c1', a: 'b', b: '0', value: 1e-6, ic: 0 },
    { kind: 'Q', name: 'Q_Q1', componentId: 'q1', c: 'a', b: 'b', e: '0', model: BJT_MODELS['2N2222']! },
    { kind: 'Q', name: 'Q_Q2', componentId: 'q2', c: 'a', b: 'b', e: '0', model: BJT_MODELS['2N2222']! },
  ],
};

describe('tolerancias', () => {
  const tolerances = [
    { componentId: 'r1', fraction: 0.05 },
    { componentId: 'c1', fraction: 0.1 },
  ];

  it('la misma semilla repite el sorteo y otra lo cambia', () => {
    const draw = (seed: number) => [...drawFactors(tolerances, seededRandom(seed)).values()];
    expect(draw(7)).toEqual(draw(7));
    expect(draw(7)).not.toEqual(draw(8));
  });

  it('los factores nunca se salen de la tolerancia y se reparten como una normal de 3σ', () => {
    const random = seededRandom(1);
    const factors = Array.from({ length: 4000 }, () => drawFactors(tolerances, random).get('r1') ?? 0);
    const s = statistics(factors);
    expect(s.min).toBeGreaterThanOrEqual(0.95);
    expect(s.max).toBeLessThanOrEqual(1.05);
    expect(s.mean).toBeCloseTo(1, 3);
    expect(s.deviation).toBeCloseTo(0.05 / 3, 3);
  });

  it('multiplica cada valor y da un modelo propio a cada transistor en la netlist', () => {
    const varied = applyFactors(circuit, new Map([['r1', 1.02], ['q1', 0.5], ['q2', 1.5]]));
    expect(varied.elements[0]).toMatchObject({ value: 1020 });
    expect(varied.elements[1]).toBe(circuit.elements[1]);
    const text = toSpice(varied, { kind: 'op' }).text;
    expect(text).toMatch(/\.model Q2N2222_Q_Q1 NPN\(IS=\S+ BF=127\.95 /);
    expect(text).toMatch(/\.model Q2N2222_Q_Q2 NPN\(IS=\S+ BF=383\.85/);
  });
});

describe('barrido y estadística', () => {
  it('reparte los valores por igual o en progresión geométrica, con los extremos exactos', () => {
    expect(sweepValues(0, 10, 5, 'lin')).toEqual([0, 2.5, 5, 7.5, 10]);
    const log = sweepValues(1, 1000, 4, 'log');
    [1, 10, 100, 1000].forEach((v, i) => expect(log[i]).toBeCloseTo(v, 9));
  });

  it('resume ignorando las medidas que no existen', () => {
    const s = statistics([3, 1, Number.NaN, 2]);
    expect(s).toMatchObject({ count: 3, mean: 2, deviation: 1, min: 1, max: 3 });
    expect(statistics([Number.NaN]).count).toBe(0);
  });

  it('el histograma cuenta todos los valores, incluido el máximo, y admite que sean iguales', () => {
    expect(histogram([0, 1, 2, 3, 4], 2).counts).toEqual([2, 3]);
    expect(histogram([5, 5, 5], 10).counts).toEqual([3]);
    expect(histogram([], 10).counts).toEqual([]);
  });

  it('la correlación distingue quién sube la medida, quién la baja y quién no influye', () => {
    expect(correlation([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    expect(correlation([1, 2, 3], [6, 4, 2])).toBeCloseTo(-1, 12);
    expect(correlation([1, 1, 1], [6, 4, 2])).toBe(0);
  });

  it('la envolvente conserva los picos y el orden', () => {
    const x = Float64Array.from({ length: 100_000 }, (_, i) => i);
    const y = Float64Array.from(x, () => 0);
    y[54_321] = 9;
    y[54_322] = -9;
    const e = envelope(x, y, 1000);
    expect(e.x.length).toBeLessThanOrEqual(1000);
    expect(Math.max(...e.y)).toBe(9);
    expect(Math.min(...e.y)).toBe(-9);
    expect([...e.x].every((v, i) => i === 0 || v > (e.x[i - 1] ?? 0))).toBe(true);
    expect(envelope(x.subarray(0, 10), y.subarray(0, 10), 1000).x).toHaveLength(10);
  });
});
