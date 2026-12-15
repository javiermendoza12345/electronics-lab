import { MnaError, type AnalogCircuit } from '@elab/analog';
import { ArduinoSimulation, BOARDS, CosimError, HexError, parseIntelHex, type CosimSnapshot } from '@elab/arduino';
import type { Diagnostic } from '@elab/netlist';
import type { InitOptions, InputValue, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';

export interface RealtimeInput {
  readonly circuit: AnalogCircuit;
  /** Programa de cada placa en formato Intel HEX, por id de componente. */
  readonly programs: Readonly<Record<string, string>>;
}

/** Fotograma que el motor envía unas 30 veces por segundo mientras corre. */
export interface RealtimeFrame extends CosimSnapshot {
  /** Segundos simulados por segundo real en el último intervalo (1 = tiempo real). */
  readonly speed: number;
}

export interface RealtimeClock {
  readonly now: () => number;
  /** Cede el control al bucle de eventos (para recibir entradas y la orden de parar). */
  readonly yieldNow: () => Promise<void>;
  readonly sleep: (ms: number) => Promise<void>;
}

const FRAME_MS = 33;
/** Tiempo de CPU máximo por vuelta antes de ceder el control. */
const SLICE_MS = 12;
/** Si el motor se retrasa más que esto, deja de intentar recuperarlo y lo indica. */
const MAX_LAG_S = 0.25;

function defaultClock(): RealtimeClock {
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  return {
    now: () => performance.now(),
    yieldNow: () =>
      new Promise((resolve) => {
        waiting.push(resolve);
        channel.port2.postMessage(null);
      }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/**
 * Co-simulación en tiempo real de placas Arduino (avr8js) con el circuito (solver MNA),
 * dentro de un Worker. Avanza el tiempo simulado al ritmo del reloj real; si el equipo no
 * da para tanto, va más despacio y lo dice con `speed`, en vez de saltarse tiempo.
 */
export class AvrEngine implements SimulationEngine<RealtimeInput, RealtimeFrame> {
  readonly #clock: () => RealtimeClock;
  #sim: ArduinoSimulation | null = null;
  #mcuOrder: readonly string[] = [];
  #stopped = false;

  constructor(clock: () => RealtimeClock = defaultClock) {
    this.#clock = clock;
  }

  async init(_options: InitOptions): Promise<void> {
    // Nada que descargar: avr8js va dentro del propio Worker.
  }

  async load(input: RealtimeInput): Promise<readonly Diagnostic[]> {
    this.#sim = null;
    const diagnostics: Diagnostic[] = [];
    const flashes = new Map<string, Uint8Array>();
    const mcus = input.circuit.mcus ?? [];
    if (mcus.length === 0) {
      return [{ source: 'circuit', severity: 'error', code: 'NO_BOARD', message: 'No hay ninguna placa con microcontrolador en el circuito.', targets: [] }];
    }
    for (const m of mcus) {
      const board = BOARDS[m.board];
      const text = input.programs[m.componentId];
      if (!board) {
        diagnostics.push({ source: 'circuit', severity: 'error', code: 'UNSUPPORTED_BOARD', message: `${m.ref}: placa no soportada.`, targets: [{ componentId: m.componentId }] });
      } else if (text === undefined || text.trim() === '') {
        diagnostics.push({
          source: 'code',
          severity: 'error',
          code: 'NO_PROGRAM',
          message: `${m.ref}: no tiene programa. Elige un ejemplo o carga un archivo .hex.`,
          targets: [{ componentId: m.componentId }],
        });
      } else {
        try {
          flashes.set(m.componentId, parseIntelHex(text, board.flashBytes));
        } catch (e) {
          if (!(e instanceof HexError)) throw e;
          diagnostics.push({ source: 'code', severity: 'error', code: 'BAD_HEX', message: `${m.ref}: el programa no es válido. ${e.message}`, targets: [{ componentId: m.componentId }] });
        }
      }
    }
    if (diagnostics.length > 0) return diagnostics;
    try {
      this.#sim = new ArduinoSimulation(input.circuit, flashes);
    } catch (e) {
      if (e instanceof CosimError || e instanceof MnaError) {
        return [{ source: 'engine', severity: 'error', code: 'COSIM_FAILED', message: e.message, targets: [] }];
      }
      throw e;
    }
    this.#mcuOrder = mcus.map((m) => m.componentId);
    return [];
  }

  run(_request: RunRequest): AsyncIterable<SimulationEvent<RealtimeFrame>> {
    return this.#loop();
  }

  async *#loop(): AsyncGenerator<SimulationEvent<RealtimeFrame>> {
    const sim = this.#sim;
    if (!sim) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'No hay un circuito cargado.' } };
      return;
    }
    const clock = this.#clock();
    this.#stopped = false;
    let wall0 = clock.now();
    let sim0 = sim.time;
    let frameWall = wall0;
    let frameSim = sim.time;
    try {
      while (!this.#stopped) {
        const start = clock.now();
        let target = sim0 + (start - wall0) / 1000;
        if (target - sim.time > MAX_LAG_S) {
          // El equipo no llega: se reancla el reloj y se sigue a la velocidad posible.
          wall0 = start;
          sim0 = sim.time;
          target = sim.time;
        }
        while (sim.time < target && clock.now() - start < SLICE_MS && !this.#stopped) {
          sim.run(Math.min(0.002, target - sim.time));
        }
        const now = clock.now();
        if (now - frameWall >= FRAME_MS) {
          yield* this.#emit(sim, (sim.time - frameSim) / ((now - frameWall) / 1000));
          frameWall = now;
          frameSim = sim.time;
        }
        if (sim.time >= target) await clock.sleep(4);
        else await clock.yieldNow();
      }
      yield* this.#emit(sim, 0, true);
    } catch (e) {
      if (e instanceof MnaError) {
        yield { type: 'error', error: { code: 'RUN_FAILED', message: e.message, detail: e.code } };
        return;
      }
      throw e;
    }
  }

  *#emit(sim: ArduinoSimulation, speed: number, final = false): Generator<SimulationEvent<RealtimeFrame>> {
    for (const [id, bytes] of sim.takeSerial()) yield { type: 'serial', port: this.#mcuOrder.indexOf(id), bytes };
    const frame: RealtimeFrame = { ...sim.snapshot(), speed };
    yield final ? { type: 'done', result: frame } : { type: 'partial', data: frame };
  }

  /**
   * Entradas: `press:<id>` (pulsador o interruptor, booleano), `pot:<id>` (posición de 0 a
   * 1) y `serial:<id>` (texto para el puerto serie de la placa).
   */
  setInput(signal: string, value: InputValue): void {
    const sim = this.#sim;
    if (!sim) return;
    const sep = signal.indexOf(':');
    const kind = signal.slice(0, sep);
    const id = signal.slice(sep + 1);
    if (kind === 'press' && typeof value === 'boolean') sim.setClosed(id, value);
    else if (kind === 'pot' && typeof value === 'number') sim.setPosition(id, value);
    else if (kind === 'serial' && typeof value === 'string') sim.serialWrite(id, new TextEncoder().encode(value));
  }

  stop(): void {
    this.#stopped = true;
  }

  async dispose(): Promise<void> {
    this.#stopped = true;
    this.#sim = null;
  }
}
