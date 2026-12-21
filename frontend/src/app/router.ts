import { useSyncExternalStore } from 'react';

/** Rutas de la aplicación. Se usa el hash para funcionar en cualquier hosting estático. */
export type Route =
  | { readonly page: 'dashboard' }
  | { readonly page: 'editor'; readonly projectId: string }
  | { readonly page: 'academy' }
  | { readonly page: 'tutorial'; readonly tutorialId: string }
  | { readonly page: 'practice' }
  | { readonly page: 'practice-detail'; readonly practiceId: string }
  | { readonly page: 'shared'; readonly payload: string }
  | { readonly page: 'calculators' }
  | { readonly page: 'challenge'; readonly challengeId: string }
  | { readonly page: 'teacher' }
  | { readonly page: 'task'; readonly payload: string }
  | { readonly page: 'submission'; readonly payload: string }
  | { readonly page: 'join'; readonly payload: string }
  | { readonly page: 'gallery' }
  | { readonly page: 'gallery-share'; readonly projectId: string | null }
  | { readonly page: 'collection'; readonly payload: string };

const EDITOR = /^#\/proyecto\/([A-Za-z0-9_-]{1,64})$/;
const TUTORIAL = /^#\/academia\/([a-z0-9-]{1,64})$/;
const PRACTICE = /^#\/practicas\/([a-z0-9-]{1,64})$/;
const CHALLENGE = /^#\/retos\/([a-z0-9-]{1,64})$/;
/** Proyecto compartido: el archivo comprimido en base64url (ver app/share.ts). */
const SHARED = /^#\/compartir\/([A-Za-z0-9_-]+)$/;
/** Tarea del modo profesor y entrega del alumno (ver modules/teacher/task.ts). */
const TASK = /^#\/tarea\/([A-Za-z0-9_-]+)$/;
const SUBMISSION = /^#\/entrega\/([A-Za-z0-9_-]+)$/;
/** Invitación para editar a la vez (ver collab/signal.ts). */
const JOIN = /^#\/colaborar\/([A-Za-z0-9_-]+)$/;
/** Colección de circuitos en un enlace, y la página para crearla desde un proyecto. */
const COLLECTION = /^#\/galeria\/ver\/([A-Za-z0-9_-]+)$/;
const GALLERY_SHARE = /^#\/galeria\/publicar(?:\/([A-Za-z0-9_-]{1,64}))?$/;

export function parseRoute(hash: string): Route {
  const id = EDITOR.exec(hash)?.[1];
  if (id) return { page: 'editor', projectId: id };
  const tutorial = TUTORIAL.exec(hash)?.[1];
  if (tutorial) return { page: 'tutorial', tutorialId: tutorial };
  const practice = PRACTICE.exec(hash)?.[1];
  if (practice) return { page: 'practice-detail', practiceId: practice };
  const challenge = CHALLENGE.exec(hash)?.[1];
  if (challenge) return { page: 'challenge', challengeId: challenge };
  const payload = SHARED.exec(hash)?.[1];
  if (payload) return { page: 'shared', payload };
  const task = TASK.exec(hash)?.[1];
  if (task) return { page: 'task', payload: task };
  const submission = SUBMISSION.exec(hash)?.[1];
  if (submission) return { page: 'submission', payload: submission };
  const join = JOIN.exec(hash)?.[1];
  if (join) return { page: 'join', payload: join };
  const collection = COLLECTION.exec(hash)?.[1];
  if (collection) return { page: 'collection', payload: collection };
  const share = GALLERY_SHARE.exec(hash);
  if (share) return { page: 'gallery-share', projectId: share[1] ?? null };
  if (hash === '#/galeria') return { page: 'gallery' };
  if (hash === '#/profesor') return { page: 'teacher' };
  if (hash === '#/academia') return { page: 'academy' };
  if (hash === '#/practicas') return { page: 'practice' };
  if (hash === '#/calculadoras') return { page: 'calculators' };
  return { page: 'dashboard' };
}

export const editorHref = (projectId: string): string => `#/proyecto/${projectId}`;
export const academyHref = '#/academia';
export const tutorialHref = (tutorialId: string): string => `#/academia/${tutorialId}`;
export const practicesHref = '#/practicas';
export const practiceHref = (practiceId: string): string => `#/practicas/${practiceId}`;
export const dashboardHref = '#/';
export const calculatorsHref = '#/calculadoras';
export const teacherHref = '#/profesor';
export const taskHref = (payload: string): string => `#/tarea/${payload}`;
export const submissionHref = (payload: string): string => `#/entrega/${payload}`;
export const challengeHref = (challengeId: string): string => `#/retos/${challengeId}`;

export const collabHref = (payload: string): string => `#/colaborar/${payload}`;
export const galleryHref = '#/galeria';
export const galleryShareHref = (projectId?: string): string => (projectId ? `#/galeria/publicar/${projectId}` : '#/galeria/publicar');
export const collectionHref = (payload: string): string => `#/galeria/ver/${payload}`;

export function navigate(href: string): void {
  window.location.hash = href;
}

/** Navega sin dejar la ruta actual en el historial (el botón Atrás no vuelve a ella). */
export function replaceRoute(href: string): void {
  window.location.replace(href);
}

const subscribe = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
