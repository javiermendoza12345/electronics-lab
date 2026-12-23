import type { BoardSpec } from './boards.js';

/** Archivos de la unidad de código de una placa dentro del proyecto. */
export const SKETCH_FILE = 'sketch.ino';
export const PYTHON_FILE = 'main.py';
export const HEX_FILE = 'programa.hex';
export const META_FILE = 'programa.json';
/** Programa hecho con bloques del que sale el sketch, si se programa así. */
export const BLOCKS_FILE = 'bloques.json';

/** Archivo con el programa que escribe el usuario, según el lenguaje de la placa. */
export function sourceFile(board: Pick<BoardSpec, 'language'>): string {
  return board.language === 'micropython' ? PYTHON_FILE : SKETCH_FILE;
}

/** Huella FNV-1a de 32 bits del sketch: basta para saber si el texto cambió. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.codePointAt(i) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
