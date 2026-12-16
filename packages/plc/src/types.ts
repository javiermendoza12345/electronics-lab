/** Tipos elementales que admite el PLC (subconjunto de IEC 61131-3). */
export type ElementaryType = 'BOOL' | 'INT' | 'DINT' | 'REAL' | 'TIME';

export const ELEMENTARY_TYPES: readonly ElementaryType[] = ['BOOL', 'INT', 'DINT', 'REAL', 'TIME'];

export const isElementary = (name: string): name is ElementaryType => (ELEMENTARY_TYPES as readonly string[]).includes(name);

export const isNumeric = (t: ElementaryType): boolean => t === 'INT' || t === 'DINT' || t === 'REAL' || t === 'TIME';

/** Bytes de E/S digitales: %IX0.0 … %IX1.7 y %QX0.0 … %QX1.7 (16 entradas y 16 salidas). */
export const IO_BYTES = 2;
/** Palabras de E/S analógicas: %IW0 … %IW3 y %QW0 … %QW3 (INT). */
export const IO_WORDS = 4;

/** Dirección directa de E/S. */
export interface IoAddress {
  readonly area: 'I' | 'Q';
  readonly size: 'X' | 'W';
  /** Bits: byte·8 + bit; palabras: número de palabra. */
  readonly index: number;
  readonly text: string;
}

const ADDRESS = /^%([IQ])([XW]?)(\d+)(?:\.(\d+))?$/i;

/** Interpreta «%IX0.3», «%I0.3», «%QW1»… o devuelve un error legible. */
export function parseAddress(text: string): IoAddress | string {
  const m = ADDRESS.exec(text);
  if (!m) return `«${text}» no es una dirección de E/S válida (ejemplos: %IX0.0, %QX1.7, %IW0).`;
  const area = (m[1] ?? 'I').toUpperCase() as 'I' | 'Q';
  const size = ((m[2] ?? '') || 'X').toUpperCase() as 'X' | 'W';
  const major = Number(m[3]);
  if (size === 'X') {
    if (m[4] === undefined) return `«${text}»: falta el bit (por ejemplo ${text}.0).`;
    const bit = Number(m[4]);
    if (major >= IO_BYTES || bit > 7) return `«${text}» está fuera de rango: los bits van de %${area}X0.0 a %${area}X${IO_BYTES - 1}.7.`;
    return { area, size, index: major * 8 + bit, text: `%${area}X${major}.${bit}` };
  }
  if (m[4] !== undefined) return `«${text}»: las palabras no llevan bit.`;
  if (major >= IO_WORDS) return `«${text}» está fuera de rango: las palabras van de %${area}W0 a %${area}W${IO_WORDS - 1}.`;
  return { area, size, index: major, text: `%${area}W${major}` };
}

/** Texto canónico de un bit de E/S. */
export const bitAddress = (area: 'I' | 'Q', index: number): string => `%${area}X${Math.floor(index / 8)}.${index % 8}`;
