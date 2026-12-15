import { describe, expect, it } from 'vitest';
import { formatEngineering, parseEngineering } from './units.js';

describe('parseEngineering', () => {
  it.each([
    ['1000', 1000],
    ['4.7k', 4700],
    ['4k7', 4700],
    ['2M2', 2.2e6],
    ['1meg', 1e6],
    ['10u', 10e-6],
    ['10µ', 10e-6],
    ['100n', 100e-9],
    ['22p', 22e-12],
    ['1e-3', 1e-3],
    ['3m', 3e-3],
    ['-5', -5],
    ['0,5', 0.5],
    [' 1 k ', 1000],
  ])('%s -> %d', (text, expected) => {
    expect(parseEngineering(text)).toBeCloseTo(expected, 15);
  });

  it('acepta la unidad al final', () => {
    expect(parseEngineering('4.7kΩ', 'Ω')).toBe(4700);
    expect(parseEngineering('10uF', 'F')).toBeCloseTo(1e-5, 15);
  });

  it.each(['', 'abc', 'k', '1x', '1..2', '4k7k', 'Infinity', '1e999'])('rechaza %j', (text) => {
    expect(parseEngineering(text)).toBeNull();
  });
});

describe('formatEngineering', () => {
  it.each([
    [4700, 'Ω', '4.7 kΩ'],
    [1e6, 'Ω', '1 MΩ'],
    [1e-5, 'F', '10 µF'],
    [100e-9, 'F', '100 nF'],
    [9, 'V', '9 V'],
    [0, 'V', '0 V'],
    [-0.003, 'A', '-3 mA'],
    [999.99999, 'Ω', '1 kΩ'],
    [0.5, '', '500 m'],
  ])('%d %s -> %s', (value, unit, expected) => {
    expect(formatEngineering(value, unit)).toBe(expected);
  });

  it('ida y vuelta sin pérdida a 4 cifras', () => {
    for (const v of [1, 4.7e3, 2.2e-9, 33e-6, 1.5e6]) {
      const text = formatEngineering(v, '').replace(' ', '');
      expect(parseEngineering(text)).toBeCloseTo(v, 12);
    }
  });
});
