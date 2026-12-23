import type { Cell, Group } from '@elab/digital';
import { useId } from 'react';
import { t } from '../../app/i18n';
import { cellAt, loopsOf, mapAxes, type Loop } from '../../truth-table/map';

/** Colores de los grupos: se distinguen también por su separación y por la lista de al lado. */
export const GROUP_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#4d7c0f'] as const;
export const groupColor = (i: number): string => GROUP_COLORS[i % GROUP_COLORS.length] ?? GROUP_COLORS[0];

const CELL = 44;
const HEAD_W = 60;
const HEAD_H = 26;
/** Lo que sobresale un grupo que da la vuelta; el recorte del mapa esconde su lado abierto. */
const OVERHANG = 12;

const binary = (n: number, bits: number): string => n.toString(2).padStart(bits, '0');

export function KarnaughMap({ inputs, cells, groups, onToggle }: { readonly inputs: readonly string[]; readonly cells: readonly Cell[]; readonly groups: readonly Group[]; readonly onToggle: (row: number) => void }) {
  const clip = useId();
  const axes = mapAxes(inputs.length);
  const width = axes.columns.length * CELL;
  const height = axes.rows.length * CELL;
  return (
    <div className="paper relative w-fit rounded bg-surface p-1">
      <table className="table-fixed border-collapse font-mono text-xs text-slate-900" style={{ width: HEAD_W + width }} aria-label={t('Mapa de Karnaugh')}>
        <thead>
          <tr style={{ height: HEAD_H }}>
            <th scope="col" className="truncate p-0 text-[10px] font-normal text-slate-600" style={{ width: HEAD_W }}>
              {inputs.slice(0, axes.rowVariables).join('')}\{inputs.slice(axes.rowVariables).join('')}
            </th>
            {axes.columns.map((code) => (
              <th key={code} scope="col" className="p-0 font-semibold" style={{ width: CELL }}>
                {binary(code, axes.columnVariables)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {axes.rows.map((code, r) => (
            <tr key={code} style={{ height: CELL }}>
              <th scope="row" className="p-0 font-semibold">
                {binary(code, axes.rowVariables)}
              </th>
              {axes.columns.map((columnCode, c) => {
                const row = cellAt(axes, r, c);
                const value = cells[row] ?? 0;
                return (
                  <td key={columnCode} className="relative border border-slate-300 p-0">
                    <button type="button" data-map-cell={row} aria-label={t('Celda {0}: {1}', { 0: row, 1: value })} onClick={() => onToggle(row)} className={`block size-full text-base hover:bg-slate-100 ${value === 0 ? 'text-slate-500' : 'font-bold'}`} style={{ height: CELL - 1 }}>
                      {value}
                    </button>
                    <span aria-hidden="true" className="pointer-events-none absolute right-0.5 bottom-0 text-[9px] text-slate-500">
                      {row}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <svg width={width} height={height} className="pointer-events-none absolute" style={{ left: HEAD_W + 4, top: HEAD_H + 4 }} aria-hidden="true">
        <clipPath id={clip}>
          <rect width={width} height={height} />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          {groups.flatMap((g, i) => loopsOf(axes, g).map((loop) => <LoopRect key={`${g.cells.join()}:${loop.row.start}:${loop.column.start}`} loop={loop} color={groupColor(i)} inset={3 + (i % 4) * 3} />))}
        </g>
      </svg>
    </div>
  );
}

function LoopRect({ loop: { row, column }, color, inset }: { readonly loop: Loop; readonly color: string; readonly inset: number }) {
  const edge = (open: boolean): number => (open ? -OVERHANG : inset);
  const x = column.start * CELL + edge(column.openStart);
  const y = row.start * CELL + edge(row.openStart);
  const right = (column.start + column.length) * CELL - edge(column.openEnd);
  const bottom = (row.start + row.length) * CELL - edge(row.openEnd);
  return <rect x={x} y={y} width={right - x} height={bottom - y} rx={9} fill={color} fillOpacity={0.1} stroke={color} strokeWidth={2} />;
}
