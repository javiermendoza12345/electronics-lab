import { describe, expect, it } from 'vitest';
import { clampPanelSize, parsePanelSizes } from './panel-sizes';

describe('tamaño de los paneles', () => {
  it('no deja un panel inservible ni que se coma el lienzo', () => {
    expect(clampPanelSize('library', 20, 1280)).toBe(184);
    expect(clampPanelSize('library', 2000, 1280)).toBe(448);
    expect(clampPanelSize('simulation', 300.4, 700)).toBe(300);
  });

  it('descarta lo guardado que no vale', () => {
    expect(parsePanelSizes(null)).toEqual({});
    expect(parsePanelSizes('{roto')).toEqual({});
    expect(parsePanelSizes('{"library":300,"sidebar":"ancha","simulation":5,"otro":400}')).toEqual({ library: 300 });
  });
});
