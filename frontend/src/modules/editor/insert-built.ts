import { resolveType } from '../../app/catalog';
import type { BuiltCircuit } from '../../assistant/build';
import { circuitBounds } from '../../stores/circuit/geometry';
import { fitViewport, type EditorStore } from '../../stores/editor-store';
import { GRID_PX } from './CircuitCanvas';

/** Añade al proyecto un circuito ya dibujado y encuadra el resultado. */
export function insertBuilt(store: EditorStore, built: BuiltCircuit): void {
  store.getState().assemble(built);
  const s = store.getState();
  s.setViewport(fitViewport(s.history.present, s.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
}
