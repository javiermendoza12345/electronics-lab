import { DigitalSimulator, type Device, type DigitalCircuit } from '@elab/digital';
import { describe, expect, it } from 'vitest';
import { digitalReadings, litProbes } from './digital';

const device = (componentId: string, model: Device['model'], inputs: (string | null)[], outputs: (string | null)[], params: Device['params'] = {}): Device => ({
  componentId,
  ref: componentId,
  model,
  inputs,
  outputs,
  delay: model === 'GATE' ? 10 : 0,
  params,
});

/** IN1=1 e IN2=0 en una AND (P1), IN1 directo a P2, una sonda suelta (P3) y un visualizador con 0b0101 a medias. */
const circuit: DigitalCircuit = {
  nets: ['a', 'b', 'y'],
  groundNets: [],
  devices: [
    device('IN1', 'SWITCH', [], ['a'], { value: 1 }),
    device('IN2', 'SWITCH', [], ['b'], { value: 0 }),
    device('G1', 'GATE', ['a', 'b'], ['y'], { op: 'AND' }),
    device('P1', 'PROBE', ['y'], []),
    device('P2', 'PROBE', ['a'], []),
    device('P3', 'PROBE', [null], []),
    device('DSP1', 'HEX', ['a', 'b', 'a', 'b'], []),
    device('DSP2', 'HEX', ['a', null, 'a', 'b'], []),
  ],
};

describe('lecturas digitales en el lienzo', () => {
  const result = new DigitalSimulator(circuit).run({ stop: 1000 });

  it('da el valor final de cada sonda y el dígito de cada visualizador', () => {
    const r = digitalReadings(circuit, result);
    expect(Object.fromEntries(r)).toEqual({ P1: '0', P2: '1', P3: 'X', DSP1: '5', DSP2: 'X' });
  });

  it('ilumina solo las sondas a 1', () => {
    expect([...litProbes(circuit, result)]).toEqual(['P2']);
  });
});
