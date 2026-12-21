import type { Project } from '@elab/schema';
import { useCallback, useSyncExternalStore } from 'react';
import { t } from '../app/i18n';

/**
 * Punto de encuentro entre los editores abiertos y las sesiones de colaboración. Es ligero
 * a propósito: el editor lo carga siempre, mientras que Yjs y la conexión (session.ts) solo
 * se descargan al invitar a alguien o al unirse.
 */

/** Lo que una sesión necesita de un editor abierto. */
export interface EditorPort {
  readonly get: () => Project;
  /** Sube con cada cambio del documento (no con el zoom o la selección). */
  readonly revision: () => number;
  readonly subscribe: (listener: () => void) => () => void;
  readonly applyRemote: (target: Project) => void;
}

/** Dónde está la otra persona: cursor en unidades de rejilla y piezas seleccionadas. */
export interface PeerPresence {
  readonly cursor: { readonly x: number; readonly y: number } | null;
  readonly selected: readonly string[];
}

export type CollabStatus =
  /** Enlace de invitación creado; falta la respuesta de la otra persona. */
  | { readonly state: 'invited'; readonly link: string }
  | { readonly state: 'connecting' }
  | { readonly state: 'connected'; readonly peer: string }
  | { readonly state: 'ended'; readonly reason: 'left' | 'lost' | 'failed' | 'stopped'; readonly peer: string };

export interface LiveSession {
  readonly role: 'host' | 'guest';
  readonly status: () => CollabStatus;
  readonly presence: () => PeerPresence | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly attach: (port: EditorPort) => void;
  readonly sendPresence: (presence: PeerPresence) => void;
  /** Solo quien invita: pega el código de respuesta. Lanza un error legible si no vale. */
  readonly accept: (code: string) => Promise<void>;
  readonly stop: () => void;
}

const ports = new Map<string, EditorPort>();
const sessions = new Map<string, LiveSession>();
const listeners = new Set<() => void>();
const notify = (): void => {
  for (const l of [...listeners]) l();
};
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** El editor de un proyecto se ofrece para colaborar mientras está abierto. */
export function registerEditor(projectId: string, port: EditorPort): () => void {
  ports.set(projectId, port);
  sessions.get(projectId)?.attach(port);
  return () => {
    if (ports.get(projectId) === port) ports.delete(projectId);
    // React puede desmontar y volver a montar el editor en el acto; si no vuelve, se cerró.
    setTimeout(() => {
      if (!ports.has(projectId)) sessions.get(projectId)?.stop();
    }, 0);
  };
}

export const editorPort = (projectId: string): EditorPort | undefined => ports.get(projectId);

export function setSession(projectId: string, session: LiveSession | null): void {
  sessions.get(projectId)?.stop();
  if (session) {
    sessions.set(projectId, session);
    const port = ports.get(projectId);
    if (port) session.attach(port);
  } else sessions.delete(projectId);
  notify();
}

/** Termina todas las sesiones abiertas (por ejemplo, al empezar un examen sin ayudas). */
export function stopSessions(): void {
  for (const s of sessions.values()) s.stop();
}

export const useSession = (projectId: string): LiveSession | null => useSyncExternalStore(subscribe, () => sessions.get(projectId) ?? null);

const nothing = (): (() => void) => () => undefined;

export function useCollabStatus(session: LiveSession | null): CollabStatus | null {
  return useSyncExternalStore(
    useCallback((l: () => void) => session?.subscribe(l) ?? nothing(), [session]),
    () => session?.status() ?? null,
  );
}

export function usePeerPresence(session: LiveSession | null): PeerPresence | null {
  return useSyncExternalStore(
    useCallback((l: () => void) => session?.subscribe(l) ?? nothing(), [session]),
    () => session?.presence() ?? null,
  );
}

const NAME_KEY = 'elab.collab.name';
export const MAX_NAME = 40;

/** Nombre con el que me ve la otra persona; se recuerda en este navegador. */
export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY)?.slice(0, MAX_NAME) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.slice(0, MAX_NAME));
  } catch {
    // Sin almacenamiento, el nombre dura lo que la sesión.
  }
}

/** Nombre de la otra persona, o cómo llamarla si no lo puso. */
export const peerLabel = (name: string): string => name.trim() || t('la otra persona');
