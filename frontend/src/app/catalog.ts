import { createCatalog } from '@elab/catalog';
import { ComponentRegistry, type ComponentDefinition } from '@elab/component-sdk';
import type { EditContext } from '../stores/circuit/operations';
import { lang, t } from './i18n';
import { userDefinition, userParts } from './user-parts';

// En inglés la pieza («resistor») y la magnitud («resistance») son palabras distintas.
const propertyLabel = (label: string): string => t(label === 'Resistencia' ? 'Resistencia (magnitud)' : label);

/**
 * Textos de una pieza en el idioma de la interfaz: nombre, propiedades y descripción. Los
 * identificadores y los valores (las opciones de una lista, por ejemplo) no cambian, así un
 * proyecto se abre igual en cualquier idioma.
 */
export function translateDefinition(def: ComponentDefinition): ComponentDefinition {
  return {
    ...def,
    name: t(def.name),
    properties: def.properties.map((p) => ({ ...p, label: propertyLabel(p.label), ...(p.description === undefined ? {} : { description: t(p.description) }) })),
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

/** Tipo de componente: del catálogo o una pieza propia registrada. */
export const resolveType = (typeId: string): ComponentDefinition | undefined => catalog.get(typeId) ?? userDefinition(typeId);

export const resolvePins = (typeId: string): readonly string[] | undefined => resolveType(typeId)?.pins.map((p) => p.id);

/** Catálogo y piezas propias, para buscar y colocar. */
export const allTypes = (): ComponentDefinition[] => [...catalog.list(), ...userParts().flatMap((p) => userDefinition(p.typeId) ?? [])];

export const editContext: EditContext = {
  resolve: resolveType,
  newId: () => globalThis.crypto.randomUUID(),
};
