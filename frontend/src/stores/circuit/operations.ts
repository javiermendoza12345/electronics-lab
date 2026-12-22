import { checkPropertyValue, defaultProps, type PropertyValue } from '@elab/component-sdk';
import type { Circuit, ComponentInstance, GridPoint, Junction, NetLabel, Wire, WireEnd } from '@elab/schema';
import { circuitBounds, componentBounds, endPosition, nearestOnPath, orthogonalPath, wirePath, type Resolver } from './geometry';
import { idsOf, key, type ItemKey, type Selection } from './selection';
import { t } from '../../app/i18n';

/**
 * Operaciones puras sobre el circuito. Cada una devuelve un circuito nuevo (o el mismo
 * objeto si no hay cambios) y nunca muta su entrada; así el historial funciona por
 * instantáneas y las pruebas no necesitan el lienzo.
 */

export interface EditContext {
  readonly resolve: Resolver;
  readonly newId: () => string;
}

export class EditError extends Error {
  override readonly name = 'EditError';
}

export const EMPTY_CIRCUIT: Circuit = { components: [], wires: [], junctions: [], labels: [] };

const REF = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const LABEL_NAME = /^[A-Za-z0-9_]{1,64}$/;

export const sameEnd = (a: WireEnd, b: WireEnd): boolean =>
  'junctionId' in a
    ? 'junctionId' in b && a.junctionId === b.junctionId
    : !('junctionId' in b) && a.componentId === b.componentId && a.pinId === b.pinId;

export const pinEnd = (componentId: string, pinId: string): WireEnd => ({ componentId, pinId });
export const junctionEnd = (junctionId: string): WireEnd => ({ junctionId });

