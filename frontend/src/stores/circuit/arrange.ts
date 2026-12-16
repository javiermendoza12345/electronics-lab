import type { ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { componentBounds, type Rect } from './geometry';
import { moveItems, type EditContext } from './operations';
import { idsOf, key, type ItemKey, type Selection } from './selection';

/** Alineaciones y repartos de la barra «Organizar». */
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom' | 'hspread' | 'vspread';

interface Unit {
  readonly ids: readonly string[];
  /** Caja que ocupa en pantalla: la pieza (o su dibujo realista) más sus rótulos. */
  readonly box: Rect;
}

export interface AlignOptions {
  /**
   * Cambia la definición con la que se mide cada pieza; la vista realista añade aquí la
   * caja de su dibujo, que suele ser más grande que el símbolo.
   */
  readonly measure?: (def: ComponentDefinition) => ComponentDefinition;
}

/** Separación mínima (en celdas) entre dos piezas después de alinear o repartir. */
export const ARRANGE_GAP = 1;
/** Alto que ocupa un rótulo (referencia o valor) encima o debajo de una pieza horizontal. */
const LABEL_HEIGHT = 1.6;
/** Ancho reservado a la derecha de una pieza vertical para su referencia y su valor. */
const LABEL_WIDTH = 4;

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/**
 * Caja de una pieza con sus rótulos, colocados como los dibuja el lienzo: encima y debajo
 * si la pieza es horizontal, a la derecha si es vertical. La masa no lleva rótulos.
 */
export function footprint(inst: ComponentInstance, def: ComponentDefinition): Rect {
  const b = componentBounds(inst, def);
  if (def.typeId === 'power.ground') return b;
  const hasValue = def.valueProperty !== undefined;
  if (b.width >= b.height) {
    const below = hasValue ? LABEL_HEIGHT : 0;
    return { x: b.x, y: b.y - LABEL_HEIGHT, width: b.width, height: b.height + LABEL_HEIGHT + below };
  }
  return { ...b, width: b.width + LABEL_WIDTH };
}

/** Componentes seleccionados agrupados en unidades: cada grupo se mueve como una pieza. */
function units(circuit: Circuit, ctx: EditContext, selection: Selection, options: AlignOptions): Unit[] {
  const ids = idsOf(selection, 'c');
  const byUnit = new Map<string, { ids: string[]; box: Rect }>();
  for (const c of circuit.components) {
    if (!ids.has(c.id)) continue;
    const base = ctx.resolve(c.typeId);
    if (!base) continue;
    const box = footprint(c, options.measure ? options.measure(base) : base);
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

type Move = { dx: number; dy: number };

/** Desplazamientos (enteros) para repartir las unidades con la misma separación (al menos tres). */
function spreadMoves(list: readonly Unit[], all: Rect, horizontal: boolean): Map<Unit, Move> {
  const moves = new Map<Unit, Move>();
  if (list.length < 3) return moves;
  const start = (r: Rect): number => (horizontal ? r.x : r.y);
  const size = (r: Rect): number => (horizontal ? r.width : r.height);
  const center = horizontal ? cx : cy;
  const sorted = [...list].sort((a, b) => center(a.box) - center(b.box));
  const total = sorted.reduce((s, u) => s + size(u.box), 0);
  // Si no caben en el espacio que ocupan, se separan lo mínimo y la fila crece.
  const gap = Math.max(ARRANGE_GAP, (size(all) - total) / (sorted.length - 1));
  let at = start(all);
  let prevEnd = -Infinity;
  for (const u of sorted) {
    let d = Math.round(at - start(u.box));
    // El redondeo a la rejilla no puede acercarla a la anterior más de la separación mínima.
    while (start(u.box) + d < prevEnd + ARRANGE_GAP - 1e-9) d++;
    moves.set(u, horizontal ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    prevEnd = start(u.box) + d + size(u.box);
    at += size(u.box) + gap;
  }
  return moves;
}

/** Desplazamientos (enteros) para alinear las unidades por un borde o por su centro. */
function alignMoves(list: readonly Unit[], all: Rect, mode: Exclude<AlignMode, 'hspread' | 'vspread'>): Map<Unit, Move> {
  const moves = new Map<Unit, Move>();
  for (const u of list) {
    const b = u.box;
    const target: Record<typeof mode, Move> = {
      left: { dx: all.x - b.x, dy: 0 },
      hcenter: { dx: cx(all) - cx(b), dy: 0 },
      right: { dx: all.x + all.width - (b.x + b.width), dy: 0 },
      top: { dx: 0, dy: all.y - b.y },
      vcenter: { dx: 0, dy: cy(all) - cy(b) },
      bottom: { dx: 0, dy: all.y + all.height - (b.y + b.height) },
    };
    const m = target[mode];
    moves.set(u, { dx: Math.round(m.dx), dy: Math.round(m.dy) });
  }
  return moves;
}

const shifted = (r: Rect, m: Move): Rect => ({ ...r, x: r.x + m.dx, y: r.y + m.dy });

/**
 * Al alinear en un eje, las piezas que acaban una encima de otra se separan en el otro eje:
 * se recorren en su orden original y cada una baja (o se aparta a la derecha) lo justo
 * para dejar la separación mínima con las ya colocadas. Las que no chocan no se mueven.
 */
function separate(list: readonly Unit[], moves: Map<Unit, Move>, vertical: boolean): void {
  const lo = (r: Rect): number => (vertical ? r.y : r.x);
  const len = (r: Rect): number => (vertical ? r.height : r.width);
  const crossLo = (r: Rect): number => (vertical ? r.x : r.y);
  const crossLen = (r: Rect): number => (vertical ? r.width : r.height);
  const crosses = (a: Rect, b: Rect): boolean =>
    crossLo(a) < crossLo(b) + crossLen(b) && crossLo(b) < crossLo(a) + crossLen(a);
  const sorted = [...list].sort((a, b) => lo(a.box) - lo(b.box) || crossLo(a.box) - crossLo(b.box));
  const placed: Rect[] = [];
  for (const u of sorted) {
    const m = moves.get(u) ?? { dx: 0, dy: 0 };
    let push = 0;
    for (let changed = true; changed; ) {
      changed = false;
      const box = shifted(u.box, vertical ? { dx: m.dx, dy: m.dy + push } : { dx: m.dx + push, dy: m.dy });
      for (const p of placed) {
        if (!crosses(box, p)) continue;
        if (lo(box) >= lo(p) + len(p) + ARRANGE_GAP - 1e-9 || lo(box) + len(box) + ARRANGE_GAP <= lo(p) + 1e-9) continue;
        // Choca: se coloca después de `p` (en la rejilla).
        push += Math.ceil(lo(p) + len(p) + ARRANGE_GAP - lo(box) - 1e-9);
        changed = true;
        break;
      }
    }
    const final = vertical ? { dx: m.dx, dy: m.dy + push } : { dx: m.dx + push, dy: m.dy };
    moves.set(u, final);
    placed.push(shifted(u.box, final));
  }
}

/**
 * Alinea los componentes seleccionados por sus bordes o sus centros, o los reparte con la
 * misma separación. Se mide lo que se ve (dibujo y rótulos) y ninguna pieza queda encima de
 * otra: si al alinear dos chocan, se apartan en el otro eje. Los cables que van de una pieza
 * a otra se recolocan como al arrastrar.
 */
export function alignItems(circuit: Circuit, ctx: EditContext, selection: Selection, mode: AlignMode, options: AlignOptions = {}): Circuit {
  const list = units(circuit, ctx, selection, options);
  const [first, ...rest] = list;
  if (!first || rest.length === 0) return circuit;
  const all = rest.reduce((acc, u) => union(acc, u.box), first.box);
  let moves: Map<Unit, Move>;
  if (mode === 'hspread' || mode === 'vspread') moves = spreadMoves(list, all, mode === 'hspread');
  else {
    moves = alignMoves(list, all, mode);
    // Alinear en x (izquierda, centro, derecha) deja una columna: se separa en vertical.
    separate(list, moves, mode === 'left' || mode === 'hcenter' || mode === 'right');
  }
  let next = circuit;
  for (const [u, { dx, dy }] of moves) {
    if (dx === 0 && dy === 0) continue;
    const sel = new Set<ItemKey>(u.ids.map((id) => key('c', id)));
    next = moveItems(next, ctx, sel, dx, dy);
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
