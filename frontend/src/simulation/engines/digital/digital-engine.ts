import { DigitalError, DigitalSimulator, truthTable, type DigitalCircuit, type DigitalResult, type TruthTable } from '@elab/digital';
import type { Diagnostic } from '@elab/netlist';
import { toAsyncIterable } from '../../core/async-iterable';
import type { InitOptions, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';

export interface DigitalInput {
  readonly circuit: DigitalCircuit;
  /** Instante final del cronograma, en ns. */
  readonly stop: number;
}

export interface DigitalRunResult {
  readonly result: DigitalResult;
  /** Tabla de verdad si el circuito es combinacional; si no, por qué no hay. */
  readonly table: TruthTable | null;
  readonly tableNote: string | null;
}

/** Motor digital por eventos dentro de un Worker: cronograma y tabla de verdad. */
export class DigitalEngine implements SimulationEngine<DigitalInput, DigitalRunResult> {
  #input: DigitalInput | null = null;
  #maxEvents = 1_000_000;

  async init(options: InitOptions): Promise<void> {
    this.#maxEvents = options.limits.maxPoints;
  }

  async load(input: DigitalInput): Promise<readonly Diagnostic[]> {
    this.#input = input;
    return [];
  }

  run(_request: RunRequest): AsyncIterable<SimulationEvent<DigitalRunResult>> {
    return toAsyncIterable(this.#execute());
  }

  *#execute(): Generator<SimulationEvent<DigitalRunResult>> {
    const input = this.#input;
    if (!input) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'No hay un circuito cargado.' } };
      return;
    }
    const result = new DigitalSimulator(input.circuit).run({ stop: input.stop, maxEvents: this.#maxEvents });
    let table: TruthTable | null = null;
    let tableNote: string | null = null;
    try {
      table = truthTable(input.circuit);
    } catch (e) {
      if (!(e instanceof DigitalError)) throw e;
      tableNote = e.message;
    }
    yield { type: 'done', result: { result, table, tableNote } };
  }

  stop(): void {
    // Cálculo síncrono: el cliente lo corta terminando el Worker.
  }

  async dispose(): Promise<void> {
    this.#input = null;
  }
}
