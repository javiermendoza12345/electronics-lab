import { describe, expect, it } from 'vitest';
import { nextRegion, viewRect } from './visible-region';

const SIZE = { width: 1000, height: 500 };
const view = (x: number, y: number, scale = 1) => viewRect({ x, y, scale }, SIZE, 10);

describe('zona dibujada del lienzo', () => {
  it('convierte el encuadre a unidades de rejilla', () => {
    expect(view(-200, 100, 2)).toEqual({ x: 10, y: -5, width: 50, height: 25 });
  });

  it('cubre lo visible con margen y no cambia con desplazamientos cortos', () => {
    const first = nextRegion(null, view(0, 0));
    expect(first).toEqual({ x: -25, y: -12.5, width: 150, height: 75 });
    expect(nextRegion(first, view(-100, 50))).toBe(first);
  });

  it('se renueva al salir de ella, al alejarse y al acercarse mucho', () => {
    const first = nextRegion(null, view(0, 0));
    expect(nextRegion(first, view(-400, 0)).x).toBe(15);
    expect(nextRegion(first, view(0, 0, 0.5)).width).toBe(300);
    expect(nextRegion(first, view(0, 0, 4)).width).toBe(37.5);
  });
});
