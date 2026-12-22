import { MnaError, type AnalogCircuit, type McuBinding } from '@elab/analog';
import { ArduinoSimulation, BOARDS, CosimError, HexError, parseIntelHex, type CosimSnapshot, type DebugCommand, type DebugInfo, type DebugPause, type LogicEdges, type MicroPythonVm, type NetworkReport, type WebRequest } from '@elab/arduino';
import type { Diagnostic } from '@elab/netlist';
import type { InitOptions, InputValue, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';
import type { MicroPythonLoader } from '../micropython/loader';
import { defaultClock, type RealtimeClock } from '../realtime-clock';

export interface RealtimeInput {
  readonly circuit: AnalogCircuit;
  /** Programa de cada placa, por id de componente: Intel HEX, o el texto de main.py en las de MicroPython. */
  readonly programs: Readonly<Record<string, string>>;
  /** Placas que se ejecutan con el depurador; las de Arduino, con la información de su compilación. */
  readonly debug?: Readonly<Record<string, DebugInfo | true>>;
}

/** Fotograma que el motor envía unas 30 veces por segundo mientras corre. */
export interface RealtimeFrame extends CosimSnapshot {
  /** Segundos simulados por segundo real en el último intervalo (1 = tiempo real). */
  readonly speed: number;
  /** Velocidad pedida por el usuario (1 = tiempo real, 0.1 = cámara lenta ×10). */
  readonly rate: number;
  /** En pausa: el tiempo simulado no avanza salvo con un paso. */
  readonly paused: boolean;
  /** Dónde ha detenido el depurador un programa, si lo ha hecho. */
  readonly halt: (DebugPause & { readonly componentId: string }) | null;
  /** Flancos de los pines de la placa que mira el analizador lógico. */
  readonly logic: (LogicEdges & { readonly componentId: string }) | null;
  /** Red WiFi simulada, si alguna placa tiene WiFi, y lo ocurrido desde el fotograma anterior. */
  readonly network: NetworkReport | null;
}

/** Mensaje que se publica desde el panel MQTT. */
export interface PublishRequest {
  readonly topic: string;
  readonly payload: string;
  readonly retain: boolean;
}

const DEBUG_COMMANDS: ReadonlySet<string> = new Set<DebugCommand>(['continue', 'into', 'over', 'out', 'pause']);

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

/** Programa de una placa en bytes, o el diagnóstico de por qué no se puede cargar. */
function programBytes(m: McuBinding, text: string | undefined): Uint8Array | Diagnostic {
  const targets = [{ componentId: m.componentId }];
  const board = BOARDS[m.board];
  if (!board) return { source: 'circuit', severity: 'error', code: 'UNSUPPORTED_BOARD', message: `${m.ref}: placa no soportada.`, targets };
  if (text === undefined || text.trim() === '') {
    return { source: 'code', severity: 'error', code: 'NO_PROGRAM', message: `${m.ref}: no tiene programa. Escríbelo o elige un ejemplo.`, targets };
  }
  if (board.language === 'micropython') return new TextEncoder().encode(text);
  try {
    return parseIntelHex(text, board.flashBytes);
  } catch (e) {
    if (!(e instanceof HexError)) throw e;
    return { source: 'code', severity: 'error', code: 'BAD_HEX', message: `${m.ref}: el programa no es válido. ${e.message}`, targets };
  }
}

/**
 * Co-simulación en tiempo real de placas (avr8js o MicroPython) con el circuito (solver MNA),
 * dentro de un Worker. Avanza el tiempo simulado al ritmo del reloj real; si el equipo no
 * da para tanto, va más despacio y lo dice con `speed`, en vez de saltarse tiempo.
 */
export class AvrEngine implements SimulationEngine<RealtimeInput, RealtimeFrame> {
  readonly #clock: () => RealtimeClock;
  readonly #micropython: MicroPythonLoader | null;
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

  constructor(options: { readonly clock?: () => RealtimeClock; readonly micropython?: MicroPythonLoader } = {}) {
    this.#clock = options.clock ?? defaultClock;
    this.#micropython = options.micropython ?? null;
  }

  async init(_options: InitOptions): Promise<void> {
    // avr8js va dentro del propio Worker; MicroPython se descarga al cargar una placa que lo use.
  }

  async load(input: RealtimeInput): Promise<readonly Diagnostic[]> {
    this.#sim = null;
    const diagnostics: Diagnostic[] = [];
    const programs = new Map<string, Uint8Array>();
    const mcus = input.circuit.mcus ?? [];
    // Sin placas también vale: el circuito corre en tiempo real con sus mandos (pulsadores, potenciómetros).
    for (const m of mcus) {
      const program = programBytes(m, input.programs[m.componentId]);
      if (program instanceof Uint8Array) programs.set(m.componentId, program);
      else diagnostics.push(program);
    }
    if (diagnostics.length > 0) return diagnostics;
    let micropython: ReadonlyMap<string, MicroPythonVm>;
    try {
      micropython = await this.#interpreters(mcus);
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      return [{ source: 'engine', severity: 'error', code: 'MICROPYTHON_UNAVAILABLE', message: `No se pudo cargar MicroPython: ${detail}. Hace falta conexión a internet la primera vez.`, targets: [] }];
    }
    try {
      this.#sim = new ArduinoSimulation(input.circuit, programs, { micropython, debug: new Map(Object.entries(input.debug ?? {})) });
    } catch (e) {
      if (e instanceof CosimError || e instanceof MnaError) {
        return [{ source: 'engine', severity: 'error', code: 'COSIM_FAILED', message: e.message, targets: [] }];
      }
      throw e;
    }
    this.#mcuOrder = mcus.map((m) => m.componentId);
    return [];
  }

  /** Un intérprete de MicroPython para cada placa que lo usa. */
  async #interpreters(mcus: readonly McuBinding[]): Promise<ReadonlyMap<string, MicroPythonVm>> {
    const out = new Map<string, MicroPythonVm>();
    for (const m of mcus) {
      if (BOARDS[m.board]?.language === 'micropython' && this.#micropython) out.set(m.componentId, await this.#micropython(m.board));
    }
    return out;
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
        if (this.#paused || sim.paused) {
          // Solo avanza lo que quede del paso pedido, sin mirar el reloj.
          while (this.#stepLeft > 1e-12 && !sim.paused && clock.now() - start < SLICE_MS && !this.#stopped) {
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
          this.#reanchor = !this.#paused;
          if (this.#stepLeft > 1e-12 && !sim.paused) await clock.yieldNow();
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
        while (sim.time < target && !sim.paused && clock.now() - start < SLICE_MS && !this.#stopped) {
          sim.run(Math.min(0.002, target - sim.time));
        }
        // El depurador acaba de detener el programa: se enseña ya.
        if (sim.paused) this.#frameDue = true;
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
    const frame: RealtimeFrame = { ...sim.snapshot(), speed, rate: this.#rate, paused: this.#paused, halt: sim.paused, logic: sim.takeLogic(), network: sim.network?.report() ?? null };
    yield final ? { type: 'done', result: frame } : { type: 'partial', data: frame };
  }

  /**
   * Entradas: `press:<id>` (pulsador o interruptor, booleano), `pot:<id>` (posición de 0 a
   * 1), `sensor:<id>` (lx o °C que mide un sensor) y `serial:<id>` (texto para el puerto
   * serie de la placa). Mandos de la ejecución: `control:pause` (booleano),
   * `control:rate` (velocidad, 1 = tiempo real) y `control:step` (segundos que avanzar; si
   * corría, se pausa antes). Depurador: `breakpoints:<id>` (líneas separadas por comas) y
   * `debug:<id>` (una orden). Analizador lógico: `logic:<id>` (mirar esa placa o dejar de hacerlo).
   * Red WiFi: `wifi:router` (encendido o apagado), `wifi:browse` y `wifi:publish` (petición web y
   * mensaje MQTT, en JSON).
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
    else if (kind === 'wifi') this.#wifi(sim, id, value);
    else if (kind === 'logic') sim.captureLogic(value === true ? id : null);
    else if (typeof value === 'string') this.#debug(sim, kind, id, value);
  }

  #wifi(sim: ArduinoSimulation, command: string, value: InputValue): void {
    if (command === 'router') sim.network?.setRouter(value === true);
    else if (command === 'browse' && typeof value === 'string') sim.network?.browse(JSON.parse(value) as WebRequest);
    else if (command === 'publish' && typeof value === 'string') {
      const { topic, payload, retain } = JSON.parse(value) as PublishRequest;
      sim.network?.publish(topic, payload, retain);
    }
  }

  #debug(sim: ArduinoSimulation, kind: string, id: string, value: string): void {
    if (kind === 'breakpoints') sim.setBreakpoints(id, value.split(',').map(Number).filter((n) => n > 0));
    else if (kind === 'debug' && DEBUG_COMMANDS.has(value)) {
      sim.debugCommand(id, value as DebugCommand);
      // Avanzar por el programa también quita la pausa del tiempo.
      if (value !== 'pause') this.#paused = false;
      this.#reanchor = true;
    }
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
