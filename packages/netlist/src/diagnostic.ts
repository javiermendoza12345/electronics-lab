/**
 * Diagnóstico común a editor y motores. `source` distingue los tres tipos de error
 * que la interfaz muestra por separado: del circuito, del código y del motor.
 */
export interface Diagnostic {
  readonly source: 'circuit' | 'code' | 'engine';
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly hint?: string;
  readonly targets: readonly DiagnosticTarget[];
}

export interface DiagnosticTarget {
  readonly componentId?: string;
  readonly pinId?: string;
  readonly netId?: string;
  readonly wireId?: string;
  readonly line?: number;
  readonly file?: string;
}
