import type { PlcProgram } from '@elab/schema';
import { compileSt } from './compiler.js';
import { compileFbd } from './fbd.js';
import type { CompiledProgram } from './ir.js';
import { compileLadder } from './ladder.js';

export interface CompiledPlc {
  readonly program: CompiledProgram;
  /** Elemento gráfico (celda de Ladder o bloque de FBD) de una línea del código, si lo hay. */
  readonly elementOf: (line: number) => string | undefined;
}

/** Compila el programa del proyecto en su lenguaje activo. Lanza PlcCompileError. */
export function compilePlc(p: PlcProgram): CompiledPlc {
  if (p.language === 'st') return { program: compileSt(p.st), elementOf: () => undefined };
  if (p.language === 'ld') return compileLadder(p.variables, p.rungs);
  return compileFbd(p.variables, p.blocks, p.wires);
}

/** Programa vacío de un proyecto PLC nuevo. */
export function emptyPlcProgram(): PlcProgram {
  return {
    language: 'ld',
    cycleMs: 10,
    process: 'start-stop',
    st: 'PROGRAM principal\nVAR\nEND_VAR\n\nEND_PROGRAM\n',
    variables: [],
    rungs: [],
    blocks: [],
    wires: [],
  };
}
