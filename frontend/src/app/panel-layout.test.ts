import { describe, expect, it } from 'vitest';
import { EXPANDED, initialLayout, parsePanelLayout, reveal, toggleAll, togglePanel } from './panel-layout';

describe('paneles del editor', () => {
  it('por defecto todo está desplegado y se descartan valores no válidos', () => {
    expect(parsePanelLayout(null)).toEqual(EXPANDED);
    expect(parsePanelLayout('no es json')).toEqual(EXPANDED);
    expect(parsePanelLayout('42')).toEqual(EXPANDED);
    expect(parsePanelLayout('{"library":true,"netlist":"sí","otro":true}')).toEqual({ ...EXPANDED, library: true });
  });

  it('despliega lo que hace falta y, con poco ancho, contrae el lateral contrario', () => {
    const closed = { ...EXPANDED, library: true, sidebar: true };
    expect(reveal(closed, ['library'], false)).toEqual({ ...EXPANDED, sidebar: true });
    expect(reveal({ ...EXPANDED, library: false, sidebar: true }, ['sidebar', 'properties'], true)).toEqual({ ...EXPANDED, library: true });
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

  it('en una tableta en vertical el lienzo empieza sin paneles laterales', () => {
    expect(initialLayout(1440, 900)).toEqual(EXPANDED);
    expect(initialLayout(800, 900)).toEqual({ ...EXPANDED, library: true, sidebar: true });
    // Lo guardado manda sobre el ancho.
    expect(parsePanelLayout(JSON.stringify(EXPANDED), initialLayout(800, 900))).toEqual(EXPANDED);
    expect(parsePanelLayout(null, initialLayout(800, 900)).library).toBe(true);
  });

  it('en un portátil con la pantalla ampliada quedan la biblioteca y el lienzo', () => {
    const laptop = initialLayout(1280, 640);
    expect(laptop).toEqual({ ...EXPANDED, sidebar: true, simulation: true, resultsOnRun: true });
    // Lo que guardaba la versión anterior sin haber tocado nada no cuenta como elección.
    expect(parsePanelLayout('{"library":false,"simulation":false,"sidebar":false,"properties":false,"netlist":false}', laptop)).toEqual(laptop);
    expect(parsePanelLayout('{"library":true,"simulation":false}', laptop)).toEqual({ ...EXPANDED, library: true });
    expect(parsePanelLayout(JSON.stringify(laptop))).toEqual(laptop);
  });

  it('los resultados cerrados a mano no vuelven a abrirse solos', () => {
    const laptop = initialLayout(1280, 640);
    const closed = togglePanel(togglePanel(laptop, 'simulation'), 'simulation');
    expect(closed).toMatchObject({ simulation: true, resultsOnRun: false });
    expect(togglePanel(laptop, 'library').resultsOnRun).toBe(true);
    expect(reveal(laptop, ['simulation'], false)).toMatchObject({ simulation: false, resultsOnRun: false });
    expect(toggleAll(laptop).resultsOnRun).toBe(false);
  });
});
