import { useCallback, useEffect, useRef, useState } from 'react';
import { projects } from '../../storage';
import { currentProject, type EditorStore } from '../../stores/editor-store';

export type SaveStatus = { readonly state: 'saved' | 'pending' | 'saving' } | { readonly state: 'error'; readonly message: string };

const DELAY_MS = 600;

/**
 * Guarda el proyecto en IndexedDB poco después de cada cambio, y de inmediato al salir
 * del editor o al ocultar la pestaña. Las escrituras se encadenan para no solaparse.
 */
export function useAutosave(store: EditorStore): { status: SaveStatus; flush: () => Promise<void> } {
  const [status, setStatus] = useState<SaveStatus>({ state: 'saved' });
  const savedRevision = useRef(store.getState().revision);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    chain.current = chain.current.then(async () => {
      const state = store.getState();
      if (state.revision === savedRevision.current) return;
      const revision = state.revision;
      setStatus({ state: 'saving' });
      try {
        await projects().save(currentProject(state));
        savedRevision.current = revision;
        setStatus(store.getState().revision === revision ? { state: 'saved' } : { state: 'pending' });
      } catch (e) {
        setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    });
    return chain.current;
  }, [store]);

  useEffect(() => {
    const unsubscribe = store.subscribe((s, prev) => {
      if (s.revision === prev.revision) return;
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

  return { status, flush };
}
