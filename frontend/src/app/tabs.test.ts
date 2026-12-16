import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_TABS, TABS_KEY, closeTab, getTabs, lastUsedTab, moveTab, openTab, readStoredTabs, restoreTabs, retainTabs, updateTab } from './tabs';

const ids = () => getTabs().map((t) => t.id);
const storage = (value: string | null) => ({ getItem: (k: string) => (k === TABS_KEY ? value : null) });

describe('pestañas de proyectos', () => {
  beforeEach(() => restoreTabs()); // en Node no hay almacenamiento: empieza vacío

  it('abrir un proyecto ya abierto no lo duplica y lo marca como el último usado', () => {
    openTab('a');
    openTab('b');
    openTab('a', { name: 'Divisor' });
    expect(ids()).toEqual(['a', 'b']);
    expect(getTabs()[0]?.name).toBe('Divisor');
    expect(lastUsedTab()).toBe('a');
  });

  it('al cerrar la activa queda la vecina de la derecha, o la de la izquierda si era la última', () => {
    for (const id of ['a', 'b', 'c']) openTab(id);
    expect(closeTab('b')).toBe('c');
    expect(closeTab('c')).toBe('a');
    expect(closeTab('a')).toBeNull();
    expect(ids()).toEqual([]);
  });

  it('reordena arrastrando y renombra', () => {
    for (const id of ['a', 'b', 'c']) openTab(id);
    moveTab('c', 0);
    expect(ids()).toEqual(['c', 'a', 'b']);
    moveTab('c', 99);
    expect(ids()).toEqual(['a', 'b', 'c']);
    updateTab('b', { name: 'Filtro', plc: true });
    expect(getTabs()[1]).toEqual({ id: 'b', name: 'Filtro', plc: true });
  });

  it('pasado el máximo se cierra la pestaña usada hace más tiempo', () => {
    for (let i = 0; i < MAX_TABS; i++) openTab(`p${i}`);
    openTab('p0'); // p0 vuelve a usarse: la más antigua pasa a ser p1
    expect(openTab('nuevo')).toBe('p1');
    expect(ids()).toHaveLength(MAX_TABS);
    expect(ids()).not.toContain('p1');
  });

  it('descarta las pestañas de proyectos que ya no existen', () => {
    for (const id of ['a', 'b', 'c']) openTab(id);
    retainTabs((id) => id !== 'b');
    expect(ids()).toEqual(['a', 'c']);
  });

  it('lee la lista de esta pestaña del navegador y, si no hay, la última guardada', () => {
    const session = storage('[{"id":"s1","name":"Sesión"}]');
    const local = storage('[{"id":"l1","name":"Local","plc":true}]');
    expect(readStoredTabs(session, local)).toEqual([{ id: 's1', name: 'Sesión', plc: false }]);
    expect(readStoredTabs(storage(null), local)).toEqual([{ id: 'l1', name: 'Local', plc: true }]);
  });

  it('ignora datos dañados, ids no válidos y repetidos', () => {
    expect(readStoredTabs(storage('no es json'), null)).toEqual([]);
    expect(readStoredTabs(storage('{"id":"a"}'), null)).toEqual([]);
    expect(readStoredTabs(storage('[{"id":"../x"},{"id":"a"},{"id":"a"},null,{"name":"x"}]'), null)).toEqual([{ id: 'a', name: '', plc: false }]);
  });
});
