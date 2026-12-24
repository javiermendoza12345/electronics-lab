import type { AnalogCircuit } from '@elab/analog';
import { describe, expect, it } from 'vitest';
import { ArduinoSimulation } from './cosim.js';

/** Fuente de 10 V de pico y 60 Hz sobre 1 kΩ, con un multímetro en alterna. */
const circuit = {
  nodes: ['a'],
  elements: [
    { kind: 'V', name: 'V1', componentId: 'v1', p: 'a', n: '0', dc: 0, sine: { offset: 2, amplitude: 10, frequency: 60, phaseDeg: 0 } },
    { kind: 'R', name: 'R1', componentId: 'r1', a: 'a', b: '0', value: 1000 },
  ],
  probes: [{ kind: 'voltage', componentId: 'mm', label: 'MM1', plus: 'a', minus: '0', meter: 'ac' }],
} as AnalogCircuit;

describe('multímetro en alterna en tiempo real', () => {
  it('marca el valor eficaz sin la componente continua, se mire cuando se mire', () => {
    const sim = new ArduinoSimulation(circuit, new Map());
    sim.run(0.05);
    for (const wait of [0.003, 0.011, 0.02]) {
      sim.run(wait);
      expect(sim.snapshot().probes[0]).toBeCloseTo(10 / Math.SQRT2, 1);
    }
  });
});
