import { BOARDS, type BoardSpec } from '@elab/arduino';
import { resolveType } from '../app/catalog';
import type { EditorState } from './editor-store';

/** Placa con microcontrolador que representa un tipo de componente, si lo es. */
export function boardSpec(typeId: string): BoardSpec | null {
  const mcu = resolveType(typeId)?.models.avr;
  return mcu?.kind === 'mcu' ? (BOARDS[String(mcu['board'])] ?? null) : null;
}

/** Placa de un componente del circuito que se está editando. */
export function boardOf(state: Pick<EditorState, 'history'>, componentId: string): BoardSpec | null {
  const inst = state.history.present.components.find((c) => c.id === componentId);
  return inst ? boardSpec(inst.typeId) : null;
}
