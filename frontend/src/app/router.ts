import { useSyncExternalStore } from 'react';

/** Rutas de la aplicación. Se usa el hash para funcionar en cualquier hosting estático. */
export type Route =
  | { readonly page: 'dashboard' }
  | { readonly page: 'editor'; readonly projectId: string }
  | { readonly page: 'academy' }
  | { readonly page: 'tutorial'; readonly tutorialId: string };

const EDITOR = /^#\/proyecto\/([A-Za-z0-9_-]{1,64})$/;
const TUTORIAL = /^#\/academia\/([a-z0-9-]{1,64})$/;

export function parseRoute(hash: string): Route {
  const id = EDITOR.exec(hash)?.[1];
  if (id) return { page: 'editor', projectId: id };
  const tutorial = TUTORIAL.exec(hash)?.[1];
  if (tutorial) return { page: 'tutorial', tutorialId: tutorial };
  if (hash === '#/academia') return { page: 'academy' };
  return { page: 'dashboard' };
}

export const editorHref = (projectId: string): string => `#/proyecto/${projectId}`;
export const academyHref = '#/academia';
export const tutorialHref = (tutorialId: string): string => `#/academia/${tutorialId}`;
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
