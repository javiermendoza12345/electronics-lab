import { fromSpice, latchGuess, toSpice, type AnalogCircuit, type AnalogResult, type Analysis } from '@elab/analog';
import type { Diagnostic } from '@elab/netlist';
import { DEFAULT_LIMITS, type EngineError, type ResourceLimits, type SimulationEvent, type WorkerLike } from '../core/engine';
import { EngineClient, EngineClientError } from '../core/engine-client';
import { mnaDescriptor } from '../engines/mna/descriptor';
import type { MnaInput } from '../engines/mna/mna-engine';
import { ngspiceDescriptor } from '../engines/ngspice/descriptor';
import { NativeSpiceError, type NativeSpice } from '../engines/ngspice/native';
import type { SpiceInput, SpiceResult } from '../engines/ngspice/ngspice-engine';

/** Un transitorio parte de las condiciones iniciales: no busca punto de operación. */
const guessFor = (circuit: AnalogCircuit, analysis: Analysis) => (analysis.kind === 'tran' ? null : latchGuess(circuit));

export type AnalogEngineId = 'ngspice' | 'mna';

export interface AnalogRun {
  readonly engine: AnalogEngineId;
  readonly result: AnalogResult;
  readonly elapsedMs: number;
  /** Netlist SPICE enviada a ngspice (para inspeccionarla); null con MNA. */
  readonly spice: string | null;
  /** Se simuló con el ngspice nativo de la versión de escritorio. */
  readonly native: boolean;
}

/** Números que puede devolver el ngspice nativo de una vez (320 MB). */
export const MAX_NATIVE_VALUES = 40_000_000;

/** Fallo de simulación ya traducido para el usuario. */
export class SimulationFailure extends Error {
  override readonly name = 'SimulationFailure';
  constructor(
    message: string,
    readonly detail: string | undefined,
    readonly diagnostics: readonly Diagnostic[] = [],
  ) {
    super(message);
  }
}

type Factory = () => WorkerLike;

/**
 * Ejecuta análisis analógicos en el motor elegido. Mantiene un Worker por motor (ngspice
 * carga su WASM una vez) y lo recrea si se detuvo por tiempo, error o cancelación.
 */
