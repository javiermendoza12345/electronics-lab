import { useSyncExternalStore } from 'react';
import { lang } from './i18n';

/** Lo sustituye Vite al compilar (frontend/build/releases.ts). */
declare const __RELEASES__: readonly Release[];

/** Novedades de una versión. Cada mejora escribe las suyas en `releases/<tema>.json`. */
export interface Release {
  readonly version: string;
  /** AAAA-MM-DD */
  readonly date: string;
  readonly changes: readonly { readonly es: string; readonly en: string }[];
}

/** La más nueva primero. */
export const RELEASES: readonly Release[] = __RELEASES__;

/** Versión de esta aplicación (la misma en la web y en el escritorio). */
export const APP_VERSION: string = RELEASES[0]?.version ?? '';

/** Negativo si `a` es anterior a `b`, 0 si son iguales. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) {
    const d = (x?.[i] ?? 0) - (y?.[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const releasesAfter = (list: readonly Release[], version: string): Release[] => list.filter((r) => compareVersions(r.version, version) > 0);

const isText = (v: unknown): v is string => typeof v === 'string';

/** Lee las novedades que llegan con una actualización; descarta lo que no tenga la forma esperada. */
export function parseReleases(value: unknown): Release[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).filter((r): r is Release => {
    const { version, date, changes } = (r ?? {}) as Partial<Record<keyof Release, unknown>>;
    return isText(version) && isText(date) && Array.isArray(changes) && (changes as unknown[]).every((c) => isText((c as { es?: unknown } | null)?.es) && isText((c as { en?: unknown } | null)?.en));
  });
}

export const changeText = (change: Release['changes'][number]): string => change[lang];

const SEEN_KEY = 'elab.seenVersion';
const listeners = new Set<() => void>();

/**
 * ¿Se actualizó la aplicación desde la última vez que se miraron las novedades? En la
 * primera visita no: todo es nuevo.
 */
function readNews(): boolean {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === null) localStorage.setItem(SEEN_KEY, APP_VERSION);
    return seen !== null && compareVersions(seen, APP_VERSION) < 0;
  } catch {
    return false;
  }
}
let news = typeof window === 'undefined' ? false : readNews();

export function markNewsSeen(): void {
  news = false;
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {
    // Sin almacenamiento no se puede recordar.
  }
  for (const l of listeners) l();
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export const useHasNews = (): boolean => useSyncExternalStore(subscribe, () => news);
