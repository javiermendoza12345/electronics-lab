import { LogicTrace, type LogicEdges } from '@elab/arduino';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

/**
 * Captura del analizador lógico. Los flancos (pueden ser decenas de miles) van a un registro
 * que crece en su sitio; lo que cambia en cada fotograma es solo `version`.
 */
interface LogicState {
  readonly componentId: string | null;
  readonly trace: LogicTrace;
  readonly version: number;
}

export const logicStore = createStore<LogicState>()(() => ({ componentId: null, trace: new LogicTrace(), version: 0 }));

/** Empieza una captura vacía para una placa. */
export function resetLogic(componentId: string | null): void {
  logicStore.setState({ componentId, trace: new LogicTrace(), version: 0 });
}

export function appendLogic(edges: LogicEdges & { readonly componentId: string }, time: number): void {
  const { componentId, trace, version } = logicStore.getState();
  if (edges.componentId !== componentId) return;
  trace.append(edges, time);
  logicStore.setState({ version: version + 1 });
}

export function useLogic(): LogicState {
  return useStore(logicStore);
}
