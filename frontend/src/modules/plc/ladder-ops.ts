import { LADDER_COLUMNS, LADDER_MAX_ROWS, type LadderCell, type LadderRung } from '@elab/schema';
import type { LadderSelection } from '../../stores/plc-store';

/** Operaciones puras sobre los escalones de Ladder (para deshacer, cada una devuelve una copia). */

const emptyRow = (): (LadderCell | null)[] => Array.from({ length: LADDER_COLUMNS }, () => null);
const noLinks = (): boolean[] => Array.from({ length: LADDER_COLUMNS }, () => false);

export const newRung = (): LadderRung => ({ comment: '', cells: [emptyRow()], links: [] });

function replaceRung(rungs: readonly LadderRung[], index: number, fn: (r: LadderRung) => LadderRung): LadderRung[] {
  return rungs.map((r, i) => (i === index ? fn(r) : r));
}

export function addRung(rungs: readonly LadderRung[], after: number | null): LadderRung[] {
  const at = after === null ? rungs.length : after + 1;
  return [...rungs.slice(0, at), newRung(), ...rungs.slice(at)];
}

export function removeRung(rungs: readonly LadderRung[], index: number): LadderRung[] {
  return rungs.filter((_, i) => i !== index);
}

export function moveRung(rungs: readonly LadderRung[], index: number, delta: -1 | 1): LadderRung[] {
  const to = index + delta;
  if (to < 0 || to >= rungs.length) return [...rungs];
  const out = [...rungs];
  const [r] = out.splice(index, 1);
  if (r) out.splice(to, 0, r);
  return out;
}

export function setComment(rungs: readonly LadderRung[], index: number, comment: string): LadderRung[] {
  return replaceRung(rungs, index, (r) => ({ ...r, comment }));
}

export function setCell(rungs: readonly LadderRung[], sel: LadderSelection, cell: LadderCell | null): LadderRung[] {
  return replaceRung(rungs, sel.rung, (r) => ({ ...r, cells: r.cells.map((row, i) => (i === sel.row ? row.map((c, j) => (j === sel.col ? cell : c)) : row)) }));
}

/** Une (o separa) la fila seleccionada con la de abajo en el borde izquierdo de la celda. */
export function toggleLink(rungs: readonly LadderRung[], sel: LadderSelection): LadderRung[] {
  return replaceRung(rungs, sel.rung, (r) => {
    if (sel.row >= r.cells.length - 1 || sel.col === 0) return r;
    const links = r.cells.slice(0, -1).map((_, i) => [...(r.links[i] ?? noLinks())]);
    const row = links[sel.row];
    if (row) row[sel.col] = !row[sel.col];
    return { ...r, links };
  });
}

export const hasLink = (r: LadderRung, row: number, col: number): boolean => r.links[row]?.[col] === true;

/** Añade una fila (rama en paralelo) debajo de la fila dada. */
export function addRow(rungs: readonly LadderRung[], rung: number, after: number): LadderRung[] {
  return replaceRung(rungs, rung, (r) => {
    if (r.cells.length >= LADDER_MAX_ROWS) return r;
    const at = after + 1;
    const cells = [...r.cells.slice(0, at), emptyRow(), ...r.cells.slice(at)];
    const old = r.cells.slice(0, -1).map((_, i) => r.links[i] ?? noLinks());
    // Los enlaces que bajaban de la fila `after` la unen ahora con la fila nueva.
    const links = [...old.slice(0, at), noLinks(), ...old.slice(at)].slice(0, cells.length - 1);
    return { ...r, cells, links };
  });
}

export function removeRow(rungs: readonly LadderRung[], rung: number, row: number): LadderRung[] {
  return replaceRung(rungs, rung, (r) => {
    if (r.cells.length <= 1) return r;
    const cells = r.cells.filter((_, i) => i !== row);
    const old = r.cells.slice(0, -1).map((_, i) => r.links[i] ?? noLinks());
    const links = old.filter((_, i) => i !== Math.min(row, old.length - 1)).slice(0, cells.length - 1);
    return { ...r, cells, links };
  });
}

/** Nombre libre para una instancia nueva: T1, T2… para temporizadores y C1, C2… para contadores. */
export function freeInstance(rungs: readonly LadderRung[], prefix: 'T' | 'C'): string {
  const used = new Set<string>();
  for (const r of rungs) for (const row of r.cells) for (const c of row) if (c?.kind === 'fb') used.add(c.instance.toUpperCase());
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export type LadderTool =
  | { readonly kind: 'contact'; readonly mode: 'no' | 'nc' | 'p' | 'n' }
  | { readonly kind: 'coil'; readonly mode: 'normal' | 'negated' | 'set' | 'reset' }
  | { readonly kind: 'fb'; readonly type: 'TON' | 'TOF' | 'TP' | 'CTU' | 'CTD' }
  | { readonly kind: 'wire' };

/** Celda nueva de la herramienta elegida; conserva el operando de la celda que sustituye. */
export function cellFor(tool: LadderTool, previous: LadderCell | null, rungs: readonly LadderRung[]): LadderCell {
  const operand = previous && (previous.kind === 'contact' || previous.kind === 'coil') ? previous.operand : '';
  switch (tool.kind) {
    case 'wire':
      return { kind: 'wire' };
    case 'contact':
      return { kind: 'contact', operand, mode: tool.mode };
    case 'coil':
      return { kind: 'coil', operand, mode: tool.mode };
    case 'fb': {
      const counter = tool.type === 'CTU' || tool.type === 'CTD';
      if (previous?.kind === 'fb' && (previous.type === 'CTU' || previous.type === 'CTD') === counter) return { ...previous, type: tool.type };
      return { kind: 'fb', type: tool.type, instance: freeInstance(rungs, counter ? 'C' : 'T'), preset: counter ? '3' : 'T#1s' };
    }
  }
}
