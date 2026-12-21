import type { Circuit, WireEnd } from '@elab/schema';
import type { Resolver } from './geometry';
import type { History } from './history';

/**
 * Mezcla de cambios de otra persona en el historial local. Un cambio ajeno se aplica a
 * todas las instantáneas (pasadas, presente y futuras): así «Deshacer» solo deshace lo
 * propio y nunca se lleva por delante lo que hizo la otra persona.
 */

interface Identified {
  readonly id: string;
}

interface ListPatch<T extends Identified> {
  readonly before: ReadonlyMap<string, T>;
  readonly after: ReadonlyMap<string, T>;
  readonly changed: ReadonlySet<string>;
}

const COLLECTIONS = ['components', 'wires', 'junctions', 'labels'] as const;

function listPatch<T extends Identified>(before: readonly T[], after: readonly T[]): ListPatch<T> | null {
  if (before === after) return null;
  const a = new Map(before.map((x) => [x.id, x]));
  const b = new Map(after.map((x) => [x.id, x]));
  const changed = new Set<string>();
  for (const [id, x] of b) if (a.get(id) !== x) changed.add(id);
  for (const id of a.keys()) if (!b.has(id)) changed.add(id);
  return changed.size > 0 ? { before: a, after: b, changed } : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fields = (v: object): Record<string, unknown> => Object.fromEntries(Object.entries(v));
const sameJson = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Copia en `target` los campos que cambian entre `before` y `after`; el resto se queda como está. */
function mergeFields(target: Record<string, unknown>, before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const out = new Map(Object.entries(target));
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const was = before[k];
    const now = after[k];
    if (sameJson(was, now)) continue;
    const mine = out.get(k);
    if (now === undefined) out.delete(k);
    else if (k === 'props' && isRecord(was) && isRecord(now) && isRecord(mine)) out.set(k, mergeFields(mine, was, now));
    else out.set(k, now);
  }
  return Object.fromEntries(out);
}

function patchList<T extends Identified>(list: readonly T[], patch: ListPatch<T>): readonly T[] {
  const present = new Set(list.map((x) => x.id));
  const out: T[] = [];
  let touched = false;
  for (const x of list) {
    const after = patch.after.get(x.id);
    if (!patch.changed.has(x.id)) out.push(x);
    else {
      touched = true;
      const before = patch.before.get(x.id);
      if (!after) continue;
      out.push(before && before !== x ? (mergeFields(fields(x), fields(before), fields(after)) as unknown as T) : after);
    }
  }
  for (const id of patch.changed) {
    const after = patch.after.get(id);
    // Solo se añade lo nuevo: lo que ya existía y falta aquí es que aún no se había creado (o se borró) en este paso.
    if (!after || present.has(id) || patch.before.has(id)) continue;
    touched = true;
    out.push(after);
  }
  return touched ? out : list;
}

/** Quita cables y etiquetas unidos a algo que ya no existe. Devuelve el mismo objeto si no sobra nada. */
export function pruneDangling(circuit: Circuit, resolve: Resolver): Circuit {
  const types = new Map(circuit.components.map((c) => [c.id, c.typeId]));
  const junctions = new Set(circuit.junctions.map((j) => j.id));
  const alive = (end: WireEnd): boolean => {
    if ('junctionId' in end) return junctions.has(end.junctionId);
    const typeId = types.get(end.componentId);
    if (typeId === undefined) return false;
    const def = resolve(typeId);
    return !def || def.pins.some((p) => p.id === end.pinId);
  };
  const wires = circuit.wires.filter((w) => alive(w.from) && alive(w.to));
  const labels = circuit.labels.filter((l) => alive(l.attachedTo));
  if (wires.length === circuit.wires.length && labels.length === circuit.labels.length) return circuit;
  return { ...circuit, wires, labels };
}

/** Aplica a todas las instantáneas de un historial la diferencia entre dos circuitos. */
export function rebaseHistory(history: History<Circuit>, from: Circuit, to: Circuit, resolve: Resolver): History<Circuit> {
  const patches = {
    components: listPatch(from.components, to.components),
    wires: listPatch(from.wires, to.wires),
    junctions: listPatch(from.junctions, to.junctions),
    labels: listPatch(from.labels, to.labels),
  };
  if (COLLECTIONS.every((k) => patches[k] === null)) return history;
  const apply = (c: Circuit): Circuit =>
    c === from
      ? to
      : pruneDangling(
          {
            components: patches.components ? [...patchList(c.components, patches.components)] : c.components,
            wires: patches.wires ? [...patchList(c.wires, patches.wires)] : c.wires,
            junctions: patches.junctions ? [...patchList(c.junctions, patches.junctions)] : c.junctions,
            labels: patches.labels ? [...patchList(c.labels, patches.labels)] : c.labels,
          },
          resolve,
        );
  return { past: history.past.map(apply), present: apply(history.present), future: history.future.map(apply) };
}
