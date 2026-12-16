import type { Diagnostic } from '@elab/netlist';
import { DEFAULT_LIMITS, type EngineError, type InitOptions, type InputValue, type ResourceLimits, type RunRequest, type SimulationEvent, type WorkerLike } from './engine';
import { isEngineResponse, type EngineRequest, type EngineResponse } from './protocol';

type Pending = {
  onResponse: (r: EngineResponse) => void;
  onAbort: (err: EngineError) => void;
};

function failureCode(method: EngineRequest['method']): EngineError['code'] {
  if (method === 'init') return 'INIT_FAILED';
  if (method === 'load') return 'LOAD_FAILED';
  return 'RUN_FAILED';
}

export class EngineClientError extends Error {
  constructor(readonly error: EngineError) {
    super(error.message);
    this.name = 'EngineClientError';
  }
}

/**
 * Proxy asíncrono de un motor que vive en un Worker. Aplica el límite de tiempo
 * real: si una llamada lo supera, termina el Worker (corte duro que también libera
 * la memoria WASM) y el cliente queda inutilizable; hay que crear otro.
 */
export class EngineClient<TInput, TResult> {
  readonly #worker: WorkerLike;
  readonly #pending = new Map<number, Pending>();
  readonly #limits: ResourceLimits;
  #nextId = 1;
  #dead: EngineError | null = null;

  constructor(worker: WorkerLike, limits: ResourceLimits = DEFAULT_LIMITS) {
    this.#worker = worker;
    this.#limits = limits;
    worker.addEventListener('message', (ev: MessageEvent) => {
      if (!isEngineResponse(ev.data)) return;
      this.#pending.get(ev.data.id)?.onResponse(ev.data);
    });
    worker.addEventListener('error', (ev: ErrorEvent) => {
      this.#kill({ code: 'CRASHED', message: 'El motor de simulación se detuvo por un error interno.', detail: ev.message });
    });
  }

  get alive(): boolean {
    return this.#dead === null;
  }

  async init(options: Omit<InitOptions, 'limits'> = {}): Promise<void> {
    await this.#call({ id: 0, method: 'init', params: { ...options, limits: this.#limits } });
  }

  async load(input: TInput): Promise<readonly Diagnostic[]> {
    return (await this.#call({ id: 0, method: 'load', params: input })) ?? [];
  }

  /** Ejecuta y entrega los eventos en orden. Termina con 'done' o 'error'. */
  async *run(request: RunRequest): AsyncGenerator<SimulationEvent<TResult>> {
    const id = this.#take();
    const buffer: SimulationEvent<TResult>[] = [];
    let finished = false;
    let wake: (() => void) | null = null;
    const notify = (): void => {
      wake?.();
      wake = null;
    };

    // Una ejecución normal tiene un tiempo máximo total; una interactiva no termina sola,
    // así que el límite se aplica al silencio: si el motor deja de emitir, está colgado.
    const interactive = request.analysis === 'interactive';
    const expire = (): void =>
      this.#kill(
        interactive
          ? { code: 'TIMEOUT', message: `El motor dejó de responder durante ${this.#limits.maxWallTimeMs} ms y se detuvo.` }
          : { code: 'TIMEOUT', message: `La simulación superó el límite de ${this.#limits.maxWallTimeMs} ms y se detuvo.` },
      );
    let timer = setTimeout(expire, this.#limits.maxWallTimeMs);
    this.#pending.set(id, {
      onResponse: (r) => {
        if (interactive) {
          clearTimeout(timer);
          timer = setTimeout(expire, this.#limits.maxWallTimeMs);
        }
        if (r.kind === 'event') buffer.push(r.event as SimulationEvent<TResult>);
        else if (r.kind === 'fail') {
          buffer.push({ type: 'error', error: { code: 'RUN_FAILED', message: r.message } });
          finished = true;
        } else if (r.kind === 'end') finished = true;
        notify();
      },
      onAbort: (error) => {
        buffer.push({ type: 'error', error });
        finished = true;
        notify();
      },
    });

    try {
      this.#send({ id, method: 'run', params: request });
      while (true) {
        const next = buffer.shift();
        if (next) {
          yield next;
          continue;
        }
        if (finished) return;
        await new Promise<void>((resolve) => (wake = resolve));
      }
    } finally {
      clearTimeout(timer);
      this.#pending.delete(id);
    }
  }

  /** Cambia una entrada del motor durante una ejecución interactiva. */
  setInput(signal: string, value: InputValue): void {
    if (this.#dead) return;
    this.#worker.postMessage({ id: this.#take(), method: 'input', params: { signal, value } } satisfies EngineRequest);
  }

  stop(): void {
    if (this.#dead) return;
    this.#worker.postMessage({ id: this.#take(), method: 'stop' } satisfies EngineRequest);
  }

  /** Corta en seco la ejecución en curso terminando el Worker; el cliente queda inutilizable. */
  abort(message = 'Simulación detenida.'): void {
    this.#kill({ code: 'ABORTED', message });
  }

  async dispose(): Promise<void> {
    if (this.#dead) return;
    try {
      await this.#call({ id: 0, method: 'dispose' });
    } finally {
      this.#kill({ code: 'ABORTED', message: 'Motor liberado.' });
    }
  }

  #take(): number {
    return this.#nextId++;
  }

  #send(req: EngineRequest): void {
    if (this.#dead) throw new EngineClientError(this.#dead);
    this.#worker.postMessage(req);
  }

  #call(req: EngineRequest): Promise<readonly Diagnostic[] | undefined> {
    const id = this.#take();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.#kill({ code: 'TIMEOUT', message: `El motor no respondió en ${this.#limits.maxWallTimeMs} ms.` }),
        this.#limits.maxWallTimeMs,
      );
      const done = (): void => {
        clearTimeout(timer);
        this.#pending.delete(id);
      };
      this.#pending.set(id, {
        onResponse: (r) => {
          done();
          if (r.kind === 'ok') resolve(r.value);
          else if (r.kind === 'fail') {
            reject(new EngineClientError({ code: failureCode(req.method), message: r.message }));
          }
        },
        onAbort: (err) => {
          done();
          reject(new EngineClientError(err));
        },
      });
      try {
        this.#send({ ...req, id } as EngineRequest);
      } catch (e) {
        done();
        reject(e);
      }
    });
  }

  #kill(error: EngineError): void {
    if (this.#dead) return;
    this.#dead = error;
    this.#worker.terminate();
    for (const p of this.#pending.values()) p.onAbort(error);
    this.#pending.clear();
  }
}
