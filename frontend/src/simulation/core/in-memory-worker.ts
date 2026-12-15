import type { SimulationEngine, WorkerLike } from './engine';
import { exposeEngine, type HostScope } from './engine-host';

/** Une un cliente y un host en memoria, con clonado estructurado como un Worker real. */
export function connectInMemory(engine: SimulationEngine<unknown, unknown>): { worker: WorkerLike & { terminated: boolean } } {
  const toHost: ((ev: MessageEvent) => void)[] = [];
  const toClient: ((ev: MessageEvent) => void)[] = [];
  let terminated = false;
  const deliver = (listeners: ((ev: MessageEvent) => void)[], data: unknown) =>
    queueMicrotask(() => {
      if (terminated) return;
      const ev = { data: structuredClone(data) } as MessageEvent;
      listeners.forEach((l) => l(ev));
    });
  const scope: HostScope = {
    postMessage: (m) => deliver(toClient, m),
    addEventListener: (_t, l) => toHost.push(l),
  };
  exposeEngine(engine, scope);
  const worker = {
    get terminated() {
      return terminated;
    },
    postMessage: (m: unknown) => deliver(toHost, m),
    addEventListener: (t: string, l: (ev: never) => void) => {
      if (t === 'message') toClient.push(l as (ev: MessageEvent) => void);
    },
    terminate: () => {
      terminated = true;
    },
  };
  return { worker: worker as WorkerLike & { terminated: boolean } };
}
