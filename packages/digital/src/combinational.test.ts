import { describe, expect, it } from 'vitest';
import { COMBINATIONAL_PINS, combinational, idleInput, type CombinationalModel } from './combinational.js';
import { L0, L1, LX, type Logic } from './logic.js';

/** Entradas en el orden del modelo: las que no se dan quedan sin conectar. */
function run(model: CombinationalModel, given: Record<string, Logic>, activeLow = false): Record<string, Logic> {
  const { inputs, outputs } = COMBINATIONAL_PINS[model];
  const out = combinational(model, inputs.map((p, i) => given[p] ?? idleInput(model, i)), activeLow);
  expect(out).toHaveLength(outputs.length);
  return Object.fromEntries(outputs.map((p, i) => [p, out[i] as Logic]));
}
const bits = (prefix: string, n: number, count: number): Record<string, Logic> => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${prefix}${i}`, ((n >> i) & 1) as Logic]));

describe('multiplexores', () => {
  it.each([['MUX4', 2], ['MUX8', 3]] as const)('%s lleva a la salida la entrada elegida', (model, address) => {
    const size = 1 << address;
    for (let data = 0; data < 1 << size; data++) {
      for (let s = 0; s < size; s++) {
        const given = { ...bits('D', data, size), ...bits('S', s, address) };
        const chosen = (data >> s) & 1;
        const out = run(model, given);
        expect(out['Y']).toBe(chosen);
        if (model === 'MUX8') expect(out['YN']).toBe(1 - chosen);
        expect(run(model, { ...given, E: L1 })['Y']).toBe(L0);
      }
    }
  });

  it('con la selección desconocida solo sabe la salida si las candidatas coinciden', () => {
    expect(run('MUX4', { ...bits('D', 0b1100, 4), S0: LX, S1: L1 })['Y']).toBe(L1);
    expect(run('MUX4', { ...bits('D', 0b0100, 4), S0: LX, S1: L1 })['Y']).toBe(LX);
    expect(run('MUX4', { ...bits('S', 1, 2) })['Y']).toBe(LX);
  });
});

describe('decodificadores', () => {
  it.each([['DECODER4', 2], ['DECODER8', 3]] as const)('%s activa solo la salida elegida', (model, address) => {
    for (let a = 0; a < 1 << address; a++) {
      const high = run(model, bits('A', a, address));
      const low = run(model, bits('A', a, address), true);
      for (let y = 0; y < 1 << address; y++) {
        expect(high[`Y${y}`]).toBe(y === a ? L1 : L0);
        expect(low[`Y${y}`]).toBe(y === a ? L0 : L1);
      }
    }
  });

  it('sin habilitar no elige ninguna', () => {
    for (const [pin, off] of [['E1', L1], ['E2', L1], ['E3', L0]] as const) expect(Object.values(run('DECODER8', { ...bits('A', 5, 3), [pin]: off }, true))).toEqual(Array(8).fill(L1));
    expect(Object.values(run('DECODER4', { ...bits('A', 2, 2), E: L1 }))).toEqual(Array(4).fill(L0));
  });

  it('un bit de dirección desconocido solo deja en duda las salidas posibles', () => {
    expect(Object.values(run('DECODER4', { A0: LX, A1: L0 }))).toEqual([LX, LX, L0, L0]);
  });
});

describe('sumador de 4 bits', () => {
  it('suma todas las parejas con y sin acarreo', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (const ci of [0, 1] as const) {
          const out = run('ADDER4', { ...bits('A', a, 4), ...bits('B', b, 4), ...(ci ? { CI: L1 } : {}) });
          const n = ['S0', 'S1', 'S2', 'S3', 'CO'].reduce((sum, p, i) => sum + ((out[p] ?? 0) << i), 0);
          expect(n).toBe(a + b + ci);
        }
      }
    }
  });

  it('un bit desconocido no estropea los que no dependen de él', () => {
    expect(Object.values(run('ADDER4', { ...bits('A', 0, 4), ...bits('B', 0, 4), A2: LX }))).toEqual([L0, L0, LX, L0, L0]);
  });
});
