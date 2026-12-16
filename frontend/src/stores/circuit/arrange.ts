import type { Circuit, ComponentInstance } from '@elab/schema';
import { componentBounds, type Rect } from './geometry';
import { moveItems, type EditContext } from './operations';
import { idsOf, key, type ItemKey, type Selection } from './selection';

/** Alineaciones y repartos de la barra «Organizar». */
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspread' | 'vspread';

interface Unit {
  readonly ids: readonly string[];
  readonly box: Rect;
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** Componentes seleccionados agrupados en unidades: cada grupo se mueve como una pieza. */
function units(circuit: Circuit, ctx: EditContext, selection: Selection): Unit[] {
  const ids = idsOf(selection, 'c');
  const byUnit = new Map<string, { ids: string[]; box: Rect }>();
  for (const c of circuit.components) {
    if (!ids.has(c.id)) continue;
    const def = ctx.resolve(c.typeId);
    if (!def) continue;
    const box = componentBounds(c, def);
    const k = c.group ? `g:${c.group}` : `c:${c.id}`;
    const u = byUnit.get(k);
    if (u) {
      u.ids.push(c.id);
      u.box = union(u.box, box);
    } else byUnit.set(k, { ids: [c.id], box });
  }
  return [...byUnit.values()];
}

const cx = (r: Rect): number => r.x + r.width / 2;
const cy = (r: Rect): number => r.y + r.height / 2;

/** Desplazamientos para repartir las unidades con la misma separación (al menos tres). */
function spreadMoves(list: readonly Unit[], all: Rect, horizontal: boolean): Map<Unit, { dx: number; dy: number }> {
  const moves = new Map<Unit, { dx: number; dy: number }>();
  if (list.length < 3) return moves;
  const start = (r: Rect): number => (horizontal ? r.x : r.y);
  const size = (r: Rect): number => (horizontal ? r.width : r.height);
  const center = horizontal ? cx : cy;
  const sorted = [...list].sort((a, b) => center(a.box) - center(b.box));
  const total = sorted.reduce((s, u) => s + size(u.box), 0);
  const gap = (size(all) - total) / (sorted.length - 1);
  let at = start(all);
  for (const u of sorted) {
    const d = at - start(u.box);
    moves.set(u, horizontal ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    at += size(u.box) + gap;
  }
  return moves;
}

/** Desplazamientos para alinear las unidades por un borde o por su centro. */
function alignMoves(list: readonly Unit[], all: Rect, mode: Exclude<AlignMode, 'hspread' | 'vspread'>): Map<Unit, { dx: number; dy: number }> {
  const moves = new Map<Unit, { dx: number; dy: number }>();
  for (const u of list) {
    const b = u.box;
    const target: Record<typeof mode, { dx: number; dy: number }> = {
      left: { dx: all.x - b.x, dy: 0 },
      hcenter: { dx: cx(all) - cx(b), dy: 0 },
      right: { dx: all.x + all.width - (b.x + b.width), dy: 0 },
      top: { dx: 0, dy: all.y - b.y },
      vcenter: { dx: 0, dy: cy(all) - cy(b) },
      bottom: { dx: 0, dy: all.y + all.height - (b.y + b.height) },
    };
    moves.set(u, target[mode]);
  }
  return moves;
}

/**
 * Alinea los componentes seleccionados por sus bordes o sus centros, o los reparte con la
 * misma separación. Los cables que van de una pieza a otra se recolocan como al arrastrar.
 */
export function alignItems(circuit: Circuit, ctx: EditContext, selection: Selection, mode: AlignMode): Circuit {
  const list = units(circuit, ctx, selection);
  const [first, ...rest] = list;
  if (!first || rest.length === 0) return circuit;
  const all = rest.reduce((acc, u) => union(acc, u.box), first.box);
  const moves = mode === 'hspread' || mode === 'vspread' ? spreadMoves(list, all, mode === 'hspread') : alignMoves(list, all, mode);
  if (moves.size === 0) return circuit;
  let next = circuit;
  for (const [u, { dx, dy }] of moves) {
    // La posición de cada pieza queda en la rejilla.
    const sel = new Set<ItemKey>(u.ids.map((id) => key('c', id)));
    next = moveItems(next, ctx, sel, Math.round(dx), Math.round(dy));
  }
  return next;
}

/** Agrupa los componentes seleccionados (al menos dos) en un grupo nuevo. */
export function groupItems(circuit: Circuit, ctx: EditContext, selection: Selection): Circuit {
  const ids = idsOf(selection, 'c');
  if (ids.size < 2) return circuit;
  const group = ctx.newId();
  return { ...circuit, components: circuit.components.map((c) => (ids.has(c.id) ? { ...c, group } : c)) };
}

/** Deshace los grupos de los componentes seleccionados. */
export function ungroupItems(circuit: Circuit, selection: Selection): Circuit {
  const ids = idsOf(selection, 'c');
  if (!circuit.components.some((c) => ids.has(c.id) && c.group)) return circuit;
  return {
    ...circuit,
    components: circuit.components.map((c): ComponentInstance => {
      if (!ids.has(c.id) || !c.group) return c;
      const rest = { ...c };
      delete rest.group;
      return rest;
    }),
  };
}

/** Amplía la selección a todos los miembros de cada grupo que tenga alguno seleccionado. */
export function expandGroups(circuit: Circuit, selection: Selection): Selection {
  const ids = idsOf(selection, 'c');
  const groups = new Set(circuit.components.filter((c) => ids.has(c.id) && c.group).map((c) => c.group));
  if (groups.size === 0) return selection;
  const out = new Set(selection);
  for (const c of circuit.components) if (c.group && groups.has(c.group)) out.add(key('c', c.id));
  return out.size === selection.size ? selection : out;
}

/** Quita de la selección un elemento y, si es de un grupo, todo su grupo. */
export function deselectWithGroup(circuit: Circuit, selection: Selection, item: ItemKey): Selection {
  const out = new Set(selection);
  out.delete(item);
  const group = item.startsWith('c:') ? circuit.components.find((c) => c.id === item.slice(2))?.group : undefined;
  if (group) for (const c of circuit.components) if (c.group === group) out.delete(key('c', c.id));
  return out;
}

/** Cambia el color de los cables seleccionados; `null` vuelve al color automático. */
export function setWireColor(circuit: Circuit, selection: Selection, color: string | null): Circuit {
  const ids = idsOf(selection, 'w');
  if (ids.size === 0) return circuit;
  let changed = false;
  const wires = circuit.wires.map((w) => {
    if (!ids.has(w.id) || (w.color ?? null) === color) return w;
    changed = true;
    if (color === null) {
      const rest = { ...w };
      delete rest.color;
      return rest;
    }
    return { ...w, color };
  });
  return changed ? { ...circuit, wires } : circuit;
}