/** Siguiente referencia libre para un prefijo: R1, R2... */
export function nextRef(circuit: Circuit, prefix: string, taken: ReadonlySet<string> = new Set()): string {
  const used = new Set([...circuit.components.map((c) => c.ref), ...taken]);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function addComponent(
  circuit: Circuit,
  ctx: EditContext,
  typeId: string,
  position: GridPoint,
): { circuit: Circuit; id: string } {
  const def = ctx.resolve(typeId);
  if (!def) throw new EditError(t('Tipo de componente desconocido: {0}', { 0: typeId }));
  const inst: ComponentInstance = {
    id: ctx.newId(),
    typeId,
    typeVersion: def.version,
    ref: nextRef(circuit, def.refPrefix),
    position: { x: position.x, y: position.y },
    rotation: 0,
    flipped: false,
    props: defaultProps(def),
  };
  return { circuit: { ...circuit, components: [...circuit.components, inst] }, id: inst.id };
}

/**
 * Añade un cable entre dos extremos existentes. No crea cables de un extremo a sí
 * mismo ni duplicados exactos; en esos casos devuelve el circuito sin cambios.
 */
export function addWire(
  circuit: Circuit,
  ctx: EditContext,
  from: WireEnd,
  to: WireEnd,
  points: readonly GridPoint[] = [],
): { circuit: Circuit; id: string | null } {
  const a = endPosition(circuit, from, ctx.resolve);
  const b = endPosition(circuit, to, ctx.resolve);
  if (!a || !b) throw new EditError(t('El cable debe unir dos terminales o uniones existentes.'));
  if (sameEnd(from, to)) return { circuit, id: null };
  const duplicate = circuit.wires.some(
    (w) => (sameEnd(w.from, from) && sameEnd(w.to, to)) || (sameEnd(w.from, to) && sameEnd(w.to, from)),
  );
  if (duplicate) return { circuit, id: null };
  // Se guardan los vértices canónicos del recorrido ortogonal (codos incluidos).
  const path = orthogonalPath([a, ...points, b]);
  const wire: Wire = { id: ctx.newId(), from, to, points: path.slice(1, -1).map((p) => ({ x: p.x, y: p.y })) };
  return { circuit: { ...circuit, wires: [...circuit.wires, wire] }, id: wire.id };
}

/**
 * Conecta en un punto de un cable existente. Si el punto coincide con un extremo, se
 * devuelve ese extremo; si no, se parte el cable en dos con una unión nueva.
 */
export function splitWire(
  circuit: Circuit,
  ctx: EditContext,
  wireId: string,
  at: GridPoint,
): { circuit: Circuit; end: WireEnd } {
  const wire = circuit.wires.find((w) => w.id === wireId);
  const path = wire && wirePath(circuit, wire, ctx.resolve);
  if (!wire || !path) throw new EditError(t('El cable no existe.'));
  const hit = nearestOnPath(path, at);
  if (!hit) throw new EditError(t('El cable no tiene recorrido.'));
  const isHit = (p: GridPoint | undefined): boolean => p !== undefined && p.x === hit.point.x && p.y === hit.point.y;
  if (isHit(path[0])) return { circuit, end: wire.from };
  if (isHit(path[path.length - 1])) return { circuit, end: wire.to };

  const junction: Junction = { id: ctx.newId(), position: hit.point };
  const notJunction = (p: GridPoint): boolean => p.x !== junction.position.x || p.y !== junction.position.y;
  const before = path.slice(1, hit.segment + 1).filter(notJunction);
  const after = path.slice(hit.segment + 1, -1).filter(notJunction);
  const jEnd = junctionEnd(junction.id);
  const a: Wire = { ...wire, to: jEnd, points: before };
  const b: Wire = { ...wire, id: ctx.newId(), from: jEnd, points: after };
  return {
    circuit: {
      ...circuit,
      junctions: [...circuit.junctions, junction],
      wires: circuit.wires.flatMap((w) => (w.id === wire.id ? [a, b] : [w])),
    },
    end: jEnd,
  };
}

/** Crea una unión libre (extremo de un cable que termina en el vacío). */
export function addJunction(circuit: Circuit, ctx: EditContext, at: GridPoint): { circuit: Circuit; id: string } {
  const junction: Junction = { id: ctx.newId(), position: { x: at.x, y: at.y } };
  return { circuit: { ...circuit, junctions: [...circuit.junctions, junction] }, id: junction.id };
}

function nextLabelName(circuit: Circuit): string {
  const used = new Set(circuit.labels.map((l) => l.name));
  let n = 1;
  while (used.has(`NET${n}`)) n++;
  return `NET${n}`;
}

export function addLabel(
  circuit: Circuit,
  ctx: EditContext,
  attachedTo: WireEnd,
  name?: string,
): { circuit: Circuit; id: string } {
  const position = endPosition(circuit, attachedTo, ctx.resolve);
  if (!position) throw new EditError(t('La etiqueta debe colocarse sobre un terminal o una unión.'));
  const labelName = name ?? nextLabelName(circuit);
  if (!LABEL_NAME.test(labelName)) throw new EditError(invalidLabelMessage);
  const label: NetLabel = { id: ctx.newId(), name: labelName, attachedTo, position: { x: position.x, y: position.y } };
  return { circuit: { ...circuit, labels: [...circuit.labels, label] }, id: label.id };
}

const invalidLabelMessage = t('El nombre de red solo admite letras, números y guion bajo (máximo 64).');

export function renameLabel(circuit: Circuit, labelId: string, name: string): Circuit {
  const trimmed = name.trim();
  if (!LABEL_NAME.test(trimmed)) throw new EditError(invalidLabelMessage);
  return { ...circuit, labels: circuit.labels.map((l) => (l.id === labelId ? { ...l, name: trimmed } : l)) };
}

export function setRef(circuit: Circuit, componentId: string, ref: string): Circuit {
  const trimmed = ref.trim();
  if (!REF.test(trimmed)) throw new EditError(t('La referencia debe empezar por una letra y usar solo letras, números y guion bajo.'));
  if (circuit.components.some((c) => c.id !== componentId && c.ref.toUpperCase() === trimmed.toUpperCase())) {
    throw new EditError(t('La referencia {0} ya está en uso.', { 0: trimmed }));
  }
  return { ...circuit, components: circuit.components.map((c) => (c.id === componentId ? { ...c, ref: trimmed } : c)) };
}

export function setProperty(circuit: Circuit, ctx: EditContext, componentId: string, prop: string, value: PropertyValue): Circuit {
  const inst = circuit.components.find((c) => c.id === componentId);
  const def = inst && ctx.resolve(inst.typeId);
  const propDef = def?.properties.find((p) => p.key === prop);
  if (!inst || !propDef) throw new EditError(t('Propiedad desconocida.'));
  const error = checkPropertyValue(propDef, value);
  if (error) throw new EditError(`${propDef.label}: ${error}.`);
  return {
    ...circuit,
    components: circuit.components.map((c) => (c.id === componentId ? { ...c, props: { ...c.props, [prop]: value } } : c)),
  };
}

/** Extremos que se mueven junto con los elementos seleccionados. */
function movingEnds(selection: Selection): (end: WireEnd) => boolean {
  const comps = idsOf(selection, 'c');
  const juncs = idsOf(selection, 'j');
  return (end) => ('junctionId' in end ? juncs.has(end.junctionId) : comps.has(end.componentId));
}

/** Desplaza componentes, uniones y los vértices de los cables arrastrados con ellos. */
export function moveItems(circuit: Circuit, ctx: EditContext, selection: Selection, dx: number, dy: number): Circuit {
  if ((dx === 0 && dy === 0) || selection.size === 0) return circuit;
  const comps = idsOf(selection, 'c');
  const juncs = idsOf(selection, 'j');
  const wires = idsOf(selection, 'w');
  const moves = movingEnds(selection);
  const shift = (p: GridPoint): GridPoint => ({ x: p.x + dx, y: p.y + dy });

  const next: Circuit = {
    components: circuit.components.map((c) => (comps.has(c.id) ? { ...c, position: shift(c.position) } : c)),
    junctions: circuit.junctions.map((j) => (juncs.has(j.id) ? { ...j, position: shift(j.position) } : j)),
    wires: circuit.wires.map((w) => (wires.has(w.id) || (moves(w.from) && moves(w.to)) ? { ...w, points: w.points.map(shift) } : w)),
    labels: circuit.labels,
  };
  return syncLabels(next, ctx.resolve);
}

/** Recoloca cada etiqueta sobre el terminal o la unión a la que está unida. */
export function syncLabels(circuit: Circuit, resolve: Resolver): Circuit {
  let changed = false;
  const labels = circuit.labels.map((l) => {
    const p = endPosition(circuit, l.attachedTo, resolve);
    if (!p || (p.x === l.position.x && p.y === l.position.y)) return l;
    changed = true;
    return { ...l, position: { x: p.x, y: p.y } };
  });
  return changed ? { ...circuit, labels } : circuit;
}

type Transform = (c: ComponentInstance) => Pick<ComponentInstance, 'rotation' | 'flipped'>;

/** Aplica un cambio de orientación manteniendo el centro del componente en su sitio. */
function reorient(circuit: Circuit, ctx: EditContext, selection: Selection, transform: Transform): Circuit {
  const comps = idsOf(selection, 'c');
  if (comps.size === 0) return circuit;
  const center = (c: ComponentInstance): GridPoint => {
    const def = ctx.resolve(c.typeId);
    if (!def) return c.position;
    const b = componentBounds(c, def);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const components = circuit.components.map((c) => {
    if (!comps.has(c.id)) return c;
    const before = center(c);
    const turned = { ...c, ...transform(c) };
    const after = center(turned);
    return { ...turned, position: { x: c.position.x + Math.round(before.x - after.x), y: c.position.y + Math.round(before.y - after.y) } };
  });
  return syncLabels({ ...circuit, components }, ctx.resolve);
}

export const rotateItems = (circuit: Circuit, ctx: EditContext, selection: Selection): Circuit =>
  reorient(circuit, ctx, selection, (c) => ({ rotation: ((c.rotation + 90) % 360) as ComponentInstance['rotation'], flipped: c.flipped }));

export const flipItems = (circuit: Circuit, ctx: EditContext, selection: Selection): Circuit =>
  reorient(circuit, ctx, selection, (c) => ({ rotation: c.rotation, flipped: !c.flipped }));

/**
 * Borra la selección y todo lo que dependa de ella: cables y etiquetas de los
 * componentes o uniones borrados, y las uniones que se quedan sin cables.
 */
export function deleteItems(circuit: Circuit, selection: Selection): Circuit {
  if (selection.size === 0) return circuit;
  const comps = idsOf(selection, 'c');
  const juncs = idsOf(selection, 'j');
  const wires = idsOf(selection, 'w');
  const labels = idsOf(selection, 'l');
  const gone = (end: WireEnd): boolean => ('junctionId' in end ? juncs.has(end.junctionId) : comps.has(end.componentId));

  const keptWires = circuit.wires.filter((w) => !wires.has(w.id) && !gone(w.from) && !gone(w.to));
  const keptLabels = circuit.labels.filter((l) => !labels.has(l.id) && !gone(l.attachedTo));
  const used = new Set<string>();
  for (const w of keptWires) for (const e of [w.from, w.to]) if ('junctionId' in e) used.add(e.junctionId);
  for (const l of keptLabels) if ('junctionId' in l.attachedTo) used.add(l.attachedTo.junctionId);

  return {
    components: circuit.components.filter((c) => !comps.has(c.id)),
    junctions: circuit.junctions.filter((j) => !juncs.has(j.id) && used.has(j.id)),
    wires: keptWires,
    labels: keptLabels,
  };
}

/** Copia autocontenida de la selección: solo cables y etiquetas cuyos extremos se copian. */
export function extractFragment(circuit: Circuit, selection: Selection): Circuit {
  const comps = idsOf(selection, 'c');
  const juncs = idsOf(selection, 'j');
  const inside = (end: WireEnd): boolean => ('junctionId' in end ? juncs.has(end.junctionId) : comps.has(end.componentId));
  return {
    components: circuit.components.filter((c) => comps.has(c.id)),
    junctions: circuit.junctions.filter((j) => juncs.has(j.id)),
    wires: circuit.wires.filter((w) => inside(w.from) && inside(w.to)),
    labels: circuit.labels.filter((l) => inside(l.attachedTo)),
  };
}

/** Pega un fragmento con ids y referencias nuevas, desplazado `offset`. Devuelve la nueva selección. */
export function pasteFragment(
  circuit: Circuit,
  ctx: EditContext,
  fragment: Circuit,
  offset: GridPoint,
): { circuit: Circuit; selection: Selection } {
  const ids = new Map<string, string>();
  const remap = (kind: string, id: string): string => {
    const k = `${kind}:${id}`;
    let v = ids.get(k);
    if (!v) {
      v = ctx.newId();
      ids.set(k, v);
    }
    return v;
  };
  const shift = (p: GridPoint): GridPoint => ({ x: p.x + offset.x, y: p.y + offset.y });
  const end = (e: WireEnd): WireEnd =>
    'junctionId' in e ? junctionEnd(remap('j', e.junctionId)) : pinEnd(remap('c', e.componentId), e.pinId);

  const taken = new Set<string>();
  const components = fragment.components.map((c) => {
    const prefix = ctx.resolve(c.typeId)?.refPrefix ?? withoutTrailingDigits(c.ref);
    const ref = nextRef(circuit, prefix, taken);
    taken.add(ref);
    return { ...c, id: remap('c', c.id), ref, position: shift(c.position), props: { ...c.props }, ...(c.group ? { group: remap('g', c.group) } : {}) };
  });
  const junctions = fragment.junctions.map((j) => ({ id: remap('j', j.id), position: shift(j.position) }));
  const wires = fragment.wires.map((w) => ({ ...w, id: remap('w', w.id), from: end(w.from), to: end(w.to), points: w.points.map(shift) }));
  const labels = fragment.labels.map((l) => ({ ...l, id: remap('l', l.id), attachedTo: end(l.attachedTo), position: shift(l.position) }));

  const selection = new Set<ItemKey>([
    ...components.map((c) => key('c', c.id)),
    ...junctions.map((j) => key('j', j.id)),
    ...wires.map((w) => key('w', w.id)),
    ...labels.map((l) => key('l', l.id)),
  ]);
  return {
    circuit: {
      components: [...circuit.components, ...components],
      junctions: [...circuit.junctions, ...junctions],
      wires: [...circuit.wires, ...wires],
      labels: [...circuit.labels, ...labels],
    },
    selection,
  };
}

const INSERT_GAP = 8;
const GROUND_LABELS = new Set(['GND', '0']);

/**
 * Añade un circuito nuevo, cuyos identificadores no existen todavía, a la derecha de lo que ya
 * hay (o centrado si está vacío). Conserva los identificadores, porque los programas de las
 * placas apuntan a ellos, y cambia solo las referencias y etiquetas que ya estén en uso.
 */
export function insertFragment(circuit: Circuit, ctx: EditContext, fragment: Circuit): { circuit: Circuit; selection: Selection } {
  const here = circuitBounds(circuit, ctx.resolve);
  const box = circuitBounds(fragment, ctx.resolve) ?? { x: 0, y: 0, width: 0, height: 0 };
  const target = here ? { x: here.x + here.width + INSERT_GAP, y: here.y } : { x: -box.width / 2, y: -box.height / 2 };
  const dx = Math.ceil(target.x - box.x);
  const dy = Math.round(target.y - box.y);
  const shift = (p: GridPoint): GridPoint => ({ x: p.x + dx, y: p.y + dy });

  const used = new Set(circuit.components.map((c) => c.ref.toUpperCase()));
  const taken = new Set(fragment.components.map((c) => c.ref));
  const components = fragment.components.map((c) => {
    let ref = c.ref;
    if (used.has(ref.toUpperCase())) {
      ref = nextRef(circuit, ctx.resolve(c.typeId)?.refPrefix ?? withoutTrailingDigits(ref), taken);
      taken.add(ref);
    }
    return { ...c, ref, position: shift(c.position) };
  });
  const names = new Set(circuit.labels.map((l) => l.name));
  const renamed = new Map<string, string>();
  for (const { name } of fragment.labels) {
    if (renamed.has(name)) continue;
    let next = name;
    let n = 2;
    while (!GROUND_LABELS.has(name) && names.has(next)) next = `${name}_${n++}`;
    names.add(next);
    renamed.set(name, next);
  }
  return {
    circuit: {
      components: [...circuit.components, ...components],
      junctions: [...circuit.junctions, ...fragment.junctions.map((j) => ({ ...j, position: shift(j.position) }))],
      wires: [...circuit.wires, ...fragment.wires.map((w) => ({ ...w, points: w.points.map(shift) }))],
      labels: [...circuit.labels, ...fragment.labels.map((l) => ({ ...l, name: renamed.get(l.name) ?? l.name, position: shift(l.position) }))],
    },
    selection: new Set<ItemKey>(components.map((c) => key('c', c.id))),
  };
}

/** Elimina de la selección los elementos que ya no existen (tras deshacer, por ejemplo). */
export function pruneSelection(circuit: Circuit, selection: Selection): Selection {
  if (selection.size === 0) return selection;
  const exists = new Set<ItemKey>([
    ...circuit.components.map((c) => key('c', c.id)),
    ...circuit.junctions.map((j) => key('j', j.id)),
    ...circuit.wires.map((w) => key('w', w.id)),
    ...circuit.labels.map((l) => key('l', l.id)),
  ]);
  const next = new Set([...selection].filter((k) => exists.has(k)));
  return next.size === selection.size ? selection : next;
}

/** «R12» → «R». Sin expresión regular anclada al final, que es cuadrática con textos largos. */
function withoutTrailingDigits(ref: string): string {
  let end = ref.length;
  const digit = (ch: string | undefined): boolean => ch !== undefined && ch >= '0' && ch <= '9';
  while (end > 0 && digit(ref[end - 1])) end--;
  return ref.slice(0, end);
}
