import type { Project } from '@elab/schema';
import { useEffect } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { registerEditor, useSession, type LiveSession } from '../../collab/registry';

interface Collaborative {
  readonly revision: number;
  readonly project: Project;
  applyRemote(target: Project): void;
}

/** Ofrece el editor para trabajar a la vez con otra persona y devuelve la sesión, si la hay. */
export function useCollab<S extends Collaborative>(store: StoreApi<S>, toProject: (state: S) => Project): LiveSession | null {
  const projectId = store.getState().project.id;
  useEffect(
    () =>
      registerEditor(projectId, {
        get: () => toProject(store.getState()),
        revision: () => store.getState().revision,
        subscribe: (l) => store.subscribe(l),
        applyRemote: (p) => store.getState().applyRemote(p),
      }),
    [projectId, store, toProject],
  );
  return useSession(projectId);
}
