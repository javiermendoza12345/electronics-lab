import type { ElementaryType } from './types.js';

/**
 * Representación intermedia: código de una máquina de pila. Cada instrucción es un código
 * de operación y un argumento numérico. Ladder, FBD y ST terminan aquí; el intérprete no
 * usa `eval` ni `new Function`.
 */
export const Op = {
  Const: 0,
  Load: 1,
  Store: 2,
  Pop: 3,
  /** Enteros con signo de 16 y 32 bits: se aplican tras cada operación aritmética. */
  Wrap16: 4,
  Wrap32: 5,
  Add: 6,
  Sub: 7,
  Mul: 8,
  /** División real. */
  Div: 9,
  /** División entera truncada; fallo si el divisor es 0. */
  IDiv: 10,
  Mod: 11,
  Neg: 12,
  Not: 13,
  And: 14,
  Or: 15,
  Xor: 16,
  Eq: 17,
  Ne: 18,
  Lt: 19,
  Le: 20,
  Gt: 21,
  Ge: 22,
  Jmp: 23,
  /** Salta si la cima (que se retira) vale 0. */
  Jz: 24,
  /** Ejecuta un bloque de función: argumento = índice de la instancia. */
  CallFb: 25,
  /** Función estándar: argumento = Fn. */
  Fn: 26,
  /** Fin del ciclo. */
  Halt: 27,
} as const;
export type Op = (typeof Op)[keyof typeof Op];

export const Fn = {
  Abs: 0,
  Min: 1,
  Max: 2,
  Limit: 3,
  Sel: 4,
  /** Conversión a INT con redondeo y saturación de 16 bits. */
  ToInt: 5,
  ToDint: 6,
  ToBool: 7,
  Sqrt: 8,
  Trunc: 9,
} as const;
export type Fn = (typeof Fn)[keyof typeof Fn];

export interface FbInstance {
  readonly name: string;
  readonly type: string;
  readonly base: number;
}

/** Variable visible en la tabla de supervisión. */
export interface PlcVariable {
  readonly name: string;
  readonly type: ElementaryType;
  readonly slot: number;
  readonly address: string | null;
}

export interface CompiledProgram {
  readonly name: string;
  readonly ops: Uint8Array;
  readonly args: Float64Array;
  /** Línea de origen de cada instrucción (0 si no viene de ST). */
  readonly lines: Uint32Array;
  readonly memorySize: number;
  /** Valores iniciales de toda la memoria (incluye las imágenes de E/S a 0). */
  readonly initial: Float64Array;
  readonly instances: readonly FbInstance[];
  readonly variables: readonly PlcVariable[];
  /** Bits de entrada y salida que el programa usa, en texto canónico (%IX0.0…). */
  readonly inputsUsed: readonly string[];
  readonly outputsUsed: readonly string[];
}

/** Disposición de la memoria: imágenes de E/S al principio, luego variables, instancias y temporales. */
export const MEMORY = {
  inputBits: 0,
  outputBits: 16,
  inputWords: 32,
  outputWords: 36,
  user: 40,
} as const;
