import { useSyncExternalStore } from 'react';

/**
 * Paneles del editor de circuitos que se pueden contraer para ganar lienzo. Igual que
 * el tema o la vista, es una preferencia de este navegador: no se guarda en el proyecto.
 */
export type PanelId = 'library' | 'simulation' | 'sidebar' | 'properties' | 'netlist';

export type PanelLayout = Readonly<Record<PanelId, boolean>>;

const STORAGE_KEY = 'elab.panels';
const PANELS: readonly PanelId[] = ['library', 'simulation', 'sidebar', 'properties', 'netlist'];

/** Todo desplegado: así se ve el editor la primera vez. */
export const EXPANDED: PanelLayout = { library: false, simulation: false, sidebar: false, properties: false, netlist: false };

/** Por debajo de este ancho (tableta en vertical, móvil) el lienzo empieza sin paneles laterales. */
export const NARROW_PX = 1100;

/** Disposición de la primera vez según el ancho de la ventana: en pantallas estrechas, foco en el lienzo. */
export const initialLayout = (width: number): PanelLayout => (width < NARROW_PX ? { ...EXPANDED, library: true, sidebar: true } : EXPANDED);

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
  const out: Record<PanelId, boolean> = { ...EXPANDED };
  for (const p of PANELS) out[p] = obj[p] === true;
  return out;
}

export const togglePanel = (layout: PanelLayout, panel: PanelId): PanelLayout => ({ ...layout, [panel]: !layout[panel] });

/** Modo foco: si queda algún panel abierto se contraen todos; si no, se despliegan todos. */
export function toggleAll(layout: PanelLayout): PanelLayout {
  const anyOpen = !layout.library || !layout.simulation || !layout.sidebar;
  return anyOpen ? { ...layout, library: true, simulation: true, sidebar: true } : { ...layout, library: false, simulation: false, sidebar: false };
}

/**
 * Despliega los paneles que hacen falta. En pantallas estrechas no caben los dos laterales
 * a la vez con el lienzo: al abrir uno se contrae el otro.
 */
export function reveal(layout: PanelLayout, panels: readonly PanelId[], narrow: boolean): PanelLayout {
  const next: Record<PanelId, boolean> = { ...layout };
  for (const p of panels) next[p] = false;
  if (narrow && panels.includes('library')) next.sidebar = true;
  if (narrow && panels.includes('sidebar')) next.library = true;
  return next;
}

const listeners = new Set<() => void>();

function read(): PanelLayout {
  try {
    return parsePanelLayout(localStorage.getItem(STORAGE_KEY), initialLayout(window.innerWidth));
  } catch {
    return initialLayout(window.innerWidth);
  }
}

let layout: PanelLayout = typeof window === 'undefined' ? EXPANDED : read();

export function setPanelLayout(next: PanelLayout): void {
  layout = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sin almacenamiento: la disposición dura lo que la pestaña.
  }
  for (const l of listeners) l();
}

export const togglePanelLayout = (panel: PanelId): void => setPanelLayout(togglePanel(layout, panel));
export const revealPanels = (panels: readonly PanelId[], narrow: boolean): void => setPanelLayout(reveal(layout, panels, narrow));
export const toggleFocusMode = (): void => setPanelLayout(toggleAll(layout));

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function usePanelLayout(): PanelLayout {
  return useSyncExternalStore(subscribe, () => layout, () => EXPANDED);
}
