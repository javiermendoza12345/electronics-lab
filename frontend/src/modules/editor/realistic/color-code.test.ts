import { describe, expect, it } from 'vitest';
import { BAND_COLORS, GOLD, resistorBands } from './color-code';

const [black, brown, red, orange, yellow, , , violet] = BAND_COLORS;

describe('código de colores', () => {
  it('220 Ω: rojo, rojo, marrón, oro', () => {
    expect(resistorBands(220)).toEqual({ first: red, second: red, multiplier: brown, tolerance: GOLD });
  });
  it('10 kΩ: marrón, negro, naranja', () => {
    expect(resistorBands(10_000)).toMatchObject({ first: brown, second: black, multiplier: orange });
  });
  it('4,7 kΩ: amarillo, violeta, rojo', () => {
    expect(resistorBands(4700)).toMatchObject({ first: yellow, second: violet, multiplier: red });
  });
  it('4,7 Ω usa el multiplicador oro', () => {
    expect(resistorBands(4.7)).toMatchObject({ first: yellow, second: violet, multiplier: GOLD });
  });
  it('redondea a dos cifras (996 Ω → 1,0 kΩ)', () => {
    expect(resistorBands(996)).toMatchObject({ first: brown, second: black, multiplier: red });
  });
});
