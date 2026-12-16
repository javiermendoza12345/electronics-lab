/** Archivos de la unidad de código de una placa dentro del proyecto. */
export const SKETCH_FILE = 'sketch.ino';
export const HEX_FILE = 'programa.hex';
export const META_FILE = 'programa.json';

/** Huella FNV-1a de 32 bits del sketch: basta para saber si el texto cambió. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.codePointAt(i) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
