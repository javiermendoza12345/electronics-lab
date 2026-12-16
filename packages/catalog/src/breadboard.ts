import { defineComponent, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { line, text } from './shapes.js';

/**
 * Protoboard de 30 columnas, como una media protoboard de 400 puntos. Cada agujero es un
 * pin y está a una unidad de rejilla del siguiente, la misma separación que las patas de
 * los componentes, así que una pata que se deja sobre un agujero queda insertada en él.
 *
 * - Filas a–e (y = 3…7) y f–j (y = 9…13): cada columna de cinco agujeros es una tira.
 *   El canal central separa e de f: ahí se coloca un circuito integrado.
 * - Raíles: arriba − (y = 0) y + (y = 1); abajo + (y = 15) y − (y = 16), de lado a lado.
 */

export const BREADBOARD_COLUMNS = 30;
const TOP_ROWS = ['a', 'b', 'c', 'd', 'e'] as const;
const BOTTOM_ROWS = ['f', 'g', 'h', 'i', 'j'] as const;
const RAILS = [
  { prefix: 'TN', y: 0, label: 'raíl superior −' },
  { prefix: 'TP', y: 1, label: 'raíl superior +' },
  { prefix: 'BP', y: 15, label: 'raíl inferior +' },
  { prefix: 'BN', y: 16, label: 'raíl inferior −' },
] as const;

const columns = Array.from({ length: BREADBOARD_COLUMNS }, (_, i) => i + 1);
const rowY = (row: string): number => {
  const top = TOP_ROWS.indexOf(row as (typeof TOP_ROWS)[number]);
  return top >= 0 ? 3 + top : 9 + BOTTOM_ROWS.indexOf(row as (typeof BOTTOM_ROWS)[number]);
};

const pins: PinDef[] = [
  ...RAILS.flatMap((r) => columns.map((c): PinDef => ({ id: `${r.prefix}${c}`, label: `${r.label}, ${c}`, kind: 'passive', position: { x: c - 1, y: r.y } }))),
  ...[...TOP_ROWS, ...BOTTOM_ROWS].flatMap((row) => columns.map((c): PinDef => ({ id: `${row}${c}`, label: `${row}${c}`, kind: 'passive', position: { x: c - 1, y: rowY(row) } }))),
];

const buses: string[][] = [
  ...RAILS.map((r) => columns.map((c) => `${r.prefix}${c}`)),
  ...columns.flatMap((c) => [TOP_ROWS.map((row) => `${row}${c}`), BOTTOM_ROWS.map((row) => `${row}${c}`)]),
];

const last = BREADBOARD_COLUMNS - 1;
const shapes: SymbolShape[] = [
  { type: 'rect', x: -2, y: -1, width: BREADBOARD_COLUMNS + 2.5, height: 18 },
  // Líneas de color de los raíles (el editor las dibuja con el trazo del símbolo).
  line(-0.5, -0.5, last + 0.5, -0.5),
  line(-0.5, 1.5, last + 0.5, 1.5),
  line(-0.5, 14.5, last + 0.5, 14.5),
  line(-0.5, 16.5, last + 0.5, 16.5),
  text(-1.2, 0, '−', 11),
  text(-1.2, 1, '+', 11),
  text(-1.2, 15, '+', 11),
  text(-1.2, 16, '−', 11),
  // Canal central.
  line(-0.5, 8, last + 0.5, 8),
  ...[...TOP_ROWS, ...BOTTOM_ROWS].map((row) => text(-1.2, rowY(row), row, 8)),
  ...columns.filter((c) => c === 1 || c % 5 === 0).map((c) => text(c - 1, 2, String(c), 8)),
];

export const breadboard = defineComponent({
  typeId: 'board.breadboard',
  version: 1,
  name: 'Protoboard',
  category: 'board',
  refPrefix: 'PB',
  pins,
  properties: [],
  symbol: { width: BREADBOARD_COLUMNS + 2.5, height: 18, shapes },
  models: { ngspice: { kind: 'analog', element: 'BUS' }, mna: { kind: 'analog', element: 'BUS' } },
  connectionRules: pins.map((p) => ({ pinId: p.id, optional: true })),
  buses,
  socket: true,
  docs: {
    description:
      'Placa de prototipos sin soldadura. Cada columna de cinco agujeros (a–e y f–j) es una misma red y los raíles + y − recorren la placa. Arrastra un componente hasta que sus patas queden sobre los agujeros, o lleva un cable a un agujero.',
  },
});
