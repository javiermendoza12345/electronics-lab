/** Posición en el código fuente (líneas y columnas desde 1). */
export interface SourcePos {
  readonly line: number;
  readonly col: number;
}

/** Error de compilación con su posición; en Ladder y FBD, el elemento que lo causa. */
export interface PlcDiagnostic {
  readonly message: string;
  readonly line?: number;
  readonly col?: number;
  /** Ladder: «fila,columna» de la celda; FBD: id del bloque. */
  readonly element?: string;
}

export class PlcCompileError extends Error {
  constructor(readonly diagnostics: readonly PlcDiagnostic[]) {
    super(diagnostics.map((d) => (d.line ? `Línea ${d.line}: ${d.message}` : d.message)).join('\n'));
    this.name = 'PlcCompileError';
  }
}

/** Lanza un error de compilación. Con `element` (Ladder, FBD) la posición sintética no se publica. */
export const fail = (message: string, pos?: SourcePos, element?: string): never => {
  if (element) throw new PlcCompileError([{ message, element }]);
  throw new PlcCompileError([{ message, ...(pos ? { line: pos.line, col: pos.col } : {}) }]);
};
