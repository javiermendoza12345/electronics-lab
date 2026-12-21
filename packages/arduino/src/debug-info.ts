/**
 * Lo que el depurador necesita saber de un programa de Arduino compilado para depurar: qué
 * instrucción empieza cada línea del sketch y dónde vive cada variable. Lo extrae de la
 * información DWARF del ELF `compiler/dwarf.ts`.
 */

export type DebugType =
  | { readonly kind: 'int' | 'uint' | 'bool' | 'char' | 'float'; readonly name: string; readonly size: number }
  | { readonly kind: 'enum'; readonly name: string; readonly size: number; readonly values: Readonly<Record<string, string>> }
  | { readonly kind: 'pointer'; readonly name: string; readonly size: number; readonly to: number }
  | { readonly kind: 'array'; readonly name: string; readonly size: number; readonly of: number; readonly count: number }
  | { readonly kind: 'struct'; readonly name: string; readonly size: number; readonly fields: readonly { readonly name: string; readonly type: number; readonly offset: number }[] }
  | { readonly kind: 'other'; readonly name: string; readonly size: number };

/** Expresión DWARF que da la posición de una variable entre las direcciones `from` y `to` (en bytes). */
export interface DebugLocation {
  readonly from: number;
  readonly to: number;
  readonly expr: readonly number[];
}

export interface DebugVariableInfo {
  readonly name: string;
  readonly type: number;
  readonly locations: readonly DebugLocation[];
  /** Bloque en el que existe, si no es toda la función. */
  readonly scope?: readonly [number, number];
}

export interface DebugFunction {
  readonly name: string;
  readonly low: number;
  readonly high: number;
  readonly variables: readonly DebugVariableInfo[];
}

export interface DebugInfo {
  /** [dirección en bytes, línea del sketch]: instrucciones en las que empieza una línea. */
  readonly lines: readonly (readonly [number, number])[];
  readonly functions: readonly DebugFunction[];
  readonly globals: readonly DebugVariableInfo[];
  /** Los tipos se citan por su posición en esta tabla. */
  readonly types: readonly DebugType[];
}
