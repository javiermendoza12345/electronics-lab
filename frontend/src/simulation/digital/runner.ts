import type { DigitalCircuit } from '@elab/digital';
import { DEFAULT_LIMITS, type ResourceLimits, type SimulationEvent, type WorkerLike } from '../core/engine';
import { EngineClient, EngineClientError } from '../core/engine-client';
import { SimulationFailure } from '../analog/simulator';
import { digitalDescriptor } from '../engines/digital/descriptor';
import type { DigitalInput, DigitalRunResult } from '../engines/digital/digital-engine';

export interface DigitalRun extends DigitalRunResult {
  readonly elapsedMs: number;
}

/** Ejecuta la simulación digital en su Worker, que se mantiene entre ejecuciones. */
export class DigitalRunner {
  readonly #limits: ResourceLimits;
  readonly #factory: () => WorkerLike;
  #client: EngineClient<DigitalInput, DigitalRunResult> | null = null;
  /** Varias pestañas del editor comparten el Worker: las ejecuciones van de una en una. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: { limits?: ResourceLimits; factory?: () => WorkerLike } = {}) {
    this.#limits = options.limits ?? DEFAULT_LIMITS;
    this.#factory = options.factory ?? digitalDescriptor.createWorker;
  }

  run(circuit: DigitalCircuit, stopNs: number): Promise<DigitalRun> {
    const next = this.#queue.then(() => this.#run(circuit, stopNs));
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async #run(circuit: DigitalCircuit, stopNs: number): Promise<DigitalRun> {
    const t0 = performance.now();
    try {
      const client = await this.#ready();
      await client.load({ circuit, stop: stopNs });
      for await (const ev of client.run({ analysis: 'event' }) as AsyncIterable<SimulationEvent<DigitalRunResult>>) {
        if (ev.type === 'error') throw new SimulationFailure(ev.error.message, ev.error.detail);
        if (ev.type === 'done') return { ...ev.result, elapsedMs: performance.now() - t0 };
      }
      throw new SimulationFailure('El motor terminó sin entregar resultados.', undefined);
    } catch (e) {
      if (e instanceof SimulationFailure) throw e;
      if (e instanceof EngineClientError) throw new SimulationFailure(e.error.message, e.error.detail);
      throw new SimulationFailure('Error inesperado del simulador digital.', e instanceof Error ? e.message : String(e));
    }
  }

  stop(): void {
    this.#client?.abort('Simulación detenida por el usuario.');
  }

  async #ready(): Promise<EngineClient<DigitalInput, DigitalRunResult>> {
    if (this.#client?.alive) return this.#client;
    const client = new EngineClient<DigitalInput, DigitalRunResult>(this.#factory(), this.#limits);
    this.#client = client;
    await client.init();
    return client;
  }
}
