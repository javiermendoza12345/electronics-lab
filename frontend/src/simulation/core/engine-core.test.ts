import { describe, expect, it } from 'vitest';
import type { EngineDescriptor, SimulationEngine, SimulationEvent, WorkerLike } from './engine';
import { EngineClient, EngineClientError, EngineRegistry, collectTransferables, exposeEngine, toAsyncIterable, type HostScope } from './index';

/** Une un cliente y un host en memoria, con clonado estructurado como un Worker real. */
function connect(engine: SimulationEngine<unknown, unknown>): { worker: WorkerLike & { terminated: boolean } } {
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

const okEngine = (overrides: Partial<SimulationEngine<unknown, unknown>> = {}): SimulationEngine<unknown, unknown> => ({
  init: async () => undefined,
  load: async () => [],
  async *run() {
    yield { type: 'progress', fraction: 0.5 };
    yield { type: 'done', result: { v: new Float64Array([1, 2, 3]) } };
  },
  stop: () => undefined,
  dispose: async () => undefined,
  ...overrides,
});

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe('EngineClient + exposeEngine', () => {
  it('inicializa, carga y ejecuta entregando los eventos en orden', async () => {
    const { worker } = connect(okEngine());
    const client = new EngineClient<unknown, { v: Float64Array }>(worker);
    await client.init();
    expect(await client.load('netlist')).toEqual([]);
    const events = await collect(client.run({ analysis: 'op' }));
    expect(events.map((e) => e.type)).toEqual(['progress', 'done']);
    const done = events[1] as Extract<SimulationEvent<{ v: Float64Array }>, { type: 'done' }>;
    expect([...done.result.v]).toEqual([1, 2, 3]);
  });

  it('convierte una excepción del motor en LOAD_FAILED', async () => {
    const { worker } = connect(okEngine({ load: async () => { throw new Error('netlist rota'); } }));
    const client = new EngineClient(worker);
    await expect(client.load('x')).rejects.toMatchObject({ error: { code: 'LOAD_FAILED', message: 'netlist rota' } });
  });

  it('un fallo durante run llega como evento de error, no como cuelgue', async () => {
    const { worker } = connect(
      okEngine({
        async *run() {
          yield { type: 'progress', fraction: 0.1 };
          throw new Error('matriz singular');
        },
      }),
    );
    const events = await collect(new EngineClient(worker).run({ analysis: 'op' }));
    expect(events.at(-1)).toEqual({ type: 'error', error: { code: 'RUN_FAILED', message: 'matriz singular' } });
  });

  it('aplica el límite de tiempo: aborta, termina el Worker y queda inutilizable', async () => {
    const { worker } = connect(
      okEngine({
        // eslint-disable-next-line require-yield
        async *run() {
          await new Promise(() => undefined);
        },
      }),
    );
    const client = new EngineClient(worker, { maxWallTimeMs: 30, maxMemoryMB: 64, maxPoints: 10 });
    const events = await collect(client.run({ analysis: 'tran' }));
    expect(events).toEqual([{ type: 'error', error: expect.objectContaining({ code: 'TIMEOUT' }) }]);
    expect(worker.terminated).toBe(true);
    expect(client.alive).toBe(false);
    await expect(client.load('x')).rejects.toBeInstanceOf(EngineClientError);
  });
});

describe('collectTransferables', () => {
  it('encuentra los buffers de TypedArrays completos y omite vistas parciales', () => {
    const a = new Float64Array(4);
    const shared = new Float64Array(8);
    const partial = shared.subarray(0, 2);
    const t = collectTransferables({ type: 'done', result: { a, nested: [partial], n: 1 } });
    expect(t).toEqual([a.buffer]);
  });
});

describe('EngineRegistry', () => {
  const desc = (id: EngineDescriptor['id'], analyses: EngineDescriptor['capabilities']['analyses'], types: string[]): EngineDescriptor => ({
    id,
    version: '1',
    capabilities: { analyses, supportedTypeIds: new Set(types), realtime: false },
    createWorker: () => {
      throw new Error('no usado');
    },
  });

  it('elige motores por análisis y tipos soportados, e informa de lo no soportado', () => {
    const reg = new EngineRegistry();
    reg.register(desc('ngspice', ['op', 'tran', 'ac'], ['passive.resistor', 'power.dc-voltage']));
    reg.register(desc('digital', ['event'], ['digital.and']));
    expect(reg.candidates(['passive.resistor'], 'tran').map((e) => e.id)).toEqual(['ngspice']);
    expect(reg.candidates(['passive.resistor', 'digital.and'], 'tran')).toEqual([]);
    expect(reg.unsupported(['passive.resistor', 'digital.and', 'board.esp32'], 'op')).toEqual(['digital.and', 'board.esp32']);
    expect(() => reg.register(desc('ngspice', [], []))).toThrow(/ya está registrado/);
  });
});

describe('toAsyncIterable', () => {
  it('entrega los valores en orden y propaga excepciones como rechazo', async () => {
    function* ok() {
      yield 1;
      yield 2;
    }
    expect(await collect(toAsyncIterable(ok()))).toEqual([1, 2]);
    function* bad(): Generator<number> {
      yield 1;
      throw new Error('fallo');
    }
    await expect(collect(toAsyncIterable(bad()))).rejects.toThrow('fallo');
  });
});
