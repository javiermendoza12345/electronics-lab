import { useSyncExternalStore } from 'react';

/**
 * Paneles del editor de circuitos que se pueden contraer para ganar lienzo. Igual que
 * el tema o la vista, es una preferencia de este navegador: no se guarda en el proyecto.
 */
export type PanelId = 'library' | 'simulation' | 'sidebar' | 'properties' | 'netlist';

export type PanelLayout = Readonly<Record<PanelId, boolean>> & {
  /**
   * Los resultados están ocultos porque la ventana es baja, no porque se hayan cerrado a mano:
   * se despliegan solos cuando hay algo que enseñar.
   */
  readonly resultsOnRun: boolean;
};

/** Paneles laterales: contraídos se pueden abrir un momento encima del lienzo. */
export type FlyoutId = 'library' | 'sidebar';

const STORAGE_KEY = 'elab.panels';
const PANELS: readonly PanelId[] = ['library', 'simulation', 'sidebar', 'properties', 'netlist'];

/** Todo desplegado: así se ve el editor la primera vez. */
export const EXPANDED: PanelLayout = { library: false, simulation: false, sidebar: false, properties: false, netlist: false, resultsOnRun: false };

/** Por debajo de este ancho (tableta en vertical, móvil) el lienzo empieza sin paneles laterales. */
export const NARROW_PX = 1100;

/** Por debajo de este ancho no caben los dos laterales y un lienzo cómodo: la barra derecha empieza contraída. */
export const COMPACT_PX = 1360;

/** Por debajo de este alto (portátiles, zoom del 125 % o más) los resultados le quitarían medio lienzo. */
export const SHORT_PX = 760;

/** Disposición de la primera vez según la ventana: cuanto más pequeña, más paneles empiezan contraídos. */
export function initialLayout(width: number, height: number): PanelLayout {
  const short = height < SHORT_PX;
  return { ...EXPANDED, library: width < NARROW_PX, sidebar: width < COMPACT_PX, simulation: short, resultsOnRun: short };
}

/** Lee el estado guardado (true = contraído); descarta claves y valores desconocidos. */
export function parsePanelLayout(value: string | null | undefined, fallback: PanelLayout = EXPANDED): PanelLayout {
  if (!value) return fallback;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    return EXPANDED;
  }
  if (typeof raw !== 'object' || raw === null) return EXPANDED;
  const obj = raw as Record<string, unknown>;
  // Guardado por una versión anterior con todo desplegado: era el valor de fábrica, no una elección.
  if (!('resultsOnRun' in obj) && PANELS.every((p) => obj[p] !== true)) return fallback;
  const out: Record<PanelId, boolean> = { ...EXPANDED };
  for (const p of PANELS) out[p] = obj[p] === true;
  return { ...out, resultsOnRun: out.simulation && obj['resultsOnRun'] === true };
}

/** Contrae o despliega a mano; con los resultados, además, dejan de abrirse solos. */
export const togglePanel = (layout: PanelLayout, panel: PanelId): PanelLayout => ({
  ...layout,
  [panel]: !layout[panel],
  resultsOnRun: panel === 'simulation' ? false : layout.resultsOnRun,
});

/** Modo foco: si queda algún panel abierto se contraen todos; si no, se despliegan todos. */
export function toggleAll(layout: PanelLayout): PanelLayout {
  const anyOpen = !layout.library || !layout.simulation || !layout.sidebar;
  return { ...layout, library: anyOpen, simulation: anyOpen, sidebar: anyOpen, resultsOnRun: false };
}

/**
 * Despliega los paneles que hacen falta. En pantallas estrechas no caben los dos laterales
 * a la vez con el lienzo: al abrir uno se contrae el otro.
 */
export function reveal(layout: PanelLayout, panels: readonly PanelId[], narrow: boolean): PanelLayout {
  const next: Record<PanelId, boolean> = { ...layout };
  for (const p of panels) next[p] = false;
  const resultsOnRun = next.simulation && layout.resultsOnRun;
  if (narrow && panels.includes('library')) next.sidebar = true;
  if (narrow && panels.includes('sidebar')) next.library = true;
  return { ...next, resultsOnRun };
}

const listeners = new Set<() => void>();

function read(): PanelLayout {
  try {
    return parsePanelLayout(localStorage.getItem(STORAGE_KEY), initialLayout(window.innerWidth, window.innerHeight));
  } catch {
    return initialLayout(window.innerWidth, window.innerHeight);
  }
}

let layout: PanelLayout = typeof window === 'undefined' ? EXPANDED : read();
/** Panel lateral contraído que está abierto encima del lienzo; no se recuerda al recargar. */
let flyout: FlyoutId | null = null;
/** Cómo estaban los paneles antes del modo foco, para dejarlos igual al salir. */
let beforeFocus: PanelLayout | null = null;

const notify = (): void => {
  for (const l of listeners) l();
};

export function setPanelLayout(next: PanelLayout): void {
  layout = next;
  flyout = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sin almacenamiento: la disposición dura lo que la pestaña.
  }
  notify();
}

/** Abre un panel contraído encima del lienzo, sin encogerlo. */
export function openFlyout(panel: FlyoutId): void {
  if (!layout[panel] || flyout === panel) return;
  flyout = panel;
  notify();
}

export function closeFlyout(): void {
  if (flyout === null) return;
  flyout = null;
  notify();
}

export const togglePanelLayout = (panel: PanelId): void => setPanelLayout(togglePanel(layout, panel));
export const revealPanels = (panels: readonly PanelId[], narrow: boolean): void => setPanelLayout(reveal(layout, panels, narrow));
export function toggleFocusMode(): void {
  const next = toggleAll(layout);
  if (next.library) {
    beforeFocus = layout;
    setPanelLayout(next);
  } else setPanelLayout(beforeFocus ?? next);
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function usePanelLayout(): PanelLayout {
  return useSyncExternalStore(subscribe, () => layout, () => EXPANDED);
}

export function useFlyout(): FlyoutId | null {
  return useSyncExternalStore(subscribe, () => flyout, () => null);
}
