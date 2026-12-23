import type { Group } from '@elab/digital';

/** Geometría del mapa de Karnaugh: qué fila de la tabla va en cada celda y cómo se rodea un grupo. */

/** Orden Gray: entre celdas vecinas cambia una sola variable. */
const GRAY = [0, 1, 3, 2];

export interface MapAxes {
  /** Cuántas variables van en las filas; el resto, en las columnas. */
  readonly rowVariables: number;
  readonly columnVariables: number;
  /** Combinación de cada fila y de cada columna, en orden Gray. */
  readonly rows: readonly number[];
  readonly columns: readonly number[];
}

export function mapAxes(variables: number): MapAxes {
  const rowVariables = Math.floor(variables / 2);
  const columnVariables = variables - rowVariables;
  const codes = (bits: number): number[] => GRAY.slice(0, 1 << bits);
  return { rowVariables, columnVariables, rows: codes(rowVariables), columns: codes(columnVariables) };
}

/** Fila de la tabla de verdad que va en una celda. */
export const cellAt = (axes: MapAxes, row: number, column: number): number => ((axes.rows[row] ?? 0) << axes.columnVariables) | (axes.columns[column] ?? 0);

/** Tramo de un eje; está abierto por el lado en el que el grupo da la vuelta al mapa. */
export interface Span {
  readonly start: number;
  readonly length: number;
  readonly openStart: boolean;
  readonly openEnd: boolean;
}

export interface Loop {
  readonly row: Span;
  readonly column: Span;
}

function spans(used: readonly number[], size: number): Span[] {
  const wraps = size === 4 && used.length === 2 && used.includes(0) && used.includes(3);
  if (wraps) {
    return [
      { start: 0, length: 1, openStart: true, openEnd: false },
      { start: 3, length: 1, openStart: false, openEnd: true },
    ];
  }
  return [{ start: Math.min(...used), length: used.length, openStart: false, openEnd: false }];
}

/** Rectángulos que rodean un grupo: uno, o dos o cuatro abiertos si sale por los bordes. */
export function loopsOf(axes: MapAxes, group: Pick<Group, 'cells'>): Loop[] {
  const cells = new Set(group.cells);
  const rows = axes.rows.flatMap((_, r) => (axes.columns.some((_c, c) => cells.has(cellAt(axes, r, c))) ? [r] : []));
  const columns = axes.columns.flatMap((_, c) => (axes.rows.some((_r, r) => cells.has(cellAt(axes, r, c))) ? [c] : []));
  return spans(rows, axes.rows.length).flatMap((row) => spans(columns, axes.columns.length).map((column) => ({ row, column })));
}
