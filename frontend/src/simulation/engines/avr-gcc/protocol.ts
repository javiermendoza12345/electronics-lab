import type { CompileResult, CompileStage, CompileTarget } from '@elab/arduino/compiler';

export interface CompileJob {
  readonly source: string;
  readonly target: CompileTarget;
  /** Compilar con información para el depurador. */
  readonly debug: boolean;
}

/** Mensajes entre la aplicación y el Worker del compilador de Arduino. */
export type CompilerRequest = ({ readonly id: number; readonly type: 'compile' } & CompileJob) | { readonly id: number; readonly type: 'prefetch' };

export type CompilerStage = CompileStage | 'download';

export type CompilerResponse =
  | { readonly id: number; readonly type: 'stage'; readonly stage: CompilerStage }
  | { readonly id: number; readonly type: 'result'; readonly result: CompileResult; readonly ms: number }
  | { readonly id: number; readonly type: 'ready' }
  | { readonly id: number; readonly type: 'failure'; readonly message: string };

/** Ruta, relativa a la base de la aplicación, de los programas y el sysroot (ver engines-build/avr-gcc). */
export const AVR_GCC_PATH = 'engines/avr-gcc/';
export const AVR_GCC_TOOLS = ['cc1plus', 'as', 'ld', 'objcopy'] as const;

/**
 * Versión de los archivos publicados: los 12 primeros caracteres del SHA-256 de su
 * SHA256SUMS. Va en la URL de cada descarga, así la caché sin conexión nunca mezcla versiones.
 * Una prueba comprueba que coincide.
 */
export const AVR_GCC_VERSION = '53d142902c70';
