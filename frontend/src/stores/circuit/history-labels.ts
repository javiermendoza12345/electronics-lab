import type { Circuit, ComponentInstance } from '@elab/schema';

const many = (n: number, one: string, other: string): string => (n === 1 ? one : `${n} ${other}`);

/** Lista de referencias, cortada a las tres primeras. */
function refs(list: readonly ComponentInstance[]): string {
  const names = list.slice(0, 3).map((c) => c.ref);
  return list.length > 3 ? `${names.join(', ')}…` : names.join(', ');
}

/**
 * Describe en una línea el cambio entre dos versiones del circuito, para la lista del
 * historial: «Añadir R1», «Mover 3 componentes», «Cable nuevo»…
 */
export function describeChange(prev: Circuit, next: Circuit): string {
  const before = new Map(prev.components.map((c) => [c.id, c]));
  const after = new Map(next.components.map((c) => [c.id, c]));
  const added = next.components.filter((c) => !before.has(c.id));
  const removed = prev.components.filter((c) => !after.has(c.id));
  const prevWires = new Set(prev.wires.map((w) => w.id));
  const nextWires = new Set(next.wires.map((w) => w.id));
  const wiresAdded = next.wires.filter((w) => !prevWires.has(w.id)).length;
  const wiresRemoved = prev.wires.filter((w) => !nextWires.has(w.id)).length;

  if (added.length > 0 && removed.length === 0) return added.length === 1 ? `Añadir ${refs(added)}` : `Pegar ${refs(added)}`;
  if (removed.length > 0) return `Borrar ${refs(removed)}${wiresRemoved > 0 ? ` y ${many(wiresRemoved, 'un cable', 'cables')}` : ''}`;
  if (wiresAdded > 0 && wiresRemoved === 0) return wiresAdded === 1 ? 'Cable nuevo' : `${wiresAdded} cables nuevos`;
  if (wiresRemoved > 0 && wiresAdded === 0) return `Borrar ${many(wiresRemoved, 'cable', 'cables')}`;

  const changed = next.components.filter((c) => before.get(c.id) !== c);
  const was = (c: ComponentInstance): ComponentInstance => before.get(c.id) ?? c;
  if (changed.length > 0) {
    const moved = changed.filter((c) => c.position.x !== was(c).position.x || c.position.y !== was(c).position.y);
    const rotated = changed.filter((c) => c.rotation !== was(c).rotation);
    const flipped = changed.filter((c) => c.flipped !== was(c).flipped);
    const regrouped = changed.filter((c) => c.group !== was(c).group);
    const renamed = changed.filter((c) => c.ref !== was(c).ref);
    if (regrouped.length > 0) return regrouped.some((c) => c.group) ? `Agrupar ${refs(regrouped)}` : `Desagrupar ${refs(regrouped)}`;
    if (renamed.length === 1 && renamed[0]) return `Renombrar ${was(renamed[0]).ref} a ${renamed[0].ref}`;
    if (rotated.length > 0) return `Girar ${refs(rotated)}`;
    if (flipped.length > 0) return `Reflejar ${refs(flipped)}`;
    if (moved.length > 0) return `Mover ${refs(moved)}`;
    const props = changed.filter((c) => c.props !== was(c).props);
    if (props.length > 0 && props[0]) {
      const p = props[0];
      const keys = Object.keys({ ...p.props, ...was(p).props }).filter((k) => p.props[k] !== was(p).props[k]);
      return `Cambiar ${p.ref}${keys.length > 0 ? ` (${keys.join(', ')})` : ''}`;
    }
  }
  const prevW = new Map(prev.wires.map((w) => [w.id, w]));
  const colored = next.wires.filter((w) => prevW.get(w.id) && prevW.get(w.id)?.color !== w.color);
  if (colored.length > 0) return `Color de ${many(colored.length, 'cable', 'cables')}`;
  if (next.wires.some((w) => prevW.get(w.id) !== w)) return 'Mover cable';
  if (next.labels !== prev.labels) return next.labels.length > prev.labels.length ? 'Etiqueta nueva' : 'Editar etiquetas';
  if (next.junctions !== prev.junctions) return 'Editar uniones';
  return 'Editar';
}
