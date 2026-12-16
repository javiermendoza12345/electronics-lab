import { useSyncExternalStore } from 'react';

/**
 * Tema de la interfaz: claro, oscuro o el del sistema. La preferencia se guarda en este
 * navegador y se aplica con la clase `dark` en <html>; los colores salen de variables CSS
 * (ver styles/index.css), así que no hace falta ningún estilo en línea.
 */
export type ThemePreference = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'elab.theme';
const listeners = new Set<() => void>();

export function parsePreference(value: string | null | undefined): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference === 'system') return systemDark ? 'dark' : 'light';
  return preference;
}

/** Siguiente opción del botón de tema: claro → oscuro → sistema → claro. */
export function nextPreference(preference: ThemePreference): ThemePreference {
  if (preference === 'light') return 'dark';
  if (preference === 'dark') return 'system';
  return 'light';
}

function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'system';
  }
}

const media = typeof window === 'undefined' ? null : window.matchMedia('(prefers-color-scheme: dark)');
let preference: ThemePreference = typeof window === 'undefined' ? 'system' : readPreference();

function current(): Theme {
  return resolveTheme(preference, media?.matches ?? false);
}

function apply(): void {
  const theme = current();
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b1120' : '#1d4ed8');
  for (const l of listeners) l();
}

/** Aplica el tema guardado y sigue los cambios del sistema. Se llama una vez al arrancar. */
export function initTheme(): void {
  apply();
  media?.addEventListener('change', apply);
}

export function setThemePreference(next: ThemePreference): void {
  preference = next;
  try {
    if (next === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Sin almacenamiento (modo privado estricto): el tema dura lo que la pestaña.
  }
  apply();
}

const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, () => preference, () => 'system');
}

/** Tema efectivo (claro u oscuro), para lo que se dibuja en <canvas>. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, current, () => 'light');
}
