import { describe, expect, it } from 'vitest';
import { sameData } from './same-data';

describe('sameData', () => {
  it('compara por contenido objetos, listas, mapas y vectores de números', () => {
    const make = () => ({ parts: new Map([['a', 0.5]]), traces: [[1, 2], [3]], device: { kind: 'lcd', cells: Uint8Array.of(1, 2) }, reading: undefined });
    expect(sameData(make(), make())).toBe(true);
    expect(sameData(make(), { ...make(), parts: new Map([['a', 0.6]]) })).toBe(false);
    expect(sameData(make(), { ...make(), traces: [[1, 2], [4]] })).toBe(false);
    expect(sameData(make(), { ...make(), device: { kind: 'lcd', cells: Uint8Array.of(1, 3) } })).toBe(false);
  });

  it('distingue tipos, claves que faltan y funciones distintas', () => {
    expect(sameData([], {})).toBe(false);
    expect(sameData({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameData({ a: 1 }, null)).toBe(false);
    expect(sameData(Number.NaN, Number.NaN)).toBe(true);
    expect(sameData(() => 1, () => 1)).toBe(false);
  });
});
