/**
 * Letra de trazos para la serigrafía del Gerber (que no admite fuentes): cada carácter
 * es una lista de trazos sobre una cuadrícula de 4 × 6 (y hacia arriba). Mayúsculas,
 * cifras y algunos signos; las minúsculas se escriben en mayúscula y los acentos se quitan.
 */

type Stroke = readonly (readonly [number, number])[];

const O: Stroke = [[1, 0], [0, 1], [0, 5], [1, 6], [3, 6], [4, 5], [4, 1], [3, 0], [1, 0]];
const P: Stroke = [[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]];

const GLYPHS: Readonly<Record<string, readonly Stroke[]>> = {
  A: [[[0, 0], [0, 4], [2, 6], [4, 4], [4, 0]], [[0, 3], [4, 3]]],
  B: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]], [[3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
  C: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1]]],
  D: [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 1], [3, 0], [0, 0]]],
  E: [[[4, 6], [0, 6], [0, 0], [4, 0]], [[0, 3], [3, 3]]],
  F: [[[4, 6], [0, 6], [0, 0]], [[0, 3], [3, 3]]],
  G: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [2, 3]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[1, 6], [3, 6]], [[2, 6], [2, 0]], [[1, 0], [3, 0]]],
  J: [[[4, 6], [4, 1], [3, 0], [1, 0], [0, 1]]],
  K: [[[0, 0], [0, 6]], [[4, 6], [0, 2]], [[1, 3], [4, 0]]],
  L: [[[0, 6], [0, 0], [4, 0]]],
  M: [[[0, 0], [0, 6], [2, 3], [4, 6], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [O],
  P: [P],
  Q: [O, [[2, 2], [4, 0]]],
  R: [P, [[2, 3], [4, 0]]],
  S: [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]]],
  T: [[[0, 6], [4, 6]], [[2, 6], [2, 0]]],
  U: [[[0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  W: [[[0, 6], [1, 0], [2, 3], [3, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  Y: [[[0, 6], [2, 3], [4, 6]], [[2, 3], [2, 0]]],
  Z: [[[0, 6], [4, 6], [0, 0], [4, 0]]],
  '0': [O, [[0, 1], [4, 5]]],
  '1': [[[1, 5], [2, 6], [2, 0]], [[1, 0], [3, 0]]],
  '2': [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
  '3': [[[0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]], [[1, 3], [3, 3]]],
  '4': [[[3, 0], [3, 6], [0, 2], [4, 2]]],
  '5': [[[4, 6], [0, 6], [0, 3], [3, 3], [4, 2], [4, 1], [3, 0], [0, 0]]],
  '6': [[[4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]]],
  '7': [[[0, 6], [4, 6], [1, 0]]],
  '8': [[[1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3]]],
  '9': [[[0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [4, 3]]],
  '-': [[[1, 3], [3, 3]]],
  '+': [[[0, 3], [4, 3]], [[2, 1], [2, 5]]],
  '.': [[[2, 0], [2, 0.4]]],
  ',': [[[2, 0.5], [1.5, -1]]],
  '/': [[[0, 0], [4, 6]]],
  ':': [[[2, 1], [2, 1.4]], [[2, 4], [2, 4.4]]],
  '(': [[[3, 6], [2, 5], [2, 1], [3, 0]]],
  ')': [[[1, 6], [2, 5], [2, 1], [1, 0]]],
  _: [[[0, 0], [4, 0]]],
};

const ADVANCE = 6;

/** Texto normalizado: mayúsculas, sin acentos; lo que no tiene trazo queda como espacio. */
const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('Ω', 'OHM')
    .replace(/µ|μ/g, 'U')
    .toUpperCase();

/** Ancho del texto en mm para una altura de letra `size` (mm). */
export const strokeWidth = (text: string, size: number): number => {
  const n = [...normalize(text)].length;
  return n === 0 ? 0 : ((n * ADVANCE - 2) * size) / 6;
};

/**
 * Trazos del texto en mm, con la línea base en (x, y) e y hacia arriba.
 * `anchor` alinea el texto a la izquierda o al centro de x.
 */
export function strokeText(text: string, x: number, y: number, size: number, anchor: 'start' | 'middle' = 'start'): [number, number][][] {
  const k = size / 6;
  const x0 = anchor === 'middle' ? x - strokeWidth(text, size) / 2 : x;
  const out: [number, number][][] = [];
  [...normalize(text)].forEach((ch, i) => {
    for (const stroke of GLYPHS[ch] ?? []) out.push(stroke.map(([gx, gy]) => [x0 + (i * ADVANCE + gx) * k, y + gy * k]));
  });
  return out;
}
