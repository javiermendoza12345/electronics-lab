import { FB_TYPES, type FbType } from './fb.js';
import { Fn, MEMORY, Op, type CompiledProgram } from './ir.js';
import { IO_BYTES, IO_WORDS } from './types.js';

/** Instrucciones como máximo en un ciclo: más es un bucle sin fin (perro guardián). */
export const DEFAULT_WATCHDOG = 200_000;

export interface RuntimeOptions {
  /** Periodo del ciclo de escaneo en ms (tiempo simulado, no de reloj). */
  readonly cycleMs: number;
  readonly watchdog?: number;
}

/** Fallo de ejecución: detiene el PLC, como el modo STOP de un autómata real. */
export class PlcRuntimeError extends Error {
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(line > 0 ? `Línea ${line}: ${message}` : message);
    this.name = 'PlcRuntimeError';
  }
}

const TWO_32 = 4_294_967_296;
/** Entero de 32 bits con signo, como `v | 0` (trunca y da la vuelta; NaN e infinitos valen 0). */
export const wrap32 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  const m = Math.trunc(v) % TWO_32;
  if (m >= 2_147_483_648) return m - TWO_32;
  if (m < -2_147_483_648) return m + TWO_32;
  return m === 0 ? 0 : m;
};
const wrap16 = (v: number): number => ((wrap32(v) + 32_768) & 0xffff) - 32_768;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Ciclo de escaneo determinista: lee la imagen de entradas, ejecuta el programa entero
 * y publica la imagen de salidas. El tiempo avanza exactamente `cycleMs` por ciclo, así
 * que la misma secuencia de entradas da siempre las mismas salidas.
 */
export class PlcRuntime {
  readonly #program: CompiledProgram;
  readonly #mem: Float64Array;
  readonly #fbs: readonly FbType[];
  readonly #stack = new Float64Array(1024);
  readonly #inputs = new Float64Array(IO_BYTES * 8);
  readonly #inputWords = new Float64Array(IO_WORDS);
  readonly #cycleMs: number;
  readonly #watchdog: number;
  #time = 0;
  #scans = 0;

  constructor(program: CompiledProgram, options: RuntimeOptions) {
    if (Number.isNaN(options.cycleMs) || options.cycleMs <= 0) throw new RangeError('El periodo del ciclo tiene que ser positivo.');
    this.#program = program;
    this.#mem = Float64Array.from(program.initial);
    this.#fbs = program.instances.map((i) => FB_TYPES.get(i.type) as FbType);
    this.#cycleMs = options.cycleMs;
    this.#watchdog = options.watchdog ?? DEFAULT_WATCHDOG;
  }

  get time(): number {
    return this.#time;
  }

  get scans(): number {
    return this.#scans;
  }

  get cycleMs(): number {
    return this.#cycleMs;
  }

