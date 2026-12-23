import type { Circuit } from '@elab/schema';
import { CircuitLayers } from '../../components/CircuitLayers';
import { resolveType } from '../../app/catalog';
import { circuitBounds } from '../../stores/circuit/geometry';

/** Esquema de solo lectura del tutorial, dibujado con los mismos símbolos que el editor. */
export function CircuitDiagram({ circuit, title }: { readonly circuit: Circuit; readonly title: string }) {
  const bounds = circuitBounds(circuit, resolveType);
  if (!bounds) return null;
  const pad = 3;
  const viewBox = `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + 2 * pad} ${bounds.height + 2 * pad}`;
  return (
    <svg
      viewBox={viewBox}
      role="img"
      aria-label={title}
      className="h-auto max-h-96 w-full rounded border border-slate-200 bg-surface text-slate-800"
      fill="none"
      stroke="currentColor"
      strokeWidth={0.15}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <CircuitLayers circuit={circuit} nets />
    </svg>
  );
}
