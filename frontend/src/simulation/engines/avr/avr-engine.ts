import { MnaError, type AnalogCircuit, type McuBinding } from '@elab/analog';
import { ArduinoSimulation, BOARDS, CosimError, HexError, parseIntelHex, type CosimSnapshot } from '@elab/arduino';
import type { Diagnostic } from '@elab/netlist';
import type { InitOptions, InputValue, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';
import { defaultClock, type RealtimeClock } from '../realtime-clock';

export interface RealtimeInput {
  readonly circuit: AnalogCircuit;
  /** Programa de cada placa en formato Intel HEX, por id de componente. */
  readonly programs: Readonly<Record<string, string>>;
}

/** Fotograma que el motor envía unas 30 veces por segundo mientras corre. */
export interface RealtimeFrame extends CosimSnapshot {
  /** Segundos simulados por segundo real en el último intervalo (1 = tiempo real). */
  readonly speed: number;
  /** Velocidad pedida por el usuario (1 = tiempo real, 0.1 = cámara lenta ×10). */
  readonly rate: number;
  /** En pausa: el tiempo simulado no avanza salvo con un paso. */
  readonly paused: boolean;
}

/** Límites de la velocidad pedida: de cámara lenta ×1000 a ×10 más rápido que el real. */
export const MIN_RATE = 0.001;
export const MAX_RATE = 10;
/** Paso más largo que se puede pedir de una vez. */
export const MAX_STEP_S = 1;

const FRAME_MS = 33;
/** Tiempo de CPU máximo por vuelta antes de ceder el control. */
const SLICE_MS = 12;
/** Si el motor se retrasa más que esto, deja de intentar recuperarlo y lo indica. */
const MAX_LAG_S = 0.25;
/** En pausa se manda un fotograma de vez en cuando para que el cliente sepa que el motor vive. */
const PAUSED_FRAME_MS = 500;

/** Imagen de la flash de una placa, o el diagnóstico de por qué no se puede cargar. */
function programFlash(m: McuBinding, text: string | undefined): Uint8Array | Diagnostic {
  const targets = [{ componentId: m.componentId }];
  const board = BOARDS[m.board];
  if (!board) return { source: 'circuit', severity: 'error', code: 'UNSUPPORTED_BOARD', message: `${m.ref}: placa no soportada.`, targets };
  if (text === undefined || text.trim() === '') {
    return { source: 'code', severity: 'error', code: 'NO_PROGRAM', message: `${m.ref}: no tiene programa. Elige un ejemplo o carga un archivo .hex.`, targets };
  }
  try {
    return parseIntelHex(text, board.flashBytes);
  } catch (e) {
    if (!(e instanceof HexError)) throw e;
    return { source: 'code', severity: 'error', code: 'BAD_HEX', message: `${m.ref}: el programa no es válido. ${e.message}`, targets };
  }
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
  #paused = false;
  #rate = 1;
  /** Segundos simulados que quedan por avanzar del paso pedido en pausa. */
  #stepLeft = 0;
  /** Hay que reanclar el reloj: cambió la velocidad o se salió de la pausa. */
  #reanchor = false;
  /** Hay un fotograma pendiente de mandar ya (al pausar o al acabar un paso). */
  #frameDue = false;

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
    // Sin placas también vale: el circuito corre en tiempo real con sus mandos (pulsadores, potenciómetros).
    for (const m of mcus) {
      const flash = programFlash(m, input.programs[m.componentId]);
      if (flash instanceof Uint8Array) flashes.set(m.componentId, flash);
      else diagnostics.push(flash);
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
        if (this.#reanchor) {
          this.#reanchor = false;
          wall0 = start;
          sim0 = sim.time;
          frameWall = start;
          frameSim = sim.time;
        }
        if (this.#paused) {
          // Solo avanza lo que quede del paso pedido, sin mirar el reloj.
          while (this.#stepLeft > 1e-12 && clock.now() - start < SLICE_MS && !this.#stopped) {
            const dt = Math.min(0.002, this.#stepLeft);
            const before = sim.time;
            sim.run(dt);
            this.#stepLeft = Math.max(0, this.#stepLeft - (sim.time - before || dt));
            if (this.#stepLeft <= 1e-12) this.#frameDue = true;
          }
          const now = clock.now();
          if (this.#frameDue || now - frameWall >= PAUSED_FRAME_MS) {
            this.#frameDue = false;
            yield* this.#emit(sim, 0);
            frameWall = now;
            frameSim = sim.time;
          }
          if (this.#stepLeft > 1e-12) await clock.yieldNow();
          else await clock.sleep(8);
          continue;
        }
        let target = sim0 + ((start - wall0) / 1000) * this.#rate;
        if (target - sim.time > MAX_LAG_S * Math.max(1, this.#rate)) {
          // El equipo no llega: se reancla el reloj y se sigue a la velocidad posible.
          wall0 = start;
          sim0 = sim.time;
          target = sim.time;
        }
        while (sim.time < target && clock.now() - start < SLICE_MS && !this.#stopped) {
          sim.run(Math.min(0.002, target - sim.time));
        }
        const now = clock.now();
        if (this.#frameDue || now - frameWall >= FRAME_MS) {
          this.#frameDue = false;
          yield* this.#emit(sim, now > frameWall ? (sim.time - frameSim) / ((now - frameWall) / 1000) : 0);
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
    const frame: RealtimeFrame = { ...sim.snapshot(), speed, rate: this.#rate, paused: this.#paused };
    yield final ? { type: 'done', result: frame } : { type: 'partial', data: frame };
  }

  /**
   * Entradas: `press:<id>` (pulsador o interruptor, booleano), `pot:<id>` (posición de 0 a
   * 1), `sensor:<id>` (lx o °C que mide un sensor) y `serial:<id>` (texto para el puerto
   * serie de la placa). Mandos de la ejecución: `control:pause` (booleano),
   * `control:rate` (velocidad, 1 = tiempo real) y `control:step` (segundos que avanzar; si
   * corría, se pausa antes).
   */
  setInput(signal: string, value: InputValue): void {
    const sep = signal.indexOf(':');
    const kind = signal.slice(0, sep);
    const id = signal.slice(sep + 1);
    if (kind === 'control') {
      this.#control(id, value);
      return;
    }
    const sim = this.#sim;
    if (!sim) return;
    if (kind === 'press' && typeof value === 'boolean') sim.setClosed(id, value);
    else if (kind === 'pot' && typeof value === 'number') sim.setPosition(id, value);
    else if (kind === 'sensor' && typeof value === 'number') sim.setSensor(id, value);
    else if (kind === 'serial' && typeof value === 'string') sim.serialWrite(id, new TextEncoder().encode(value));
  }

  #control(command: string, value: InputValue): void {
    if (command === 'pause' && typeof value === 'boolean') {
      if (value === this.#paused) return;
      this.#paused = value;
      this.#stepLeft = 0;
      this.#reanchor = true;
      this.#frameDue = true;
    } else if (command === 'rate' && typeof value === 'number' && Number.isFinite(value)) {
      this.#rate = Math.min(MAX_RATE, Math.max(MIN_RATE, value));
      this.#reanchor = true;
      this.#frameDue = true;
    } else if (command === 'step' && typeof value === 'number' && Number.isFinite(value) && value > 0) {
      if (!this.#paused) {
        this.#paused = true;
        this.#reanchor = true;
      }
      this.#stepLeft = Math.min(MAX_STEP_S, this.#stepLeft + value);
    }
  }

  stop(): void {
    this.#stopped = true;
  }

  async dispose(): Promise<void> {
    this.#stopped = true;
    this.#sim = null;
  }
}
