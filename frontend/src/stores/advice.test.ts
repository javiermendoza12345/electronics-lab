import { GROUND, LED_MODELS, mnaOperatingPoint, mnaTransient, type AnalogCircuit, type Element } from '@elab/analog';
import type { ComponentInstance } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { adviseCircuit } from './advice';

const part = (id: string, typeId: string, ref: string): ComponentInstance => ({ id, typeId, ref, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: {} }) as ComponentInstance;
const red = LED_MODELS['rojo']!;

const COMPONENTS = [part('v1', 'power.dc-voltage', 'V1'), part('r1', 'passive.resistor', 'R1'), part('d1', 'semiconductor.led', 'D1'), part('c1', 'passive.capacitor-electrolytic', 'C1')];

function op(nodes: string[], elements: Element[]) {
  const circuit: AnalogCircuit = { nodes, elements, probes: [] };
  return adviseCircuit(COMPONENTS, circuit, mnaOperatingPoint(circuit));
}

const V = (dc: number, p = 'vcc'): Element => ({ kind: 'V', name: 'V_V1', componentId: 'v1', p, n: GROUND, dc });
const R = (value: number, a = 'vcc', b = 'a'): Element => ({ kind: 'R', name: 'R_R1', componentId: 'r1', a, b, value });
const D = (a = 'a', k: string = GROUND): Element => ({ kind: 'D', name: 'D_D1', componentId: 'd1', a, k, model: red });

describe('avisos didácticos', () => {
  it('LED con su resistencia de 220 Ω: sin avisos', () => {
    expect(op(['vcc', 'a'], [V(5), R(220), D()])).toEqual([]);
  });

  it('LED sin resistencia: se quemaría y falta la resistencia, con enlace al tutorial de LEDs', () => {
    const advice = op(['vcc'], [V(5), D('vcc')]);
    const burn = advice.find((a) => a.id === 'led-burn:d1');
    expect(burn?.severity).toBe('danger');
    expect(burn?.title).toBe('D1 se quemaría');
    expect(burn?.detail).toMatch(/Falta la resistencia/);
    expect(burn?.tutorial.id).toBe('leds');
  });

  it('LED con una resistencia demasiado pequeña: pide aumentarla', () => {
    const burn = op(['vcc', 'a'], [V(5), R(22), D()]).find((a) => a.id === 'led-burn:d1');
    expect(burn?.detail).toMatch(/Aumenta la resistencia/);
  });

  it('LED al revés', () => {
    const advice = op(['vcc', 'a'], [V(5), R(220), D(GROUND, 'a')]);
    expect(advice.map((a) => a.id)).toEqual(['led-reverse:d1']);
  });

  it('resistencia de 1/4 W sobrecargada y cortocircuito en la fuente', () => {
    const ids = op(['vcc'], [V(9), R(5, 'vcc', GROUND)]).map((a) => a.id);
    expect(ids).toContain('resistor-power:r1');
    expect(ids).toContain('source-current:v1');
  });

  it('electrolítico al revés, también en un transitorio', () => {
    const circuit: AnalogCircuit = {
      nodes: ['vcc'],
      elements: [V(5), { kind: 'R', name: 'R_R1', componentId: 'r1', a: 'vcc', b: 'm', value: 1000 }, { kind: 'C', name: 'C_C1', componentId: 'c1', a: GROUND, b: 'm', value: 1e-6, ic: 0 }],
      probes: [],
    };
    const result = mnaTransient({ ...circuit, nodes: ['vcc', 'm'] }, 1e-4, 1e-2);
    expect(adviseCircuit(COMPONENTS, circuit, result).map((a) => a.id)).toEqual(['cap-reverse:c1']);
  });
});
