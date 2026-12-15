import { createCatalog } from '@elab/catalog';
import type { EditContext } from '../stores/circuit/operations';

/** Catálogo de componentes de la aplicación (único). */
export const catalog = createCatalog();

export const resolveType = (typeId: string) => catalog.get(typeId);

export const resolvePins = (typeId: string): readonly string[] | undefined => catalog.get(typeId)?.pins.map((p) => p.id);

export const editContext: EditContext = {
  resolve: resolveType,
  newId: () => globalThis.crypto.randomUUID(),
};
