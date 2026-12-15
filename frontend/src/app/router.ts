import { useSyncExternalStore } from 'react';

/** Rutas de la aplicación. Se usa el hash para funcionar en cualquier hosting estático. */
export type Route = { readonly page: 'dashboard' } | { readonly page: 'editor'; readonly projectId: string };

const EDITOR = /^#\/proyecto\/([A-Za-z0-9_-]{1,64})$/;

export function parseRoute(hash: string): Route {
  const id = EDITOR.exec(hash)?.[1];
  return id ? { page: 'editor', projectId: id } : { page: 'dashboard' };
}

export const editorHref = (projectId: string): string => `#/proyecto/${projectId}`;
export const dashboardHref = '#/';

export function navigate(href: string): void {
  window.location.hash = href;
}

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
