import { createCatalog } from '@elab/catalog';
import type { ComponentDefinition } from '@elab/component-sdk';
import type { EditContext } from '../stores/circuit/operations';
import { userDefinition, userParts } from './user-parts';

/** Catálogo de componentes de la aplicación (único). */
export const catalog = createCatalog();

/** Tipo de componente: del catálogo o una pieza propia registrada. */
export const resolveType = (typeId: string): ComponentDefinition | undefined => catalog.get(typeId) ?? userDefinition(typeId);

export const resolvePins = (typeId: string): readonly string[] | undefined => resolveType(typeId)?.pins.map((p) => p.id);

/** Catálogo y piezas propias, para buscar y colocar. */
export const allTypes = (): ComponentDefinition[] => [...catalog.list(), ...userParts().flatMap((p) => userDefinition(p.typeId) ?? [])];

export const editContext: EditContext = {
  resolve: resolveType,
  newId: () => globalThis.crypto.randomUUID(),
};
