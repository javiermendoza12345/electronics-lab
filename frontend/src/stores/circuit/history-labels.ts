import type { Circuit, ComponentInstance } from '@elab/schema';
import { t } from '../../app/i18n';

const many = (n: number, one: string, other: string): string => (n === 1 ? one : `${n} ${other}`);

/** Lista de referencias, cortada a las tres primeras. */
function refs(list: readonly ComponentInstance[]): string {
  const names = list.slice(0, 3).map((c) => c.ref);
  return list.length > 3 ? `${names.join(', ')}…` : names.join(', ');
}

/** Altas y bajas de componentes y cables, o null si no hubo ninguna. */
function describeAddRemove(prev: Circuit, next: Circuit): string | null {
  const before = new Set(prev.components.map((c) => c.id));
  const after = new Set(next.components.map((c) => c.id));
  const added = next.components.filter((c) => !before.has(c.id));
  const removed = prev.components.filter((c) => !after.has(c.id));
  const prevWires = new Set(prev.wires.map((w) => w.id));
  const nextWires = new Set(next.wires.map((w) => w.id));
  const wiresAdded = next.wires.filter((w) => !prevWires.has(w.id)).length;
  const wiresRemoved = prev.wires.filter((w) => !nextWires.has(w.id)).length;
  if (added.length > 0 && removed.length === 0) return added.length === 1 ? t('Añadir {0}', { 0: refs(added) }) : t('Pegar {0}', { 0: refs(added) });
  if (removed.length > 0) return t('Borrar {0}{1}', { 0: refs(removed), 1: wiresRemoved > 0 ? ` y ${many(wiresRemoved, 'un cable', 'cables')}` : '' });
  if (wiresAdded > 0 && wiresRemoved === 0) return wiresAdded === 1 ? t('Cable nuevo') : t('{0} cables nuevos', { 0: wiresAdded });
  if (wiresRemoved > 0 && wiresAdded === 0) return t('Borrar {0}', { 0: many(wiresRemoved, 'cable', 'cables') });
  return null;
}

/** Cambios en componentes que siguen en el circuito, o null si no hubo ninguno. */
function describeEdits(prev: Circuit, next: Circuit): string | null {
  const before = new Map(prev.components.map((c) => [c.id, c]));
  const was = (c: ComponentInstance): ComponentInstance => before.get(c.id) ?? c;
  const changed = next.components.filter((c) => before.get(c.id) !== c);
  if (changed.length === 0) return null;
  const regrouped = changed.filter((c) => c.group !== was(c).group);
  if (regrouped.length > 0) return regrouped.some((c) => c.group) ? t('Agrupar {0}', { 0: refs(regrouped) }) : t('Desagrupar {0}', { 0: refs(regrouped) });
  const renamed = changed.filter((c) => c.ref !== was(c).ref);
  if (renamed.length === 1 && renamed[0]) return t('Renombrar {0} a {1}', { 0: was(renamed[0]).ref, 1: renamed[0].ref });
  const checks: [string, (c: ComponentInstance) => boolean][] = [
    [t('Girar'), (c) => c.rotation !== was(c).rotation],
    [t('Reflejar'), (c) => c.flipped !== was(c).flipped],
    [t('Mover'), (c) => c.position.x !== was(c).position.x || c.position.y !== was(c).position.y],
  ];
  for (const [verb, test] of checks) {
    const hit = changed.filter(test);
    if (hit.length > 0) return `${verb} ${refs(hit)}`;
  }
  const p = changed.find((c) => c.props !== was(c).props);
  if (!p) return null;
  const keys = Object.keys({ ...p.props, ...was(p).props }).filter((k) => p.props[k] !== was(p).props[k]);
  return t('Cambiar {0}{1}', { 0: p.ref, 1: keys.length > 0 ? ` (${keys.join(', ')})` : '' });
}

/** Cambios en cables existentes, etiquetas y uniones. */
function describeOther(prev: Circuit, next: Circuit): string {
  const prevW = new Map(prev.wires.map((w) => [w.id, w]));
  const colored = next.wires.filter((w) => prevW.get(w.id) && prevW.get(w.id)?.color !== w.color);
  if (colored.length > 0) return t('Color de {0}', { 0: many(colored.length, 'cable', 'cables') });
  if (next.wires.some((w) => prevW.get(w.id) !== w)) return t('Mover cable');
  if (next.labels !== prev.labels) return next.labels.length > prev.labels.length ? t('Etiqueta nueva') : t('Editar etiquetas');
  if (next.junctions !== prev.junctions) return t('Editar uniones');
  return t('Editar');
}

/**
 * Describe en una línea el cambio entre dos versiones del circuito, para la lista del
 * historial: «Añadir R1», «Mover 3 componentes», «Cable nuevo»…
 */
export function describeChange(prev: Circuit, next: Circuit): string {
  return describeAddRemove(prev, next) ?? describeEdits(prev, next) ?? describeOther(prev, next);
}
