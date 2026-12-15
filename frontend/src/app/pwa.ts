import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

/**
 * Registro del service worker (solo en la build de producción). La aplicación se
 * actualiza sola cuando hay una versión nueva; los proyectos viven en IndexedDB y no
 * se ven afectados.
 */
let offlineReady = false;
const listeners = new Set<() => void>();

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  registerSW({
    immediate: true,
    onOfflineReady() {
      offlineReady = true;
      for (const l of listeners) l();
    },
    onRegisteredSW(_url, registration) {
      // Si ya controlaba la página en una visita anterior, el modo offline ya está listo.
      if (registration?.active && navigator.serviceWorker.controller) {
        offlineReady = true;
        for (const l of listeners) l();
      }
    },
  });
}

export function useOfflineReady(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => offlineReady,
  );
}
