import type { CompileResult } from '@elab/arduino/compiler';
import type { CompileJob, CompilerRequest, CompilerResponse, CompilerStage } from '../engines/avr-gcc/protocol';

export interface CompileOutcome {
  readonly result: CompileResult;
  /** Milisegundos de compilación (sin la descarga). */
  readonly ms: number;
}

/** Cliente del Worker del compilador: se crea al primer uso y se reutiliza. */
export class ArduinoCompiler {
  #worker: Worker | null = null;
  #next = 1;
  readonly #pending = new Map<number, { resolve: (v: CompilerResponse) => void; reject: (e: Error) => void; onStage?: ((s: CompilerStage) => void) | undefined }>();
  readonly #create: () => Worker;

  constructor(create: () => Worker) {
    this.#create = create;
  }

  #request(req: CompilerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never, onStage?: (s: CompilerStage) => void): Promise<CompilerResponse> {
    if (!this.#worker) {
      const w = this.#create();
      w.onmessage = (e: MessageEvent<CompilerResponse>) => {
        const m = e.data;
        const p = this.#pending.get(m.id);
        if (!p) return;
        if (m.type === 'stage') p.onStage?.(m.stage);
        else {
          this.#pending.delete(m.id);
          p.resolve(m);
        }
      };
      w.onerror = (e) => {
        // Un fallo del Worker (p. ej. sin memoria) cancela lo pendiente; el siguiente uso crea otro.
        for (const p of this.#pending.values()) p.reject(new Error(e.message || 'El compilador se detuvo'));
        this.#pending.clear();
        w.terminate();
        if (this.#worker === w) this.#worker = null;
      };
      this.#worker = w;
    }
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject, onStage });
      this.#worker?.postMessage({ ...req, id } as CompilerRequest);
    });
  }

  async compile(job: CompileJob, onStage?: (s: CompilerStage) => void): Promise<CompileOutcome> {
    const m = await this.#request({ ...job, type: 'compile' }, onStage);
    if (m.type === 'result') return { result: m.result, ms: m.ms };
    throw new Error(m.type === 'failure' ? m.message : 'Respuesta inesperada del compilador');
  }

  /** Descarga el compilador sin compilar nada (para poder usarlo después sin conexión). */
  async prefetch(onStage?: (s: CompilerStage) => void): Promise<void> {
    const m = await this.#request({ type: 'prefetch' }, onStage);
    if (m.type === 'failure') throw new Error(m.message);
  }
}

/** Compilador con su Worker (avr-gcc en WebAssembly). */
export function createArduinoCompiler(): ArduinoCompiler {
  return new ArduinoCompiler(() => new Worker(new URL('../workers/avr-compiler.worker.ts', import.meta.url), { type: 'module', name: 'avr-gcc' }));
}
