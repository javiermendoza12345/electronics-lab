import type { Circuit } from '@elab/schema';
import { resolveType } from '../app/catalog';
import { t } from '../app/i18n';
import { circuitBounds } from '../stores/circuit/geometry';
import { CircuitLayers } from './CircuitLayers';

const PAD = 3;

/** Dibujo de un circuito que todavía no está en el lienzo, encajado en el hueco. */
export function CircuitPreview({ circuit }: { readonly circuit: Circuit }) {
  const bounds = circuitBounds(circuit, resolveType);
  if (!bounds) return null;
  return (
    <svg
      viewBox={`${bounds.x - PAD} ${bounds.y - PAD} ${bounds.width + 2 * PAD} ${bounds.height + 2 * PAD}`}
      role="img"
      aria-label={t('Vista previa del circuito')}
      className="paper h-auto max-h-96 w-full rounded border border-slate-200 bg-surface text-slate-800"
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
