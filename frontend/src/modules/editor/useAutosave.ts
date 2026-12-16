import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsActiveTab } from '../../app/active-tab';
import { projectEvents, projects, type ProjectChange } from '../../storage';
import type { Project } from '@elab/schema';
import type { StoreApi } from 'zustand/vanilla';

/**
 * Estado del guardado. `conflict`: el proyecto cambió (o se eliminó) en otra pestaña o
 * ventana del navegador; el guardado se detiene hasta que la persona elija qué versión
 * conservar, para que ninguna de las dos pise a la otra sin avisar.
 */
export type SaveStatus =
  | { readonly state: 'saved' | 'pending' | 'saving' }
  | { readonly state: 'error'; readonly message: string }
  | { readonly state: 'conflict'; readonly reason: 'changed' | 'removed'; readonly unsaved: boolean };

export interface AutosaveOptions {
  /** Otra pestaña solo cambió el nombre: se adopta sin molestar. */
  readonly onRename: (name: string) => void;
}

export interface Autosave {
  readonly status: SaveStatus;
  readonly flush: () => Promise<void>;
  /** Resuelve un conflicto guardando la versión de esta pestaña encima de la otra. */
  readonly keepMine: () => Promise<void>;
}

const DELAY_MS = 600;

let originCounter = 0;
const newOrigin = (): string => `${globalThis.crypto.randomUUID()}-${++originCounter}`;

/**
 * Huella del contenido de un proyecto sin el nombre ni la fecha, con las claves ordenadas:
 * dos versiones con la misma huella solo se diferencian en el nombre.
 */
export function contentKey(project: Project): string {
  const rest: Partial<Project> = { ...project };
  delete rest.name;
  delete rest.updatedAt;
  return JSON.stringify(rest, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  });
}

/**
 * Guarda el proyecto en IndexedDB poco después de cada cambio, y de inmediato al salir
 * del editor o al ocultar la pestaña. Las escrituras se encadenan para no solaparse.
 *
 * Cada guardado comprueba que nadie haya guardado otra versión entretanto (otra pestaña
 * del navegador con el mismo proyecto). Los avisos de otras pestañas llegan por
 * BroadcastChannel: si solo cambió el nombre se adopta; si cambió el contenido se pide
 * a la persona que elija.
 */
export function useAutosave<S extends { readonly revision: number }>(store: StoreApi<S>, toProject: (state: S) => Project, options: AutosaveOptions): Autosave {
  const [status, setStatus] = useState<SaveStatus>({ state: 'saved' });
  const savedRevision = useRef(store.getState().revision);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [initial] = useState(() => toProject(store.getState()));
  const [origin] = useState(newOrigin);
  const projectId = initial.id;
  /** Versión del almacén sobre la que se está editando, y su contenido. */
  const base = useRef(initial.updatedAt);
  const baseKey = useRef<string | null>(null);
  const blocked = useRef(false);
  const rename = useRef(options.onRename);
  useEffect(() => {
    rename.current = options.onRename;
  });

  const unsaved = () => store.getState().revision !== savedRevision.current;
  const block = (reason: 'changed' | 'removed') => {
    blocked.current = true;
    if (timer.current) clearTimeout(timer.current);
    setStatus({ state: 'conflict', reason, unsaved: unsaved() });
  };

  const save = useCallback(
    (force: boolean): Promise<void> => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      chain.current = chain.current.then(async () => {
        if (blocked.current && !force) return;
        const state = store.getState();
        if (state.revision === savedRevision.current && !force) return;
        const revision = state.revision;
        const project = toProject(state);
        setStatus({ state: 'saving' });
        try {
          const outcome = await projects().saveChecked(project, { base: base.current, origin, force });
          if (!outcome.ok) {
            block(outcome.reason === 'missing' ? 'removed' : 'changed');
            return;
          }
          blocked.current = false;
          base.current = outcome.project.updatedAt;
          baseKey.current = contentKey(project);
          savedRevision.current = revision;
          setStatus(store.getState().revision === revision ? { state: 'saved' } : { state: 'pending' });
        } catch (e) {
          setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
        }
      });
      return chain.current;
    },
    // block y unsaved solo leen refs y el store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, toProject, origin],
  );
  const flush = useCallback(() => save(false), [save]);
  const keepMine = useCallback(() => save(true), [save]);

  // Avisos de otras pestañas (y del panel de proyectos de esta) sobre el mismo proyecto.
  useEffect(() => {
    const onChange = (change: ProjectChange) => {
      if (change.id !== projectId) return;
      if (change.type === 'removed') {
        block('removed');
        return;
      }
      if (change.origin === origin || change.updatedAt === base.current) return;
      chain.current = chain.current.then(async () => {
        if (change.updatedAt <= base.current) return; // ya superado por un guardado nuestro
        const loaded = await projects().load(projectId);
        if (!loaded.ok) {
          block('removed');
          return;
        }
        baseKey.current ??= contentKey(initial);
        if (contentKey(loaded.project) === baseKey.current) {
          base.current = loaded.project.updatedAt;
          if (loaded.project.name !== toProject(store.getState()).name) rename.current(loaded.project.name);
          return;
        }
        block('changed');
      });
    };
    return projectEvents().subscribe(onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, initial, origin, store, toProject]);

  // Al pasar a otra pestaña del editor se guarda en el acto, sin esperar al retardo.
  const active = useIsActiveTab();
  useEffect(() => {
    if (!active) void flush();
  }, [active, flush]);

  useEffect(() => {
    const unsubscribe = store.subscribe((s, prev) => {
      if (s.revision === prev.revision) return;
      if (blocked.current) {
        setStatus((prev) => (prev.state === 'conflict' ? { ...prev, unsaved: true } : prev));
        return;
      }
      setStatus({ state: 'pending' });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), DELAY_MS);
    });
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      void flush();
    };
  }, [store, flush]);

  return { status, flush, keepMine };
}
