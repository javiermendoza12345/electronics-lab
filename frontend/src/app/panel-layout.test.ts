import { describe, expect, it } from 'vitest';
import { EXPANDED, parsePanelLayout, toggleAll, togglePanel } from './panel-layout';

describe('paneles del editor', () => {
  it('por defecto todo está desplegado y se descartan valores no válidos', () => {
    expect(parsePanelLayout(null)).toEqual(EXPANDED);
    expect(parsePanelLayout('no es json')).toEqual(EXPANDED);
    expect(parsePanelLayout('42')).toEqual(EXPANDED);
    expect(parsePanelLayout('{"library":true,"netlist":"sí","otro":true}')).toEqual({ ...EXPANDED, library: true });
  });

  it('contrae y despliega un panel', () => {
    const once = togglePanel(EXPANDED, 'simulation');
    expect(once.simulation).toBe(true);
    expect(togglePanel(once, 'simulation')).toEqual(EXPANDED);
  });

  it('el modo foco contrae todo y al repetirlo lo despliega', () => {
    const focus = toggleAll({ ...EXPANDED, library: true });
    expect(focus).toMatchObject({ library: true, simulation: true, sidebar: true });
    expect(toggleAll(focus)).toMatchObject({ library: false, simulation: false, sidebar: false });
  });

  it('el modo foco no toca las secciones internas de la barra derecha', () => {
    const layout = { ...EXPANDED, netlist: true };
    expect(toggleAll(layout).netlist).toBe(true);
  });
});
