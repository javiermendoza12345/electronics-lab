import { useSyncExternalStore } from 'react';

/**
 * Recorrido guiado para quien empieza: por dónde va y en qué proyecto. Es una preferencia
 * de este navegador, como el tema; el circuito que se arma es un proyecto normal.
 */
export const TOUR_STEPS = ['welcome', 'place', 'wire', 'run', 'value', 'help', 'end'] as const;
export type TourStep = (typeof TOUR_STEPS)[number];

export type TourState =
  /** Nunca se ha hecho ni descartado: el panel lo ofrece si aún no hay proyectos. */
  | { readonly status: 'new' }
  | { readonly status: 'active'; readonly projectId: string; readonly step: TourStep }
  | { readonly status: 'done' };

const STORAGE_KEY = 'elab.tour';

export const isTourStep = (v: unknown): v is TourStep => TOUR_STEPS.includes(v as TourStep);

/** Lee el estado guardado; con un valor dañado no se vuelve a ofrecer el recorrido. */
export function parseTour(value: string | null): TourState {
  if (value === null) return { status: 'new' };
  try {
    const raw = JSON.parse(value) as Partial<Record<'status' | 'projectId' | 'step', unknown>> | null;
    if (raw?.status === 'active' && typeof raw.projectId === 'string' && isTourStep(raw.step)) return { status: 'active', projectId: raw.projectId, step: raw.step };
  } catch {
    // Dato dañado: se trata como terminado.
  }
  return { status: 'done' };
}

function read(): TourState {
  try {
    return parseTour(localStorage.getItem(STORAGE_KEY));
  } catch {
    // Sin almacenamiento tampoco se podría recordar que se descartó.
    return { status: 'done' };
  }
}

const DONE: TourState = { status: 'done' };
let state: TourState = typeof window === 'undefined' ? DONE : read();
const listeners = new Set<() => void>();

function setTour(next: TourState): void {
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sin almacenamiento: dura lo que la pestaña.
  }
  for (const l of listeners) l();
}

export const beginTour = (projectId: string): void => setTour({ status: 'active', projectId, step: 'welcome' });
export const endTour = (): void => setTour(DONE);
export function goToStep(step: TourStep): void {
  if (state.status === 'active' && state.step !== step) setTour({ ...state, step });
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const useTour = (): TourState => useSyncExternalStore(subscribe, () => state, () => DONE);
