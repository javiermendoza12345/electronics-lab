import { ALL_COMPONENTS } from '@elab/catalog';
import type { EngineId } from '../core/engine';

/** Tipos del catálogo con elemento analógico para el motor indicado. */
export function analogTypeIds(engine: EngineId): ReadonlySet<string> {
  return new Set(ALL_COMPONENTS.filter((d) => d.models[engine]?.kind === 'analog').map((d) => d.typeId));
}
