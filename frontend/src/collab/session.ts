import type { Project } from '@elab/schema';
import * as Y from 'yjs';
import { resolveType } from '../app/catalog';
import { t } from '../app/i18n';
import { collabHref } from '../app/router';
import { appUrl } from '../app/share';
import { registerParts } from '../app/user-parts';
import { projects } from '../storage';
import { fixDuplicateRefs, isSeeded, readLibrary, readProject, writeProject } from './doc';
import { PeerLink } from './peer-link';
import { editorPort, MAX_NAME, setSession, type CollabStatus, type EditorPort, type LiveSession, type PeerPresence } from './registry';
import { decodeSignal, encodeSignal, type Signal } from './signal';

/** Tipos de mensaje entre los dos navegadores. */
const HELLO = 1;
const UPDATE = 2;
const PRESENCE = 3;
const BYE = 4;

const REMOTE = 'remoto';
const LOCAL = 'local';
const CONNECT_TIMEOUT_MS = 30_000;
const PRESENCE_MS = 50;
/** Con este atraso en la red no se mandan más posiciones del cursor. */
const MAX_BACKLOG = 64_000;
const MAX_SELECTED = 200;

const encoder = new TextEncoder();
const toBytes = (v: unknown): Uint8Array => encoder.encode(JSON.stringify(v));
const fromBytes = (data: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(data));

/** Presencia que llega de la otra persona, comprobada antes de usarla. */
export function parsePresence(v: unknown): PeerPresence | null {
  if (typeof v !== 'object' || v === null) return null;
  const { cursor, selected } = v as { cursor?: unknown; selected?: unknown };
  const c = (typeof cursor === 'object' && cursor !== null ? cursor : {}) as { x?: unknown; y?: unknown };
  const ok = typeof c.x === 'number' && typeof c.y === 'number' && Number.isFinite(c.x) && Number.isFinite(c.y);
  return {
    cursor: ok ? { x: c.x as number, y: c.y as number } : null,
    selected: Array.isArray(selected) ? selected.filter((s): s is string => typeof s === 'string').slice(0, MAX_SELECTED) : [],
  };
}

/** Une el editor abierto con el documento compartido, en los dos sentidos. */
export class Binding {
  readonly #doc: Y.Doc;
  readonly #port: EditorPort;
  readonly #host: boolean;
  readonly #unsubscribe: () => void;
  readonly #onTransaction: (tr: Y.Transaction) => void;
  #shadow: Project;
  #revision: number;
  #applying = false;

