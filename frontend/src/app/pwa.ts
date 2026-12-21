import { useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { registerSW } from 'virtual:pwa-register';

/**
 * Registro del service worker (solo en la build de producción).
 *
 * La primera instalación toma el control de la pestaña enseguida (clientsClaim), así que
 * la aplicación funciona sin conexión desde la primera visita. Una versión nueva, en
 * cambio, espera: recargar sola la página podría cortar una simulación en marcha o un
 * cambio que aún no se ha guardado. Se avisa y la persona decide cuándo actualizar.
 */
export interface PwaState {
  /** El shell, los Workers y los motores están en caché: abre sin conexión. */
  readonly offlineReady: boolean;
  /** Hay una versión nueva descargada que espera a que se acepte. */
  readonly needRefresh: boolean;
}

let state: PwaState = { offlineReady: false, needRefresh: false };
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;
let swRegistration: ServiceWorkerRegistration | undefined;
const listeners = new Set<() => void>();

function set(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function registerServiceWorker(): void {
  // En la versión de escritorio todo está en el disco: no hace falta (ni funciona) el service worker.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || isTauri()) return;
  applyUpdate = registerSW({
    immediate: true,
    onOfflineReady: () => set({ offlineReady: true }),
    onNeedRefresh: () => set({ needRefresh: true }),
    onRegisteredSW(_url, registration) {
      // Si ya controlaba la página en una visita anterior, el modo offline ya está listo.
      if (registration?.active && navigator.serviceWorker.controller) set({ offlineReady: true });
      // Una pestaña que pasa días abierta también se entera de las versiones nuevas.
      swRegistration = registration;
      if (registration) {
        setInterval(() => {
          if (navigator.onLine) void registration.update().catch(() => undefined);
        }, UPDATE_CHECK_MS);
      }
    },
  });
}

const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Busca ya una versión nueva, sin esperar a la comprobación periódica. Se usa al abrir un
 * proyecto con piezas que esta versión no conoce: casi siempre viene de una versión más
 * nueva, y así aparece enseguida el aviso «Actualizar ahora».
 */
export function checkForUpdate(): void {
  if (navigator.onLine) void swRegistration?.update().catch(() => undefined);
}

/**
 * Activa la versión nueva y recarga la página. La recarga se hace aquí, al cambiar el
 * service worker que controla la página: el de vite-plugin-pwa solo recarga si workbox
 * marca el cambio como actualización propia, y no lo hace cuando la versión nueva la
 * encontró el navegador por su cuenta (una pestaña abierta mucho tiempo).
 */
export async function updateApp(): Promise<void> {
  let reloading = false;
  navigator.serviceWorker.addEventListener(
    'controllerchange',
    () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    },
    { once: true },
  );
  await applyUpdate?.(true);
}

/** Deja la versión nueva para la próxima vez que se abra la aplicación. */
export function dismissUpdate(): void {
  set({ needRefresh: false });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function usePwaState(): PwaState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useOfflineReady(): boolean {
  return usePwaState().offlineReady;
}
