import type { ProjectKind } from '@elab/schema';

/**
 * Aviso de que un proyecto cambió en el almacenamiento. `origin` identifica a quien lo
 * escribió (cada editor abierto tiene el suyo) para que nadie reaccione a sus propios
 * guardados.
 */
export type ProjectChange =
  | { readonly type: 'saved'; readonly id: string; readonly name: string; readonly kind: ProjectKind; readonly updatedAt: string; readonly origin?: string }
  | { readonly type: 'removed'; readonly id: string };

export type ProjectChangeListener = (change: ProjectChange) => void;

export const PROJECT_CHANNEL = 'elab-projects';

/**
 * Avisos de cambios en los proyectos, dentro de esta pestaña y entre todas las pestañas
 * y ventanas de la aplicación abiertas en el navegador (BroadcastChannel).
 */
export class ProjectEvents {
  readonly #listeners = new Set<ProjectChangeListener>();
  readonly #channel: BroadcastChannel | null;

  constructor(channelName: string | null = PROJECT_CHANNEL) {
    this.#channel = channelName !== null && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;
    if (this.#channel) {
      this.#channel.addEventListener('message', (e: MessageEvent<unknown>) => {
        // BroadcastChannel solo une pestañas del mismo origen; se comprueba igualmente.
        if (!sameOrigin(e.origin)) return;
        const change = asChange(e.data);
        if (change) this.#dispatch(change);
      });
    }
  }

  emit(change: ProjectChange): void {
    this.#dispatch(change);
    this.#channel?.postMessage(change);
  }

  subscribe(listener: ProjectChangeListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  close(): void {
    this.#channel?.close();
    this.#listeners.clear();
  }

  #dispatch(change: ProjectChange): void {
    for (const l of [...this.#listeners]) l(change);
  }
}

/** Origen del mensaje: el de esta aplicación (en Node, sin `location`, no hay otro). */
export function sameOrigin(origin: string): boolean {
  const own = typeof location === 'undefined' ? null : location.origin;
  return own === null || origin === '' || origin === own;
}

const KINDS: ReadonlySet<ProjectKind> = new Set(['analog', 'digital', 'arduino', 'plc', 'mixed']);

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300;

/** Los mensajes de otras pestañas se comprueban antes de usarlos. */
export function asChange(data: unknown): ProjectChange | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  if (!isText(d['id'])) return null;
  if (d['type'] === 'removed') return { type: 'removed', id: d['id'] };
  if (d['type'] !== 'saved' || !isText(d['updatedAt']) || typeof d['name'] !== 'string' || !KINDS.has(d['kind'] as ProjectKind)) return null;
  return {
    type: 'saved',
    id: d['id'],
    name: d['name'],
    kind: d['kind'] as ProjectKind,
    updatedAt: d['updatedAt'],
    ...(isText(d['origin']) ? { origin: d['origin'] } : {}),
  };
}
