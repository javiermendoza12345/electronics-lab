import { MnaError, mnaOperatingPoint, mnaTransient, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import type { Diagnostic } from '@elab/netlist';
import { toAsyncIterable } from '../../core/async-iterable';
import type { InitOptions, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';

export interface MnaInput {
  readonly circuit: AnalogCircuit;
  readonly analysis: Analysis;
}

/** Motor MNA propio dentro de un Worker: punto de operación y transitorio. */
export class MnaEngine implements SimulationEngine<MnaInput, AnalogResult> {
  #input: MnaInput | null = null;
  #maxPoints = 1_000_000;

  async init(options: InitOptions): Promise<void> {
    this.#maxPoints = options.limits.maxPoints;
  }

  async load(input: MnaInput): Promise<readonly Diagnostic[]> {
    if (input.analysis.kind === 'ac') {
      this.#input = null;
      return [
        { source: 'engine', severity: 'error', code: 'UNSUPPORTED_ANALYSIS', message: 'El solver MNA no hace análisis AC; usa ngspice.', targets: [] },
      ];
    }
    this.#input = input;
    return [];
  }

  run(_request: RunRequest): AsyncIterable<SimulationEvent<AnalogResult>> {
    return toAsyncIterable(this.#execute());
  }

  *#execute(): Generator<SimulationEvent<AnalogResult>> {
    const input = this.#input;
    if (!input) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'No hay un circuito cargado.' } };
      return;
    }
    try {
      const { circuit, analysis } = input;
      const result =
        analysis.kind === 'tran'
          ? mnaTransient(circuit, analysis.step, analysis.stop, { maxPoints: this.#maxPoints })
          : mnaOperatingPoint(circuit);
      yield { type: 'done', result };
    } catch (e) {
      if (e instanceof MnaError) {
        yield { type: 'error', error: { code: 'RUN_FAILED', message: e.message, detail: e.code } };
        return;
      }
      throw e;
    }
  }

  stop(): void {
    // Cálculo síncrono: el cliente lo corta terminando el Worker.
  }

  async dispose(): Promise<void> {
    this.#input = null;
  }
}
