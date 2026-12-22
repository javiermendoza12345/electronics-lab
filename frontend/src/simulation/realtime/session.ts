import type { AnalogCircuit } from '@elab/analog';
import type { DebugCommand, WebRequest } from '@elab/arduino';
import type { Diagnostic } from '@elab/netlist';
import { DEFAULT_LIMITS, type SimulationEvent, type WorkerLike } from '../core/engine';
import { EngineClient, EngineClientError } from '../core/engine-client';
import type { PublishRequest, RealtimeFrame, RealtimeInput } from '../engines/avr/avr-engine';

export interface RealtimeHandlers {
  readonly onFrame: (frame: RealtimeFrame) => void;
  /** Bytes que una placa envió por el puerto serie. */
  readonly onSerial: (componentId: string, bytes: Uint8Array) => void;
  /** La ejecución terminó: `error` es null si se detuvo a petición. */
  readonly onEnd: (error: { message: string; detail?: string } | null) => void;
}

type RunError = { readonly message: string; readonly detail?: string };

/** Error de la ejecución para la interfaz; parar a petición no es un error. */
function runError(e: { readonly code: string; readonly message: string; readonly detail?: string | undefined }): RunError | null {
  if (e.code === 'ABORTED') return null;
  return e.detail ? { message: e.message, detail: e.detail } : { message: e.message };
}

export class RealtimeLoadError extends Error {
  constructor(readonly diagnostics: readonly Diagnostic[]) {
    super(diagnostics[0]?.message ?? 'No se pudo preparar la simulación.');
    this.name = 'RealtimeLoadError';
  }
}

/**
 * Una ejecución en tiempo real de placas con su circuito. Crea su propio Worker
 * (avr8js + MNA) y lo libera al terminar; las entradas del usuario llegan sin esperar.
 */
export class RealtimeSession {
  readonly #client: EngineClient<RealtimeInput, RealtimeFrame>;
  #order: readonly string[] = [];
  #running = false;

  constructor(createWorker: () => WorkerLike) {
    // 10 s sin ningún fotograma = motor colgado (un bucle infinito en el Worker, por ejemplo).
    this.#client = new EngineClient(createWorker(), { ...DEFAULT_LIMITS, maxWallTimeMs: 10_000 });
  }

  get running(): boolean {
    return this.#running;
  }

  /** Prepara el circuito y los programas; lanza RealtimeLoadError con los diagnósticos. */
  async load(circuit: AnalogCircuit, programs: Readonly<Record<string, string>>, debug: RealtimeInput['debug'] = {}): Promise<void> {
    try {
      await this.#client.init();
      const diagnostics = await this.#client.load({ circuit, programs, debug });
      if (diagnostics.some((d) => d.severity === 'error')) throw new RealtimeLoadError(diagnostics);
    } catch (e) {
      this.dispose();
      if (e instanceof EngineClientError) throw new RealtimeLoadError([{ source: 'engine', severity: 'error', code: e.error.code, message: e.message, targets: [] }]);
      throw e;
    }
    this.#order = (circuit.mcus ?? []).map((m) => m.componentId);
  }

  /** Arranca y entrega fotogramas hasta stop(); no espera a que termine. */
  start(handlers: RealtimeHandlers): void {
    this.#running = true;
    void (async () => {
      let error: RunError | null = null;
      for await (const event of this.#client.run({ analysis: 'interactive' })) {
        if (event.type === 'error') error = runError(event.error);
        else this.#deliver(event, handlers);
      }
      this.#running = false;
      this.dispose();
      handlers.onEnd(error);
    })();
  }

  #deliver(event: SimulationEvent<RealtimeFrame>, handlers: RealtimeHandlers): void {
    if (event.type === 'partial') handlers.onFrame(event.data);
    else if (event.type === 'done') handlers.onFrame(event.result);
    else if (event.type === 'serial') {
      const id = this.#order[event.port];
      if (id !== undefined) handlers.onSerial(id, event.bytes);
    }
  }

  press(componentId: string, closed: boolean): void {
    this.#client.setInput(`press:${componentId}`, closed);
  }

  setPot(componentId: string, position: number): void {
    this.#client.setInput(`pot:${componentId}`, position);
  }

  /** Magnitud que mide un sensor: lx de una LDR o °C de un termistor o un LM75. */
  setSensor(componentId: string, value: number): void {
    this.#client.setInput(`sensor:${componentId}`, value);
  }

  sendSerial(componentId: string, text: string): void {
    this.#client.setInput(`serial:${componentId}`, text);
  }

  /** Líneas del programa de una placa donde debe detenerse. */
  setBreakpoints(componentId: string, lines: readonly number[]): void {
    this.#client.setInput(`breakpoints:${componentId}`, lines.join(','));
  }

  debug(componentId: string, command: DebugCommand): void {
    this.#client.setInput(`debug:${componentId}`, command);
  }

  /** Registra los flancos de los pines de una placa (llegan en cada fotograma), o deja de hacerlo. */
  captureLogic(componentId: string, on: boolean): void {
    this.#client.setInput(`logic:${componentId}`, on);
  }

  /** Enciende o apaga el router de la red WiFi simulada. */
  setRouter(on: boolean): void {
    this.#client.setInput('wifi:router', on);
  }

  /** Pide una página de la red simulada; la respuesta llega en un fotograma. */
  browse(request: WebRequest): void {
    this.#client.setInput('wifi:browse', JSON.stringify(request));
  }

  publishMqtt(message: PublishRequest): void {
    this.#client.setInput('wifi:publish', JSON.stringify(message));
  }

  /** Congela el tiempo simulado; las entradas se aplican al reanudar o al dar un paso. */
  pause(): void {
    this.#client.setInput('control:pause', true);
  }

  resume(): void {
    this.#client.setInput('control:pause', false);
  }

  /** Avanza `seconds` de tiempo simulado y se queda en pausa. */
  step(seconds: number): void {
    this.#client.setInput('control:step', seconds);
  }

  /** Velocidad pedida: 1 = tiempo real, 0.1 = diez veces más despacio. */
  setRate(rate: number): void {
    this.#client.setInput('control:rate', rate);
  }

  stop(): void {
    this.#client.stop();
  }

  dispose(): void {
    if (this.#client.alive) this.#client.abort('Simulación en tiempo real terminada.');
  }
}
