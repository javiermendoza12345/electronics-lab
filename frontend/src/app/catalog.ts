import { createCatalog } from '@elab/catalog';
import { ComponentRegistry, type ComponentDefinition } from '@elab/component-sdk';
import type { EditContext } from '../stores/circuit/operations';
import { lang, t } from './i18n';

/**
 * Textos de una pieza en el idioma de la interfaz: nombre, propiedades y descripción. Los
 * identificadores y los valores (las opciones de una lista, por ejemplo) no cambian, así un
 * proyecto se abre igual en cualquier idioma.
 */
export function translateDefinition(def: ComponentDefinition): ComponentDefinition {
  return {
    ...def,
    name: t(def.name),
    properties: def.properties.map((p) => ({ ...p, label: t(p.label), ...(p.description === undefined ? {} : { description: t(p.description) }) })),
    docs: { ...def.docs, description: t(def.docs.description) },
  };
}

function localizedCatalog(): ComponentRegistry {
  const base = createCatalog();
  if (lang === 'es') return base;
  const registry = new ComponentRegistry();
  registry.registerAll(base.list().map(translateDefinition));
  return registry;
}

/** Catálogo de componentes de la aplicación (único). */
export const catalog = localizedCatalog();

export const resolveType = (typeId: string) => catalog.get(typeId);

export const resolvePins = (typeId: string): readonly string[] | undefined => catalog.get(typeId)?.pins.map((p) => p.id);

export const editContext: EditContext = {
  resolve: resolveType,
  newId: () => globalThis.crypto.randomUUID(),
};
