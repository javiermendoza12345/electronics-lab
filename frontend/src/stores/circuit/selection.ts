/**
 * Selección del editor: conjunto inmutable de claves `c:` (componente), `w:` (cable),
 * `j:` (unión) y `l:` (etiqueta). Se mantiene fuera del documento y del historial.
 */

export type ItemKind = 'c' | 'w' | 'j' | 'l';
export type ItemKey = `${ItemKind}:${string}`;
export type Selection = ReadonlySet<ItemKey>;

export const EMPTY_SELECTION: Selection = new Set();

export const key = (kind: ItemKind, id: string): ItemKey => `${kind}:${id}`;

export function idsOf(selection: Selection, kind: ItemKind): Set<string> {
  const out = new Set<string>();
  const prefix = `${kind}:`;
  for (const k of selection) if (k.startsWith(prefix)) out.add(k.slice(2));
  return out;
}

export function toggle(selection: Selection, item: ItemKey): Selection {
  const next = new Set(selection);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return next;
}
