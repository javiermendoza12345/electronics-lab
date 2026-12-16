import type { Diagnostic } from '@elab/netlist';
import type { PlcProgram } from '@elab/schema';
import { DEFAULT_LIMITS, type WorkerLike } from '../core/engine';
import { EngineClient, EngineClientError } from '../core/engine-client';
import type { PlcFrame, PlcInput } from '../engines/plc/plc-engine';

export interface PlcHandlers {
  readonly onFrame: (frame: PlcFrame) => void;
  /** El PLC paró: `error` es null si se detuvo a petición (los fallos del programa llegan en el fotograma). */
  readonly onEnd: (error: string | null) => void;
}

export class PlcLoadError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'No se pudo cargar el programa.');
    this.name = 'PlcLoadError';
  }
}

/** Una ejecución del PLC (modo RUN) en su propio Worker, que se libera al pasar a STOP. */
export class PlcSession {
  readonly #client: EngineClient<PlcInput, PlcFrame>;

  constructor(createWorker: () => WorkerLike) {
    this.#client = new EngineClient(createWorker(), { ...DEFAULT_LIMITS, maxWallTimeMs: 10_000 });
  }

  async load(program: PlcProgram): Promise<void> {
    try {
      await this.#client.init();
      const diagnostics = await this.#client.load({ program });
      if (diagnostics.some((d) => d.severity === 'error')) throw new PlcLoadError(diagnostics);
    } catch (e) {
      this.dispose();
      if (e instanceof EngineClientError) throw new PlcLoadError([{ source: 'engine', severity: 'error', code: e.error.code, message: e.message, targets: [] }]);
      throw e;
    }
  }

  start(handlers: PlcHandlers): void {
    void (async () => {
      let error: string | null = null;
      for await (const event of this.#client.run({ analysis: 'interactive' })) {
        if (event.type === 'partial') handlers.onFrame(event.data);
        else if (event.type === 'done') handlers.onFrame(event.result);
        else if (event.type === 'error' && event.error.code !== 'ABORTED') error = event.error.message;
      }
      this.dispose();
      handlers.onEnd(error);
    })();
  }

  /** Mando del operador: pulsador pulsado o interruptor cerrado, por bit de entrada. */
  operate(bit: number, on: boolean): void {
    this.#client.setInput(`op:${bit}`, on);
  }

  stop(): void {
    this.#client.stop();
  }

  dispose(): void {
    if (this.#client.alive) this.#client.abort('PLC en STOP.');
  }
}
