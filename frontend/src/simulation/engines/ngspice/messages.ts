/** Interpretación de los mensajes de error de ngspice, común al motor WASM y al nativo. */

/** Mensajes de stderr propios del entorno que no indican un problema del circuito. */
const BENIGN_STDERR = [/can't find the initialization file spinit/i, /fopen\("\/proc\//i];
/**
 * Mensajes de stderr que invalidan el resultado. Incluye las líneas que ngspice
 * "ignora" al cargar: un elemento ignorado en silencio daría un resultado falso.
 */
const FATAL_STDERR = /error|fatal|aborted|ignored|not a valid|unknown|could not|cannot|timestep too small|singular|no convergence|not found/i;

export const isBenign = (line: string): boolean => BENIGN_STDERR.some((re) => re.test(line));
export const isFatal = (line: string): boolean => !isBenign(line) && FATAL_STDERR.test(line);

export const spiceErrors = (lines: readonly string[]): string[] => lines.map((l) => l.trim()).filter(isFatal);
