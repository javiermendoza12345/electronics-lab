/**
 * Guardado de todos los editores abiertos antes de cerrar la aplicación para actualizarla.
 * Cada editor registra su función, que devuelve true si todo quedó en el almacenamiento.
 */
type SaveNow = () => Promise<boolean>;

const editors = new Set<SaveNow>();

export function registerEditor(save: SaveNow): () => void {
  editors.add(save);
  return () => editors.delete(save);
}

/** false si algún proyecto no se pudo guardar (error o conflicto con otra ventana). */
export async function saveAllEditors(): Promise<boolean> {
  return (await Promise.all([...editors].map((save) => save()))).every(Boolean);
}
