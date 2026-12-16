import type { Diagnostic } from '@elab/netlist';
import { FB_TYPES, PROCESSES, PlcCompileError, PlcRuntime, PlcRuntimeError, compilePlc, type CompiledPlc, type ProcessModel } from '@elab/plc';
import type { PlcProgram } from '@elab/schema';
import type { InitOptions, InputValue, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';
import { defaultClock, type RealtimeClock } from '../realtime-clock';

export interface PlcInput {
  readonly program: PlcProgram;
}

/** Valor de una variable o de una salida de bloque de función, para la tabla de supervisión. */
export interface PlcWatch {
  readonly name: string;
  readonly type: string;
  readonly value: number;
}

/** Fotograma que el motor envía unas 30 veces por segundo mientras el PLC está en RUN. */
export interface PlcFrame {
  /** Tiempo del PLC en ms (avanza cycleMs por ciclo). */
  readonly timeMs: number;
  readonly scans: number;
  /** Bits de entrada y salida (%IX0.0 = bit 0 … %IX1.7 = bit 15). */
  readonly inputs: number;
  readonly outputs: number;
  readonly watch: readonly PlcWatch[];
  /** Ladder: corriente a la salida de cada celda, por «escalón:fila:columna» (desde 1). */
  readonly power: Readonly<Record<string, number>>;
  /** Magnitudes del proceso visual (velocidad del motor, nivel…). */
  readonly process: Readonly<Record<string, number>>;
  /** Tiempo del PLC por segundo real (1 = tiempo real). */
  readonly speed: number;
  /** Fallo que paró el PLC (división por cero, perro guardián), con la celda o el bloque si los hay. */
  readonly fault: { readonly message: string; readonly element: string | null } | null;
}

const FRAME_MS = 33;
const SLICE_MS = 12;
const MAX_LAG_MS = 250;
const HIDDEN = '__';
/** Variable oculta con la corriente de una celda de Ladder: __L<escalón>_<fila>_<columna>. */
const LADDER_TEMP = /^__L(\d+)_(\d+)_(\d+)$/;

export function compileDiagnostics(e: PlcCompileError): Diagnostic[] {
  return e.diagnostics.map((d) => ({
    source: 'code',
    severity: 'error',
    code: 'PLC_COMPILE',
    message: d.message,
    targets: [{ ...(d.line ? { line: d.line } : {}), ...(d.element ? { file: d.element } : {}) }],
  }));
}

/**
 * PLC en un Worker: ciclo de escaneo determinista (el tiempo del PLC avanza exactamente un
 * periodo por ciclo) al ritmo del reloj real, con el proceso visual avanzando a la vez.
 */
export class PlcEngine implements SimulationEngine<PlcInput, PlcFrame> {
  readonly #clock: () => RealtimeClock;
  #compiled: CompiledPlc | null = null;
  #runtime: PlcRuntime | null = null;
  #process: ProcessModel | null = null;
  readonly #operator = new Map<number, boolean>();
  #stopped = false;

  constructor(clock: () => RealtimeClock = defaultClock) {
    this.#clock = clock;
  }

  async init(_options: InitOptions): Promise<void> {
    // Nada que descargar: el intérprete es TypeScript.
  }

  async load(input: PlcInput): Promise<readonly Diagnostic[]> {
    this.#runtime = null;
    try {
      this.#compiled = compilePlc(input.program);
    } catch (e) {
      if (e instanceof PlcCompileError) return compileDiagnostics(e);
      throw e;
    }
    this.#runtime = new PlcRuntime(this.#compiled.program, { cycleMs: input.program.cycleMs });
    this.#process = input.program.process === 'none' ? null : (PROCESSES.get(input.program.process)?.create() ?? null);
    this.#operator.clear();
    return [];
  }

  run(_request: RunRequest): AsyncIterable<SimulationEvent<PlcFrame>> {
    return this.#loop();
  }

  async *#loop(): AsyncGenerator<SimulationEvent<PlcFrame>> {
    const rt = this.#runtime;
    if (!rt) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'No hay un programa cargado.' } };
      return;
    }
    const clock = this.#clock();
    this.#stopped = false;
    let wall0 = clock.now();
    let plc0 = rt.time;
    let frameWall = wall0;
    let framePlc = rt.time;
    let fault: PlcFrame['fault'] = null;
    while (!this.#stopped && !fault) {
      const start = clock.now();
      let target = plc0 + (start - wall0);
      if (target - rt.time > MAX_LAG_MS) {
        wall0 = start;
        plc0 = rt.time;
        target = rt.time;
      }
      while (rt.time < target && clock.now() - start < SLICE_MS && !this.#stopped) {
        fault = this.#scan(rt);
        if (fault) break;
      }
      const now = clock.now();
      if (now - frameWall >= FRAME_MS || fault) {
        yield { type: 'partial', data: this.#frame(rt, (rt.time - framePlc) / Math.max(1, now - frameWall), fault) };
        frameWall = now;
        framePlc = rt.time;
      }
      if (fault) break;
      if (rt.time >= target) await clock.sleep(4);
      else await clock.yieldNow();
    }
    yield { type: 'done', result: this.#frame(rt, 0, fault) };
  }

  /** Un ciclo: entradas del proceso, programa, y el proceso avanza con las salidas. */
  #scan(rt: PlcRuntime): PlcFrame['fault'] {
    const io = this.#process?.inputs(this.#operator) ?? { bits: operatorOnly(this.#operator), words: [] };
    io.bits.forEach((b, i) => rt.setInput(i, b));
    io.words.forEach((w, i) => rt.setInputWord(i, w));
    try {
      rt.scan();
    } catch (e) {
      if (!(e instanceof PlcRuntimeError)) throw e;
      return { message: e.message, element: this.#compiled?.elementOf(e.line) ?? null };
    }
    this.#process?.step(rt.cycleMs, (i) => rt.output(i));
    return null;
  }

  #frame(rt: PlcRuntime, speed: number, fault: PlcFrame['fault']): PlcFrame {
    const program = this.#compiled?.program;
    const watch: PlcWatch[] = [];
    const power: Record<string, number> = {};
    for (const v of program?.variables ?? []) {
      const cell = LADDER_TEMP.exec(v.name);
      if (cell) power[`${cell[1]}:${cell[2]}:${cell[3]}`] = rt.read(v.slot);
      else if (!v.name.startsWith(HIDDEN)) watch.push({ name: v.name, type: v.type, value: rt.read(v.slot) });
    }
    for (const inst of program?.instances ?? []) {
      if (inst.name.startsWith(HIDDEN)) continue;
      // Q y ET de los temporizadores, Q y CV de los contadores: los campos 2 y siguientes de salida.
      const fields = instanceOutputs(inst.type);
      for (const [name, offset, type] of fields) watch.push({ name: `${inst.name}.${name}`, type, value: rt.read(inst.base + offset) });
    }
    let inputs = 0;
    for (let i = 0; i < 16; i++) if (rt.read(i) === 1) inputs |= 1 << i;
    return { timeMs: rt.time, scans: rt.scans, inputs, outputs: rt.outputMask(), watch, power, process: { ...(this.#process?.state ?? {}) }, speed, fault };
  }

  /** Entradas: `op:<bit>` con el estado del mando del operador (pulsado o interruptor cerrado). */
  setInput(signal: string, value: InputValue): void {
    const m = /^op:(\d+)$/.exec(signal);
    if (m && typeof value === 'boolean') this.#operator.set(Number(m[1]), value);
  }

  stop(): void {
    this.#stopped = true;
  }

  async dispose(): Promise<void> {
    this.#stopped = true;
    this.#runtime = null;
  }
}

/** Sin proceso, cada mando del operador es directamente su bit de entrada. */
function operatorOnly(operator: ReadonlyMap<number, boolean>): boolean[] {
  const bits = Array.from({ length: 16 }, () => false);
  for (const [i, v] of operator) if (i >= 0 && i < 16) bits[i] = v;
  return bits;
}

const OUTPUT_FIELDS = new Map<string, [string, number, string][]>();

function instanceOutputs(type: string): [string, number, string][] {
  let cached = OUTPUT_FIELDS.get(type);
  if (!cached) {
    const fb = FB_TYPES.get(type);
    cached = (fb?.fields ?? []).flatMap((f, i): [string, number, string][] => (f.dir === 'out' ? [[f.name, i, f.type]] : []));
    OUTPUT_FIELDS.set(type, cached);
  }
  return cached;
}
