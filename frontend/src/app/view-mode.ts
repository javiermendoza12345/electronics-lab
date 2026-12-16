import { useSyncExternalStore } from 'react';

/**
 * Vista del esquema: símbolos normalizados o piezas con su aspecto real. Es solo una
 * preferencia de visualización de este navegador; no cambia el proyecto ni la netlist.
 */
export type ViewMode = 'schematic' | 'realistic';

const STORAGE_KEY = 'elab.view';
const listeners = new Set<() => void>();

export const parseViewMode = (value: string | null | undefined): ViewMode => (value === 'schematic' ? 'schematic' : 'realistic');

function read(): ViewMode {
  try {
    return parseViewMode(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'realistic';
  }
}

let mode: ViewMode = typeof window === 'undefined' ? 'realistic' : read();

export function setViewMode(next: ViewMode): void {
  mode = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Sin almacenamiento: la vista dura lo que la pestaña.
  }
  for (const l of listeners) l();
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useViewMode(): ViewMode {
  return useSyncExternalStore(subscribe, () => mode, () => 'realistic');
}
