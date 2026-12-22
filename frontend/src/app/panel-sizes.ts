import { useSyncExternalStore } from 'react';

/** Tamaño que se ha dado a mano a cada panel del editor, en px; sin él manda el automático. */
export type SizedPanel = 'library' | 'sidebar' | 'simulation';
export type PanelSizes = Readonly<Partial<Record<SizedPanel, number>>>;

const STORAGE_KEY = 'elab.panelSizes';

/** Mínimo con el que el panel sigue siendo útil y parte de la ventana que puede ocupar como mucho. */
export const PANEL_LIMITS: Readonly<Record<SizedPanel, { readonly min: number; readonly share: number }>> = {
  library: { min: 184, share: 0.35 },
  sidebar: { min: 224, share: 0.45 },
  simulation: { min: 120, share: 0.7 },
};
const PANELS = Object.keys(PANEL_LIMITS) as SizedPanel[];

export function clampPanelSize(panel: SizedPanel, size: number, windowSize: number): number {
  const { min, share } = PANEL_LIMITS[panel];
  return Math.round(Math.max(min, Math.min(size, windowSize * share)));
}

/** Lee los tamaños guardados; descarta claves y valores que no valen. */
export function parsePanelSizes(value: string | null): PanelSizes {
  let raw: unknown;
  try {
    raw = JSON.parse(value ?? 'null');
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null) return {};
  const obj = raw as Record<string, unknown>;
  const out: Partial<Record<SizedPanel, number>> = {};
  for (const p of PANELS) {
    const v = obj[p];
    if (typeof v === 'number' && v >= PANEL_LIMITS[p].min) out[p] = v;
  }
  return out;
}

function read(): PanelSizes {
  try {
    return parsePanelSizes(localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
}

const listeners = new Set<() => void>();
let sizes: PanelSizes = typeof window === 'undefined' ? {} : read();

/** Fija el tamaño de un panel; null vuelve al automático. */
export function setPanelSize(panel: SizedPanel, size: number | null): void {
  // JSON.stringify se salta los undefined: volver al automático no deja rastro.
  sizes = { ...sizes, [panel]: size ?? undefined };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // Sin almacenamiento: el tamaño dura lo que la pestaña.
  }
  for (const l of listeners) l();
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

/** Tamaño elegido, recortado a la ventana actual (pudo guardarse en un monitor más grande). */
export function usePanelSize(panel: SizedPanel): number | null {
  const size = useSyncExternalStore(subscribe, () => sizes[panel], () => undefined);
  if (size === undefined) return null;
  return clampPanelSize(panel, size, panel === 'simulation' ? window.innerHeight : window.innerWidth);
}
