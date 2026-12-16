import type { Diagnostic } from '@elab/netlist';

/**
 * Contrato común de todos los motores de simulación. Cada motor se ejecuta dentro
 * de su propio Web Worker; el hilo principal solo habla con él a través de
 * {@link EngineClient}. Añadir un motor nuevo = implementar esta interfaz y
 * registrar un {@link EngineDescriptor}; el editor no cambia.
 */

export type EngineId = 'ngspice' | 'mna' | 'digital' | 'avr' | 'rp2040' | 'plc';

export type AnalysisKind = 'op' | 'tran' | 'ac' | 'interactive' | 'event';

export interface EngineCapabilities {
  readonly analyses: readonly AnalysisKind[];
  /** Tipos de componente con modelo de comportamiento real en este motor. */
  readonly supportedTypeIds: ReadonlySet<string>;
  readonly realtime: boolean;
  /** Si el motor necesita descargar recursos pesados, cuánto y cuál. */
  readonly requiresDownload?: { readonly bytes: number; readonly assetId: string };
}

export interface ResourceLimits {
  /**
   * Tiempo real máximo de una ejecución; al superarlo se aborta el Worker. En las
   * ejecuciones interactivas (sin fin) es el tiempo máximo sin recibir ningún evento.
   */
  readonly maxWallTimeMs: number;
  /** Memoria máxima del motor (por ejemplo, del heap WASM). */
  readonly maxMemoryMB: number;
  /** Número máximo de puntos por vector de resultado. */
  readonly maxPoints: number;
}

export const DEFAULT_LIMITS: ResourceLimits = { maxWallTimeMs: 30_000, maxMemoryMB: 512, maxPoints: 1_000_000 };

export interface InitOptions {
  readonly wasmUrl?: string;
  readonly limits: ResourceLimits;
}

export interface RunRequest {
  readonly analysis: AnalysisKind;
}

export type InputValue = number | boolean | string;

/** Estado observable para la UI: tensiones de nodo, estado de pines, LEDs, bobinas... */
export interface StateSnapshot {
  readonly timeSeconds: number;
  readonly values: Readonly<Record<string, number | boolean>>;
}

export interface EngineError {
  readonly code: 'INIT_FAILED' | 'LOAD_FAILED' | 'RUN_FAILED' | 'TIMEOUT' | 'ABORTED' | 'CRASHED' | 'PROTOCOL';
  readonly message: string;
  readonly detail?: string;
}

export type SimulationEvent<T> =
  | { readonly type: 'progress'; readonly fraction: number }
  | { readonly type: 'log'; readonly stream: 'stdout' | 'stderr'; readonly text: string }
  | { readonly type: 'partial'; readonly data: T }
  | { readonly type: 'state'; readonly snapshot: StateSnapshot }
  | { readonly type: 'serial'; readonly port: number; readonly bytes: Uint8Array }
  | { readonly type: 'diagnostic'; readonly diagnostic: Diagnostic }
  | { readonly type: 'done'; readonly result: T }
  | { readonly type: 'error'; readonly error: EngineError };

/** Lo que implementa cada motor DENTRO de su Worker. */
export interface SimulationEngine<TInput, TResult> {
  init(options: InitOptions): Promise<void>;
  /** Valida y prepara la entrada; no ejecuta. Devuelve diagnósticos. */
  load(input: TInput): Promise<readonly Diagnostic[]>;
  run(request: RunRequest): AsyncIterable<SimulationEvent<TResult>>;
  step?(dtSeconds: number): Promise<StateSnapshot>;
  /**
   * Cambia una entrada mientras el motor corre (pulsador, potenciómetro, bytes del
   * monitor serie...). `signal` la identifica, por ejemplo `press:<componente>`.
   */
  setInput?(signal: string, value: InputValue): void;
  stop(): void;
  dispose(): Promise<void>;
}

/** Superficie mínima de un Worker; permite probar el cliente sin navegador. */
export interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent) => void): void;
  addEventListener(type: 'error', listener: (ev: ErrorEvent) => void): void;
  terminate(): void;
}

export interface EngineDescriptor {
  readonly id: EngineId;
  readonly version: string;
  readonly capabilities: EngineCapabilities;
  readonly createWorker: () => WorkerLike;
}