export class AnalogSimulator {
  readonly #limits: ResourceLimits;
  readonly #factories: Record<AnalogEngineId, Factory>;
  #ngspice: EngineClient<SpiceInput, SpiceResult> | null = null;
  #mna: EngineClient<MnaInput, AnalogResult> | null = null;
  #running: EngineClient<unknown, unknown> | null = null;
  readonly #native: NativeSpice | null;
  #nativeRunning = false;
  /** Las ejecuciones (de varias pestañas del editor) comparten Worker: van de una en una. */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: { limits?: ResourceLimits; factories?: Partial<Record<AnalogEngineId, Factory>>; native?: NativeSpice | null } = {}) {
    this.#limits = options.limits ?? DEFAULT_LIMITS;
    this.#native = options.native ?? null;
    this.#factories = {
      ngspice: options.factories?.ngspice ?? ngspiceDescriptor.createWorker,
      mna: options.factories?.mna ?? mnaDescriptor.createWorker,
    };
  }

  run(circuit: AnalogCircuit, analysis: Analysis, engine: AnalogEngineId): Promise<AnalogRun> {
    const next = this.#queue.then(() => this.#run(circuit, analysis, engine));
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async #run(circuit: AnalogCircuit, analysis: Analysis, engine: AnalogEngineId): Promise<AnalogRun> {
    const t0 = performance.now();
    try {
      if (engine === 'ngspice' && this.#native && (await this.#native.available())) {
        return await this.#runNative(this.#native, circuit, analysis, t0);
      }
      if (engine === 'ngspice') {
        const deck = toSpice(circuit, analysis, undefined, false, guessFor(circuit, analysis));
        const client = await this.#client('ngspice');
        const raw = await this.#execute(client, { netlist: deck.text }, analysis);
        return { engine, result: fromSpice(deck, analysis, raw.vectors), elapsedMs: performance.now() - t0, spice: deck.text, native: false };
      }
      const client = await this.#client('mna');
      const result = await this.#execute(client, { circuit, analysis }, analysis);
      return { engine, result, elapsedMs: performance.now() - t0, spice: null, native: false };
    } catch (e) {
      throw toFailure(e);
    }
  }

  async #runNative(native: NativeSpice, circuit: AnalogCircuit, analysis: Analysis, t0: number): Promise<AnalogRun> {
    const deck = toSpice(circuit, analysis, undefined, true, guessFor(circuit, analysis));
    if (analysis.kind === 'tran' && (analysis.stop / analysis.step) * (deck.nodeOf.size + deck.branchOf.size) > MAX_NATIVE_VALUES) {
      throw new SimulationFailure('El resultado no cabría en memoria: reduce el tiempo final o aumenta el paso.', undefined);
    }
    this.#nativeRunning = true;
    try {
      const vectors = await native.run(deck.text);
      return { engine: 'ngspice', result: fromSpice(deck, analysis, vectors), elapsedMs: performance.now() - t0, spice: deck.text, native: true };
    } finally {
      this.#nativeRunning = false;
    }
  }

  /** Detiene la simulación en curso terminando su Worker o el ngspice nativo. */
  stop(): void {
    if (this.#nativeRunning) this.#native?.stop();
    this.#running?.abort('Simulación detenida por el usuario.');
  }

  async dispose(): Promise<void> {
    await Promise.all([this.#ngspice?.dispose(), this.#mna?.dispose()].map((p) => p?.catch(() => undefined)));
    this.#ngspice = null;
    this.#mna = null;
  }

  async #client(id: 'ngspice'): Promise<EngineClient<SpiceInput, SpiceResult>>;
  async #client(id: 'mna'): Promise<EngineClient<MnaInput, AnalogResult>>;
  async #client(id: AnalogEngineId): Promise<EngineClient<SpiceInput, SpiceResult> | EngineClient<MnaInput, AnalogResult>> {
    const current = id === 'ngspice' ? this.#ngspice : this.#mna;
    if (current?.alive) return current;
    if (id === 'ngspice') {
      const client = new EngineClient<SpiceInput, SpiceResult>(this.#factories.ngspice(), this.#limits);
      this.#ngspice = client;
      await client.init();
      return client;
    }
    const client = new EngineClient<MnaInput, AnalogResult>(this.#factories.mna(), this.#limits);
    this.#mna = client;
    await client.init();
    return client;
  }

  async #execute<I, R>(client: EngineClient<I, R>, input: I, analysis: Analysis): Promise<R> {
    this.#running = client as EngineClient<unknown, unknown>;
    try {
      const diagnostics = await client.load(input);
      const errors = diagnostics.filter((d) => d.severity === 'error');
      const [first] = errors;
      if (first) throw new SimulationFailure(first.message, errors.map((d) => d.hint).filter(Boolean).join('\n') || undefined, errors);
      for await (const ev of client.run({ analysis: analysis.kind }) as AsyncIterable<SimulationEvent<R>>) {
        if (ev.type === 'error') throw new SimulationFailure(ev.error.message, ev.error.detail);
        if (ev.type === 'done') return ev.result;
      }
      throw new SimulationFailure('El motor terminó sin entregar resultados.', undefined);
    } finally {
      this.#running = null;
    }
  }
}

function toFailure(e: unknown): SimulationFailure {
  if (e instanceof SimulationFailure) return e;
  if (e instanceof NativeSpiceError) return new SimulationFailure('ngspice no pudo completar el análisis.', e.message);
  if (e instanceof EngineClientError) return new SimulationFailure(e.error.message, (e.error as EngineError).detail);
  return new SimulationFailure('Error inesperado del simulador.', e instanceof Error ? e.message : String(e));
}
