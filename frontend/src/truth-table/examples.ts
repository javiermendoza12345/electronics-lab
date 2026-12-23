import type { Cell } from '@elab/digital';
import { t } from '../app/i18n';
import type { TruthTableSpec } from './draw';

export interface TableExample {
  readonly id: string;
  readonly name: string;
  readonly spec: TruthTableSpec;
}

/** Columna de una salida; `f` recibe el número de la fila y devuelve null si no importa. */
const column = (inputs: number, f: (row: number) => boolean | null): Cell[] =>
  Array.from({ length: 1 << inputs }, (_, row) => {
    const v = f(row);
    if (v === null) return 'X';
    return v ? 1 : 0;
  });
const ones = (row: number): number => row.toString(2).replaceAll('0', '').length;

/** Dígitos en los que se enciende cada segmento. */
const SEGMENTS: Readonly<Record<string, string>> = { SA: '02356789', SB: '01234789', SC: '013456789', SD: '0235689', SE: '0268', SF: '045689', SG: '2345689' };

export const TABLE_EXAMPLES: readonly TableExample[] = [
  { id: 'half-adder', name: t('Semisumador'), spec: { inputs: ['A', 'B'], outputs: [{ name: 'S', cells: column(2, (r) => ones(r) === 1) }, { name: 'CO', cells: column(2, (r) => r === 3) }] } },
  { id: 'full-adder', name: t('Sumador completo'), spec: { inputs: ['A', 'B', 'CI'], outputs: [{ name: 'S', cells: column(3, (r) => ones(r) % 2 === 1) }, { name: 'CO', cells: column(3, (r) => ones(r) >= 2) }] } },
  { id: 'majority', name: t('Mayoría de tres votos'), spec: { inputs: ['A', 'B', 'C'], outputs: [{ name: 'Y', cells: column(3, (r) => ones(r) >= 2) }] } },
  { id: 'comparator', name: t('Comparador de 2 bits'), spec: { inputs: ['A1', 'A0', 'B1', 'B0'], outputs: [{ name: 'MAYOR', cells: column(4, (r) => r >> 2 > (r & 3)) }, { name: 'IGUAL', cells: column(4, (r) => r >> 2 === (r & 3)) }] } },
  { id: 'seven-segment', name: t('BCD a 7 segmentos'), spec: { inputs: ['D', 'C', 'B', 'A'], outputs: Object.entries(SEGMENTS).map(([name, digits]) => ({ name, cells: column(4, (r) => (r > 9 ? null : digits.includes(String(r)))) })) } },
];
