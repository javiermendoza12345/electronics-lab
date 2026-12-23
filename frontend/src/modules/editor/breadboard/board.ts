import { t } from '../../../app/i18n';
import type { Point } from '../../../stores/circuit/geometry';

/**
 * Protoboard de verdad, en pasos de 2,54 mm (y hacia abajo): los raíles van en grupos de
 * cinco agujeros y las filas e y f están separadas 7,62 mm, el ancho de un circuito integrado.
 * La protoboard del esquema es más estrecha y continua; esta es la que se tiene en la mesa.
 *
 * Un circuito grande usa varias placas iguales, una debajo de otra.
 */
export type BoardSize = 400 | 830;

export interface BoardModel {
  readonly size: BoardSize;
  readonly columns: number;
  /** Placas iguales montadas una debajo de otra. */
  readonly count: number;
}

export type RailId = 'TN' | 'TP' | 'BP' | 'BN';

/** Un agujero: fila de letra (a–j) o raíl, y su columna (desde 1). */
export interface Hole {
  readonly board: number;
  readonly row: string;
  readonly col: number;
}

export const ROW_Y: Readonly<Record<string, number>> = { TN: 0, TP: 1, a: 3, b: 4, c: 5, d: 6, e: 7, f: 10, g: 11, h: 12, i: 13, j: 14, BP: 16, BN: 17 };
export const RAILS: readonly RailId[] = ['TN', 'TP', 'BP', 'BN'];
export const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] as const;
const ROW_AT = new Map(Object.entries(ROW_Y).map(([row, y]) => [y, row] as const));
/** Distancia entre dos placas seguidas. */
export const BOARD_STEP = 21;
export const MAX_BOARDS = 4;

export const boardModel = (size: BoardSize, count: number): BoardModel => ({ size, columns: size === 400 ? 30 : 63, count });

export const isRail = (row: string): row is RailId => (RAILS as readonly string[]).includes(row);

/** Columnas con agujero en los raíles: grupos de cinco separados por un hueco. */
export function railColumns(model: BoardModel): number[] {
  const first = model.size === 400 ? 2 : 3;
  const groups = model.size === 400 ? 5 : 10;
  return Array.from({ length: groups * 5 }, (_, i) => first + Math.floor(i / 5) * 6 + (i % 5));
}

export const holeKey = (h: Hole): string => `${h.board}:${h.row}${h.col}`;
export const holePoint = (h: Hole): Point => ({ x: h.col, y: (ROW_Y[h.row] ?? 0) + h.board * BOARD_STEP });

/** El agujero de letra que hay en ese punto de la placa, o undefined si no hay ninguno. */
export function holeAt(model: BoardModel, board: number, x: number, y: number): Hole | undefined {
  const row = ROW_AT.get(y);
  return row !== undefined && !isRail(row) && Number.isInteger(x) && x >= 1 && x <= model.columns ? { board, row, col: x } : undefined;
}

/** Los agujeros con la misma clave están unidos por dentro: media columna o un raíl entero. */
export function stripOf(h: Hole): string {
  if (isRail(h.row)) return `${h.board}:${h.row}`;
  return `${h.board}:${h.row <= 'e' ? 'T' : 'B'}${h.col}`;
}

/** Agujeros de una tira o de un raíl. */
export function stripHoles(model: BoardModel, strip: string): Hole[] {
  const [b = '0', rest = ''] = strip.split(':');
  const board = Number(b);
  if (isRail(rest)) return railColumns(model).map((col) => ({ board, row: rest, col }));
  const col = Number(rest.slice(1));
  return (rest.startsWith('T') ? LETTERS.slice(0, 5) : LETTERS.slice(5)).map((row) => ({ board, row, col }));
}

const RAIL_NAMES: Readonly<Record<RailId, string>> = { TN: t('raíl − de arriba'), TP: t('raíl + de arriba'), BP: t('raíl + de abajo'), BN: t('raíl − de abajo') };

/** Nombre para leer: «c12», «raíl − de arriba (columna 12)», «placa 2, c12». */
export function holeName(h: Hole, model: BoardModel): string {
  const name = isRail(h.row) ? t('{0} (columna {1})', { 0: RAIL_NAMES[h.row], 1: h.col }) : `${h.row}${h.col}`;
  return model.count > 1 ? t('placa {0}, {1}', { 0: h.board + 1, 1: name }) : name;
}

/** El mismo nombre dentro de una frase: «el raíl − de arriba (columna 12)». */
export const holePhrase = (h: Hole, model: BoardModel): string => (isRail(h.row) && model.count === 1 ? t('el {0}', { 0: holeName(h, model) }) : holeName(h, model));
