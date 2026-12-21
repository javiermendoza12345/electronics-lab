import { avrInstruction, type CPU } from 'avr8js';
import type { ChipDebugger, DebugCommand, DebugFrame, DebugPause, DebugVariable } from './chip.js';
import type { DebugFunction, DebugInfo, DebugVariableInfo } from './debug-info.js';
import { UNAVAILABLE, evaluate, formatValue, type EvalContext } from './debug-values.js';

/** Una llamada en curso: a dónde vuelve, la pila al entrar y los registros con que se entró. */
interface Call {
  /** Dirección de retorno, en palabras. */
  readonly ret: number;
  /** Puntero de pila justo después de la llamada. */
  readonly sp: number;
  readonly registers: Uint8Array;
}

/** Instrucciones que apilan una dirección de retorno: 1 (icall, rcall) o 2 palabras (call). */
function callSize(op: number): 0 | 1 | 2 {
  if ((op & 0xf000) === 0xd000 || op === 0x9509) return 1;
  return (op & 0xfe0e) === 0x940e ? 2 : 0;
}

/**
 * Depurador de un programa AVR compilado con información de líneas. Ejecuta instrucción a
 * instrucción, lleva la cuenta de las llamadas y se detiene justo antes de la primera
 * instrucción de una línea del sketch.
 */
export class AvrDebugger implements ChipDebugger {
  readonly #info: DebugInfo;
  /** Línea que empieza en cada palabra de la flash (0 = ninguna). */
  readonly #lineAt: Uint16Array;
  readonly #callAt: Uint8Array;
  readonly #breakable: readonly number[];
  #breakpoints: ReadonlySet<number> = new Set();
  #calls: Call[] = [];
  #cpu: CPU | null = null;
  #mode: DebugCommand = 'continue';
  #stepDepth = 0;
  #stepLine = 0;
  /** Tras un paso, ya se ha salido de la función donde empezó: vuelve a valer cualquier línea. */
  #left = false;
  #skip = -1;
  #paused: DebugPause | null = null;

  constructor(info: DebugInfo, program: Uint16Array) {
    this.#info = info;
    this.#lineAt = new Uint16Array(program.length);
    this.#callAt = Uint8Array.from(program, callSize);
    for (const [address, line] of info.lines) this.#lineAt[address >> 1] = line;
    for (const f of info.functions) {
      // La primera fila de una función es su prólogo, con los parámetros aún sin colocar: la
      // línea de la función empieza en la segunda. Si las dos coinciden, no hay prólogo.
      const rows = info.lines.filter(([a]) => a >= f.low && a < f.high);
      if (rows[0]?.[0] === f.low && rows[1] !== undefined && rows[1][0] > f.low) this.#lineAt[f.low >> 1] = 0;
    }
    this.#breakable = [...new Set(this.#lineAt)].filter((l) => l > 0).sort((a, b) => a - b);
  }

  /** La CPU arranca de nuevo. */
  attach(cpu: CPU): void {
    this.#cpu = cpu;
    this.#calls = [];
    this.#skip = -1;
    this.#paused = null;
  }

  get paused(): DebugPause | null {
    return this.#paused;
  }

  /** Un punto de parada en una línea sin código vale para la siguiente que lo tenga. */
  setBreakpoints(lines: readonly number[]): void {
    this.#breakpoints = new Set(lines.flatMap((l) => this.#breakable.find((b) => b >= l) ?? []));
  }

  command(command: DebugCommand): void {
    this.#mode = command;
    if (command === 'pause') return;
    this.#stepDepth = this.#calls.length;
    this.#stepLine = this.#paused?.line ?? 0;
    this.#left = false;
    this.#skip = this.#paused ? (this.#cpu?.pc ?? -1) : -1;
    this.#paused = null;
  }

  run(cpu: CPU, target: number): void {
    if (this.#paused) return;
    const lineAt = this.#lineAt;
    const callAt = this.#callAt;
    while (cpu.cycles < target) {
      const pc = cpu.pc;
      const line = lineAt[pc] ?? 0;
      if (line !== 0 && pc !== this.#skip && this.#stopsAt(line)) {
        this.#paused = this.#inspect(cpu, line);
        return;
      }
      this.#skip = -1;
      const size = callAt[pc] ?? 0;
      avrInstruction(cpu);
      // «rcall .+0» solo reserva pila: no es una llamada.
      if (size !== 0 && cpu.pc !== pc + size) this.#calls.push({ ret: pc + size, sp: cpu.SP, registers: cpu.data.slice(0, 32) });
      const next = cpu.pc;
      cpu.tick();
      if (cpu.pc !== next) this.#calls.push({ ret: next, sp: cpu.SP, registers: cpu.data.slice(0, 32) });
      let top = this.#calls.at(-1);
      while (top && cpu.SP > top.sp) {
        this.#calls.pop();
        if (this.#calls.length < this.#stepDepth) this.#left = true;
        top = this.#calls.at(-1);
      }
    }
  }

  #stopsAt(line: number): boolean {
    if (this.#breakpoints.has(line)) return true;
    const depth = this.#calls.length;
    switch (this.#mode) {
      case 'pause':
        return true;
      case 'into':
        return line !== this.#stepLine || depth !== this.#stepDepth || this.#left;
      case 'over':
        return depth <= this.#stepDepth && (line !== this.#stepLine || this.#left);
      case 'out':
        return depth < this.#stepDepth || (this.#left && depth <= this.#stepDepth);
      default:
        return false;
    }
  }

  #functionAt(address: number): DebugFunction | undefined {
    return this.#info.functions.find((f) => address >= f.low && address < f.high);
  }

  /** Línea del sketch a la que pertenece una dirección. */
  #lineOf(address: number, f: DebugFunction): number {
    let line = 0;
    for (const [a, l] of this.#info.lines) {
      if (a > address) break;
      if (a >= f.low) line = l;
    }
    return line;
  }

  #inspect(cpu: CPU, line: number): DebugPause {
    const pc = cpu.pc * 2;
    const current = this.#functionAt(pc);
    const stack: DebugFrame[] = [{ name: current?.name ?? '?', line }];
    for (const call of [...this.#calls].reverse()) {
      // La instrucción de la llamada es la anterior a la de retorno.
      const f = this.#functionAt(call.ret * 2 - 2);
      if (f) stack.push({ name: f.name, line: this.#lineOf(call.ret * 2 - 2, f) });
    }
    const entry = this.#calls.at(-1);
    const context: EvalContext = { data: cpu.data, flash: cpu.progBytes, entry: entry?.registers, cfa: entry ? entry.sp + 2 : undefined };
    const show = (v: DebugVariableInfo): DebugVariable => {
      const type = this.#info.types[v.type];
      const loc = v.locations.find((l) => pc >= l.from && pc < l.to);
      const bytes = loc && type ? evaluate(loc.expr, type.size, context) : UNAVAILABLE;
      return { name: v.name, type: type?.name ?? '?', value: type && bytes ? formatValue(bytes, type, this.#info.types, context) : null };
    };
    const visible = (current?.variables ?? []).filter((v) => !v.scope || (pc >= v.scope[0] && pc < v.scope[1]));
    // Una variable de un bloque interior oculta a otra del mismo nombre.
    const locals = new Map(visible.map((v) => [v.name, show(v)]));
    return { line, stack, locals: [...locals.values()], globals: this.#info.globals.map(show) };
  }
}