  constructor(doc: Y.Doc, port: EditorPort, host: boolean) {
    this.#doc = doc;
    this.#port = port;
    this.#host = host;
    this.#shadow = port.get();
    this.#revision = port.revision();
    if (isSeeded(doc)) this.#pull();
    else writeProject(doc, null, this.#shadow, LOCAL);
    this.#unsubscribe = port.subscribe(() => this.#push());
    this.#onTransaction = (tr) => {
      if (tr.origin !== REMOTE) return;
      if (this.#host) fixDuplicateRefs(doc, LOCAL);
      this.#pull();
    };
    doc.on('afterTransaction', this.#onTransaction);
  }

  dispose(): void {
    this.#unsubscribe();
    this.#doc.off('afterTransaction', this.#onTransaction);
  }

  #push(): void {
    if (this.#applying || this.#port.revision() === this.#revision) return;
    this.#revision = this.#port.revision();
    const next = this.#port.get();
    const before = this.#shadow;
    this.#shadow = next;
    writeProject(this.#doc, before, next, LOCAL);
    // Al recuperar una pieza borrada (deshacer) vuelven también los cables que el otro le puso.
    if (before.circuit !== next.circuit) this.#pull();
  }

  #pull(): void {
    registerParts(readLibrary(this.#doc));
    const target = readProject(this.#doc, this.#port.get(), resolveType);
    this.#applying = true;
    try {
      this.#port.applyRemote(target);
    } finally {
      this.#applying = false;
    }
    this.#shadow = this.#port.get();
    this.#revision = this.#port.revision();
  }
}

class Session implements LiveSession {
  readonly role: 'host' | 'guest';
  readonly #doc = new Y.Doc();
  readonly #link: PeerLink;
  readonly #name: string;
  readonly #room: string;
  readonly #listeners = new Set<() => void>();
  readonly #onFirstSync: ((doc: Y.Doc) => void) | null;
  readonly #onPageHide = () => this.stop();
  #status: CollabStatus = { state: 'connecting' };
  #presence: PeerPresence | null = null;
  #binding: Binding | null = null;
  #port: EditorPort | null = null;
  #peer = '';
  #timer: ReturnType<typeof setTimeout> | null = null;
  #presenceTimer: ReturnType<typeof setTimeout> | null = null;
  #pendingPresence: PeerPresence | null = null;
  #synced = false;

  constructor(role: 'host' | 'guest', options: { readonly name: string; readonly room: string; readonly peer: string; readonly stun: boolean; readonly onFirstSync?: (doc: Y.Doc) => void }) {
    this.role = role;
    this.#name = options.name.trim().slice(0, MAX_NAME);
    this.#room = options.room;
    this.#peer = options.peer;
    this.#onFirstSync = options.onFirstSync ?? null;
    this.#link = new PeerLink({ onOpen: () => this.#open(), onMessage: (type, data) => this.#message(type, data), onClose: () => this.#end('lost') }, { stun: options.stun });
    this.#doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE && this.#status.state === 'connected') this.#link.send(UPDATE, update);
    });
    window.addEventListener('pagehide', this.#onPageHide);
  }

  status = (): CollabStatus => this.#status;
  presence = (): PeerPresence | null => this.#presence;
  subscribe = (l: () => void): (() => void) => {
    this.#listeners.add(l);
    return () => this.#listeners.delete(l);
  };

  attach(port: EditorPort): void {
    if (this.#port === port || this.#status.state === 'ended') return;
    this.#binding?.dispose();
    this.#port = port;
    this.#binding = new Binding(this.#doc, port, this.role === 'host');
  }

  async invite(project: string): Promise<void> {
    const sdp = await this.#link.invite();
    const code = await encodeSignal({ kind: 'invite', sdp, from: this.#name, project, room: this.#room });
    this.#set({ state: 'invited', link: appUrl(collabHref(code)) });
  }

  async answer(invite: Signal): Promise<string> {
    const sdp = await this.#link.answer(invite.sdp);
    return encodeSignal({ kind: 'answer', sdp, from: this.#name, project: '', room: this.#room });
  }

  async accept(code: string): Promise<void> {
    const signal = await decodeSignal(code, 'answer');
    if (signal.room !== this.#room) throw new Error(t('Ese código responde a otra invitación. Envía a la otra persona el enlace que ves ahora.'));
    try {
      await this.#link.accept(signal.sdp);
    } catch {
      throw new Error(t('El código está incompleto o dañado. Cópialo entero e inténtalo de nuevo.'));
    }
    this.#peer = signal.from;
    this.#set({ state: 'connecting' });
    this.#timer = setTimeout(() => this.#end('failed'), CONNECT_TIMEOUT_MS);
  }

  sendPresence(presence: PeerPresence): void {
    if (this.#status.state !== 'connected') return;
    this.#pendingPresence = presence;
    this.#presenceTimer ??= setTimeout(() => {
      this.#presenceTimer = null;
      if (this.#pendingPresence && this.#link.backlog < MAX_BACKLOG) this.#link.send(PRESENCE, toBytes(this.#pendingPresence));
      this.#pendingPresence = null;
    }, PRESENCE_MS);
  }

  stop(): void {
    if (this.#status.state === 'ended') return;
    this.#link.send(BYE, new Uint8Array());
    this.#end('stopped');
  }

  #open(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#link.send(HELLO, toBytes({ name: this.#name }));
    this.#set({ state: 'connected', peer: this.#peer });
    if (this.role === 'host') this.#link.send(UPDATE, Y.encodeStateAsUpdate(this.#doc));
  }

  #message(type: number, data: Uint8Array): void {
    if (this.#status.state === 'ended') return;
    if (type === HELLO) {
      const name = (fromBytes(data) as { name?: unknown } | null)?.name;
      if (typeof name === 'string') this.#peer = name.slice(0, MAX_NAME);
      this.#set({ state: 'connected', peer: this.#peer });
    } else if (type === UPDATE) {
      Y.applyUpdate(this.#doc, data, REMOTE);
      if (!this.#synced && isSeeded(this.#doc)) {
        this.#synced = true;
        this.#onFirstSync?.(this.#doc);
      }
    } else if (type === PRESENCE) {
      this.#presence = parsePresence(fromBytes(data));
      this.#emit();
    } else if (type === BYE) this.#end('left');
  }

  #end(reason: Extract<CollabStatus, { state: 'ended' }>['reason']): void {
    if (this.#status.state === 'ended') return;
    if (this.#timer) clearTimeout(this.#timer);
    if (this.#presenceTimer) clearTimeout(this.#presenceTimer);
    window.removeEventListener('pagehide', this.#onPageHide);
    this.#binding?.dispose();
    this.#binding = null;
    this.#presence = null;
    this.#set({ state: 'ended', reason, peer: this.#peer });
    // El último mensaje (la despedida) necesita un momento para salir.
    setTimeout(() => {
      this.#link.close();
      this.#doc.destroy();
    }, 200);
  }

  #set(status: CollabStatus): void {
    this.#status = status;
    this.#emit();
  }

  #emit(): void {
    for (const l of [...this.#listeners]) l();
  }
}

export interface PeerOptions {
  readonly name: string;
  /** Usar STUN público para poder conectar fuera de la misma red. */
  readonly stun: boolean;
}

/** Quien invita: crea la sesión de un proyecto abierto y su enlace de invitación. */
export async function startSession(projectId: string, options: PeerOptions): Promise<void> {
  const port = editorPort(projectId);
  if (!port) throw new Error(t('Abre el proyecto antes de invitar a alguien.'));
  const session = new Session('host', { ...options, room: globalThis.crypto.randomUUID(), peer: '' });
  setSession(projectId, session);
  try {
    await session.invite(port.get().name);
  } catch (e) {
    setSession(projectId, null);
    throw e;
  }
}

export interface JoinHandle {
  /** Código que hay que devolver a quien invitó. */
  readonly answer: string;
  /** Se resuelve con el id de la copia local del proyecto cuando la conexión funciona. */
  readonly ready: Promise<string>;
  readonly cancel: () => void;
}

/**
 * Quien se une: prepara la respuesta y espera. Al conectar se guarda una copia propia del
 * proyecto, que se queda en este navegador cuando termina la sesión.
 */
export async function joinSession(invite: Signal, options: PeerOptions): Promise<JoinHandle> {
  let resolveReady: (id: string) => void = () => undefined;
  let rejectReady: (e: unknown) => void = () => undefined;
  const ready = new Promise<string>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // Cancelar antes de que alguien espere el resultado no es un error sin atender.
  ready.catch(() => undefined);

  const session: Session = new Session('guest', {
    ...options,
    room: invite.room,
    peer: invite.from,
    onFirstSync: (doc) => {
      saveCopy(doc)
        .then((id) => {
          setSession(id, session);
          resolveReady(id);
        })
        .catch(rejectReady);
    },
  });
  try {
    return { answer: await session.answer(invite), ready, cancel: () => session.stop() };
  } catch {
    session.stop();
    throw new Error(t('El navegador no pudo usar la invitación. Pide una nueva.'));
  }
}

async function saveCopy(doc: Y.Doc): Promise<string> {
  const now = new Date().toISOString();
  const empty: Project = { id: 'nuevo', name: t('Proyecto compartido'), kind: 'analog', circuit: { components: [], wires: [], junctions: [], labels: [] }, simulation: { analysis: 'op' }, createdAt: now, updatedAt: now };
  registerParts(readLibrary(doc));
  const project = readProject(doc, empty, resolveType);
  const library = readLibrary(doc);
  return (await projects().createFrom(library.length > 0 ? { ...project, library } : project)).id;
}