  /** Valor de un bit de entrada (0–15) para el próximo ciclo. */
  setInput(index: number, value: boolean): void {
    if (index >= 0 && index < this.#inputs.length) this.#inputs[index] = value ? 1 : 0;
  }

  /** Valor de una palabra de entrada analógica (INT) para el próximo ciclo. */
  setInputWord(index: number, value: number): void {
    if (index >= 0 && index < IO_WORDS) this.#inputWords[index] = clamp(Math.round(value), -32_768, 32_767);
  }

  output(index: number): boolean {
    return this.#mem[MEMORY.outputBits + index] === 1;
  }

  outputWord(index: number): number {
    return this.#mem[MEMORY.outputWords + index] ?? 0;
  }

  /** Bits de salida (0–15) como máscara. */
  outputMask(): number {
    let m = 0;
    for (let i = 0; i < IO_BYTES * 8; i++) if (this.#mem[MEMORY.outputBits + i] === 1) m |= 1 << i;
    return m;
  }

  /** Valor actual de una posición de memoria (para la tabla de supervisión). */
  read(slot: number): number {
    return this.#mem[slot] ?? 0;
  }

  /** Ejecuta `n` ciclos seguidos. */
  run(n: number): void {
    for (let i = 0; i < n; i++) this.scan();
  }

  /** Un ciclo completo. Lanza PlcRuntimeError si el programa falla (división por cero, perro guardián). */
  scan(): void {
    const mem = this.#mem;
    mem.set(this.#inputs, MEMORY.inputBits);
    mem.set(this.#inputWords, MEMORY.inputWords);
    this.#execute(this.#time);
    this.#scans++;
    this.#time += this.#cycleMs;
  }

  #execute(now: number): void {
    const { ops, args, lines } = this.#program;
    const mem = this.#mem;
    const st = this.#stack;
    let sp = 0;
    let pc = 0;
    let budget = this.#watchdog;
    const error = (message: string, at = pc - 1): never => {
      throw new PlcRuntimeError(message, lines[at] ?? 0);
    };
    for (;;) {
      if (--budget < 0) error(`el ciclo superó ${this.#watchdog.toLocaleString('es')} instrucciones (perro guardián): revisa los bucles WHILE, REPEAT y FOR.`, pc);
      const op = ops[pc] as Op;
      const a = args[pc] ?? 0;
      pc++;
      switch (op) {
        case Op.Const:
          st[sp++] = a;
          break;
        case Op.Load:
          st[sp++] = mem[a] ?? 0;
          break;
        case Op.Store:
          mem[a] = st[--sp] ?? 0;
          break;
        case Op.Pop:
          sp--;
          break;
        case Op.Wrap16:
          st[sp - 1] = wrap16(st[sp - 1] ?? 0);
          break;
        case Op.Wrap32:
          st[sp - 1] = wrap32(st[sp - 1] ?? 0);
          break;
        case Op.Neg:
          st[sp - 1] = -(st[sp - 1] ?? 0);
          break;
        case Op.Not:
          st[sp - 1] = st[sp - 1] ? 0 : 1;
          break;
        case Op.Jmp:
          pc = a;
          break;
        case Op.Jz:
          if (!st[--sp]) pc = a;
          break;
        case Op.CallFb: {
          const inst = this.#program.instances[a];
          if (inst) this.#fbs[a]?.run(mem, inst.base, now);
          break;
        }
        case Op.Fn:
          sp = this.#fn(a as Fn, sp);
          break;
        case Op.Halt:
          return;
        default: {
          const r = st[--sp] ?? 0;
          const l = st[sp - 1] ?? 0;
          st[sp - 1] = binary(op, l, r) ?? error('división por cero.');
        }
      }
    }
  }

  #fn(fn: Fn, sp: number): number {
    const st = this.#stack;
    const top = st[sp - 1] ?? 0;
    switch (fn) {
      case Fn.Abs:
        st[sp - 1] = Math.abs(top);
        return sp;
      case Fn.Sqrt:
        st[sp - 1] = Math.sqrt(top);
        return sp;
      case Fn.Trunc:
        st[sp - 1] = clamp(Math.trunc(top), -2_147_483_648, 2_147_483_647);
        return sp;
      case Fn.ToInt:
        st[sp - 1] = clamp(Math.round(top), -32_768, 32_767);
        return sp;
      case Fn.ToDint:
        st[sp - 1] = clamp(Math.round(top), -2_147_483_648, 2_147_483_647);
        return sp;
      case Fn.ToBool:
        st[sp - 1] = top === 0 ? 0 : 1;
        return sp;
      case Fn.Min:
        st[sp - 2] = Math.min(st[sp - 2] ?? 0, top);
        return sp - 1;
      case Fn.Max:
        st[sp - 2] = Math.max(st[sp - 2] ?? 0, top);
        return sp - 1;
      case Fn.Limit:
        // LIMIT(MN, IN, MX)
        st[sp - 3] = clamp(st[sp - 2] ?? 0, st[sp - 3] ?? 0, top);
        return sp - 2;
      case Fn.Sel:
        // SEL(G, IN0, IN1)
        st[sp - 3] = st[sp - 3] ? top : (st[sp - 2] ?? 0);
        return sp - 2;
    }
    return sp;
  }
}

/** Operación binaria; null en una división entera por cero. */
function binary(op: Op, l: number, r: number): number | null {
  switch (op) {
    case Op.Add:
      return l + r;
    case Op.Sub:
      return l - r;
    case Op.Mul:
      return l * r;
    case Op.Div:
      return l / r;
    case Op.IDiv:
      return r === 0 ? null : Math.trunc(l / r);
    case Op.Mod:
      return r === 0 ? null : l % r;
    case Op.And:
      return l && r ? 1 : 0;
    case Op.Or:
      return l || r ? 1 : 0;
    case Op.Xor:
      return (l ? 1 : 0) ^ (r ? 1 : 0);
    case Op.Eq:
      return l === r ? 1 : 0;
    case Op.Ne:
      return l === r ? 0 : 1;
    case Op.Lt:
      return l < r ? 1 : 0;
    case Op.Le:
      return l <= r ? 1 : 0;
    case Op.Gt:
      return l > r ? 1 : 0;
    case Op.Ge:
      return l >= r ? 1 : 0;
    default:
      return 0;
  }
}
