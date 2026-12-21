import { describe, expect, it } from 'vitest';
import type { AnalogCircuit, Element } from './ir.js';
import { mnaOperatingPoint, mnaTransient } from './mna/solver.js';
import { BJT_MODELS, DIODE_MODELS, MOS_MODELS } from './models.js';
import { CASE_TO_SINK, PACKAGE_THERMAL, dissipatedPower, thermalReading } from './thermal.js';

const make = (nodes: string[], elements: Element[]): AnalogCircuit => ({ nodes, elements, probes: [] });
const V = (name: string, p: string, dc: number): Element => ({ kind: 'V', name, componentId: name, p, n: '0', dc });

/** Potencia que entregan las fuentes: en continua, toda se disipa en las demás piezas. */
function supplied(c: AnalogCircuit): number {
  const r = mnaOperatingPoint(c);
  return c.elements.reduce((s, e) => (e.kind === 'V' ? s - ((r.voltages[e.p]?.[0] ?? 0) - (r.voltages[e.n]?.[0] ?? 0)) * (r.currents[e.name]?.[0] ?? 0) : s), 0);
}

describe('potencia disipada', () => {
  it.each<[string, AnalogCircuit]>([
    [
      'transistor bipolar',
      make(['vcc', 'c', 'b'], [
        V('v1', 'vcc', 12),
        { kind: 'R', name: 'rc', componentId: 'rc', a: 'vcc', b: 'c', value: 100 },
        { kind: 'R', name: 'rb', componentId: 'rb', a: 'vcc', b: 'b', value: 56_000 },
        { kind: 'Q', name: 'q1', componentId: 'q1', c: 'c', b: 'b', e: '0', model: BJT_MODELS['2N2222']! },
      ]),
    ],
    [
      'PNP',
      make(['vcc', 'c', 'b'], [
        V('v1', 'vcc', 12),
        { kind: 'R', name: 'rc', componentId: 'rc', a: 'c', b: '0', value: 100 },
        { kind: 'R', name: 'rb', componentId: 'rb', a: 'b', b: '0', value: 56_000 },
        { kind: 'Q', name: 'q1', componentId: 'q1', c: 'c', b: 'b', e: 'vcc', model: BJT_MODELS['2N3906']! },
      ]),
    ],
    [
      'MOSFET y diodo',
      make(['vcc', 'd', 'a', 'g'], [
        V('v1', 'vcc', 12),
        V('v2', 'g', 3),
        { kind: 'R', name: 'r1', componentId: 'r1', a: 'vcc', b: 'a', value: 100 },
        { kind: 'D', name: 'd1', componentId: 'd1', a: 'a', k: 'd', model: DIODE_MODELS['1N4007']! },
        { kind: 'M', name: 'm1', componentId: 'm1', d: 'd', g: 'g', s: '0', model: MOS_MODELS['2N7000']! },
      ]),
    ],
  ])('%s: la suma de todas las piezas es la que entregan las fuentes', (_name, c) => {
    const parts = new Set(c.elements.filter((e) => e.kind !== 'V').map((e) => e.componentId));
    const power = dissipatedPower(c, mnaOperatingPoint(c), parts);
    const total = [...power.values()].reduce((s, p) => s + p, 0);
    expect(supplied(c)).toBeGreaterThan(0.1);
    expect(total).toBeCloseTo(supplied(c), 6);
  });

  it('en un transitorio promedia la segunda mitad', () => {
    const c = make(['a'], [
      { kind: 'V', name: 'v1', componentId: 'v1', p: 'a', n: '0', dc: 0, sine: { offset: 0, amplitude: 10, frequency: 100, phaseDeg: 0 } },
      { kind: 'R', name: 'r1', componentId: 'r1', a: 'a', b: '0', value: 100 },
    ]);
    // 10 V de pico en 100 Ω: 0,5 W de media.
    expect(dissipatedPower(c, mnaTransient(c, 1e-5, 0.04), new Set(['r1'])).get('r1')).toBeCloseTo(0.5, 4);
  });
});

describe('temperatura', () => {
  const tip = PACKAGE_THERMAL['TIP31C']!;

  it('sin disipador cuenta la resistencia al ambiente y con él, la cadena unión-cápsula-disipador', () => {
    expect(thermalReading(tip, 1, 25, 0)).toEqual({ junction: 87.5, state: 'ok', heatsinkNeeded: null });
    expect(thermalReading(tip, 10, 25, 5).junction).toBeCloseTo(25 + 10 * (3.125 + CASE_TO_SINK + 5), 9);
  });

  it('el disipador que recomienda deja la unión justo con el margen', () => {
    const r = thermalReading(tip, 10, 25, 0);
    expect(r.state).toBe('over');
    expect(r.heatsinkNeeded).toBeGreaterThan(0);
    expect(thermalReading(tip, 10, 25, r.heatsinkNeeded ?? 0).junction).toBeCloseTo(125, 9);
  });

  it('avisa cuando ningún disipador basta', () => {
    expect(thermalReading(tip, 100, 25, 0).heatsinkNeeded).toBe(0);
    expect(thermalReading(PACKAGE_THERMAL['2N7000']!, 1, 25, 10)).toEqual({ junction: 337.5, state: 'over', heatsinkNeeded: 0 });
  });

  it('cerca del límite avisa sin darlo por quemado', () => {
    expect(thermalReading(tip, 1.8, 25, 0).state).toBe('hot');
  });
});
