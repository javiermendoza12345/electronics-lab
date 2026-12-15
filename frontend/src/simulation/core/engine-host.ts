import type { SimulationEngine, SimulationEvent } from './engine';
import type { EngineRequest, EngineResponse } from './protocol';

/** Parte del ámbito global de un Worker que usa el host. */
export interface HostScope {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
}

/** Busca buffers transferibles (TypedArray) para enviar resultados sin copiarlos. */
export function collectTransferables(value: unknown, depth = 0, out: Set<ArrayBuffer> = new Set()): Transferable[] {
  if (depth > 5 || value === null || typeof value !== 'object') return [...out];
  if (ArrayBuffer.isView(value)) {
    if (value.buffer instanceof ArrayBuffer && value.byteLength === value.buffer.byteLength) out.add(value.buffer);
    return [...out];
  }
  const children = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  for (const child of children) collectTransferables(child, depth + 1, out);
  return [...out];
}

/**
 * Expone un motor dentro de un Worker. Serializa las llamadas (una a la vez) y
 * traduce cualquier excepción del motor a un mensaje 'fail', de forma que un fallo
 * del motor nunca deja al cliente esperando.
 */
export function exposeEngine<TInput, TResult>(engine: SimulationEngine<TInput, TResult>, scope: HostScope): void {
  const send = (msg: EngineResponse, transfer: Transferable[] = []): void => scope.postMessage(msg, transfer);
  let queue: Promise<void> = Promise.resolve();

  scope.addEventListener('message', (ev: MessageEvent) => {
    const req = ev.data as EngineRequest;
    if (req.method === 'stop') {
      // stop no espera a la cola: debe poder interrumpir una ejecución en curso.
      engine.stop();
      send({ id: req.id, kind: 'ok' });
      return;
    }
    if (req.method === 'input') {
      // Igual que stop: llega mientras run() está en marcha.
      try {
        engine.setInput?.(req.params.signal, req.params.value);
        send({ id: req.id, kind: 'ok' });
      } catch (e) {
        send({ id: req.id, kind: 'fail', message: e instanceof Error ? e.message : String(e) });
      }
      return;
    }
    queue = queue.then(() => handle(req)).catch(() => undefined);
  });

  async function handle(req: EngineRequest): Promise<void> {
    try {
      switch (req.method) {
        case 'init':
          await engine.init(req.params);
          send({ id: req.id, kind: 'ok' });
          return;
        case 'load':
          send({ id: req.id, kind: 'ok', value: await engine.load(req.params as TInput) });
          return;
        case 'run':
          for await (const event of engine.run(req.params)) {
            const e = event as SimulationEvent<unknown>;
            send({ id: req.id, kind: 'event', event: e }, e.type === 'done' || e.type === 'partial' ? collectTransferables(e) : []);
          }
          send({ id: req.id, kind: 'end' });
          return;
        case 'dispose':
          await engine.dispose();
          send({ id: req.id, kind: 'ok' });
          return;
        case 'stop':
        case 'input':
          return;
      }
    } catch (e) {
      send({ id: req.id, kind: 'fail', message: e instanceof Error ? e.message : String(e) });
    }
  }
}
