import { useSyncExternalStore } from 'react';

/** Proyecto abierto en una pestaña del área de trabajo. */
export interface OpenTab {
  readonly id: string;
  /** Nombre conocido (se actualiza al abrirlo y al renombrarlo); vacío si aún no se sabe. */
  readonly name: string;
  readonly plc: boolean;
}

/** Máximo de pestañas: más allá se cierra la más antigua sin uso. */
export const MAX_TABS = 12;
export const TABS_KEY = 'elab.tabs';

let tabs: readonly OpenTab[] = [];
/** Orden de uso, el más reciente al final (para cerrar el más antiguo al pasar del máximo). */
let used: readonly string[] = [];
const listeners = new Set<() => void>();

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Lee la lista guardada: primero la de esta pestaña del navegador, si no la última usada. */
export function readStoredTabs(session: Pick<Storage, 'getItem'> | null, local: Pick<Storage, 'getItem'> | null): OpenTab[] {
  for (const storage of [session, local]) {
    try {
      const raw = storage?.getItem(TABS_KEY);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const seen = new Set<string>();
      const out: OpenTab[] = [];
      for (const t of parsed as unknown[]) {
        if (typeof t !== 'object' || t === null) continue;
        const { id, name, plc } = t as Record<string, unknown>;
        if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) continue;
        seen.add(id);
        out.push({ id, name: typeof name === 'string' ? name.slice(0, 200) : '', plc: plc === true });
      }
      return out.slice(0, MAX_TABS);
    } catch {
      // Almacenamiento bloqueado o dato dañado: se empieza sin pestañas.
    }
  }
  return [];
}

function storages(): { session: Storage | null; local: Storage | null } {
  try {
    return { session: window.sessionStorage, local: window.localStorage };
  } catch {
    return { session: null, local: null };
  }
}

function persist(): void {
  const text = JSON.stringify(tabs);
  const { session, local } = storages();
  for (const s of [session, local]) {
    try {
      s?.setItem(TABS_KEY, text);
    } catch {
      // Sin almacenamiento las pestañas no sobreviven a una recarga; no es grave.
    }
  }
}

function set(next: readonly OpenTab[]): void {
  tabs = next;
  used = used.filter((id) => next.some((t) => t.id === id));
  persist();
  for (const l of [...listeners]) l();
}

/** Recupera las pestañas de la última sesión (al arrancar la aplicación). */
export function restoreTabs(): void {
  const { session, local } = storages();
  tabs = readStoredTabs(session, local);
  used = tabs.map((t) => t.id);
  for (const l of [...listeners]) l();
}

export const getTabs = (): readonly OpenTab[] => tabs;

/** La pestaña usada más recientemente (para volver al editor desde otras páginas). */
export const lastUsedTab = (): string | null => used.at(-1) ?? tabs.at(-1)?.id ?? null;

/** Abre (o trae al frente) un proyecto. Devuelve el id de la pestaña que se cerró por exceso, si alguna. */
export function openTab(id: string, info: Partial<Omit<OpenTab, 'id'>> = {}): string | null {
  used = [...used.filter((u) => u !== id), id];
  const existing = tabs.find((t) => t.id === id);
  if (existing) {
    if ((info.name !== undefined && info.name !== existing.name) || (info.plc !== undefined && info.plc !== existing.plc)) updateTab(id, info);
    return null;
  }
  let next = [...tabs, { id, name: info.name ?? '', plc: info.plc ?? false }];
  let evicted: string | null = null;
  if (next.length > MAX_TABS) {
    evicted = used.find((u) => u !== id) ?? null;
    next = next.filter((t) => t.id !== evicted);
  }
  set(next);
  return evicted;
}

export function updateTab(id: string, info: Partial<Omit<OpenTab, 'id'>>): void {
  const i = tabs.findIndex((t) => t.id === id);
  const current = tabs[i];
  if (!current) return;
  const next: OpenTab = { ...current, ...info };
  if (next.name === current.name && next.plc === current.plc) return;
  set(tabs.map((t) => (t.id === id ? next : t)));
}

/**
 * Cierra una pestaña. Devuelve la que debe quedar activa si se cerró la activa: la
 * vecina de la derecha, o la de la izquierda si era la última; null si no queda ninguna.
 */
export function closeTab(id: string): string | null {
  const i = tabs.findIndex((t) => t.id === id);
  if (i < 0) return null;
  const next = tabs.filter((t) => t.id !== id);
  set(next);
  return (next[i] ?? next[i - 1])?.id ?? null;
}

/** Quita pestañas de proyectos que ya no existen. */
export function retainTabs(exists: (id: string) => boolean): void {
  const next = tabs.filter((t) => exists(t.id));
  if (next.length !== tabs.length) set(next);
}

/** Mueve una pestaña a la posición de otra (arrastrar y soltar). */
export function moveTab(id: string, to: number): void {
  const from = tabs.findIndex((t) => t.id === id);
  if (from < 0) return;
  const target = Math.max(0, Math.min(tabs.length - 1, to));
  if (target === from) return;
  const next = [...tabs];
  const [tab] = next.splice(from, 1);
  if (tab) next.splice(target, 0, tab);
  set(next);
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useTabs(): readonly OpenTab[] {
  return useSyncExternalStore(subscribe, getTabs);
}
