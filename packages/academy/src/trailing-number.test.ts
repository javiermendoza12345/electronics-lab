import { describe, expect, it } from 'vitest';
import { trailingNumber } from './verify';

describe('trailingNumber', () => {
  it('lee el número final de una línea del monitor serie', () => {
    expect(trailingNumber('Temp: 23.5')).toBe(23.5);
    expect(trailingNumber('T=-12  ')).toBe(-12);
    expect(trailingNumber('42')).toBe(42);
    expect(trailingNumber('valor 7.')).toBeNull();
    expect(trailingNumber('1.2.3')).toBe(2.3);
    expect(trailingNumber('sin número')).toBeNull();
    expect(trailingNumber('')).toBeNull();
    expect(trailingNumber(`${'a'.repeat(100_000)}5`)).toBe(5);
  });
});
