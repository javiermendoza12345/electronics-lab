import { describe, expect, it } from 'vitest';
import { wrap32 } from './runtime';

describe('wrap32', () => {
  it('equivale a `v | 0` en todo el rango, incluidos desbordes, decimales y no finitos', () => {
    const values = [0, -0, 1, -1, 1.9, -1.9, 2 ** 31 - 1, 2 ** 31, -(2 ** 31), -(2 ** 31) - 1, 2 ** 32, 2 ** 32 + 5, -(2 ** 32) - 7, 1e15 + 3, -1e15 - 3, 123_456_789.75, Number.NaN, Infinity, -Infinity];
    for (const v of values) expect(Object.is(wrap32(v), v | 0) || wrap32(v) === (v | 0), String(v)).toBe(true);
    for (let k = 0; k < 2000; k++) {
      const v = (Math.random() - 0.5) * 2 ** (Math.random() * 60);
      expect(wrap32(v)).toBe(v | 0);
    }
  });
});
