import type { CheckResult } from '@elab/academy';
import { CheckCircle2, XCircle } from 'lucide-react';
import { t } from '../../app/i18n';

/** Resultado de una corrección: resumen y una línea por comprobación. */
export function ResultList({ results }: { readonly results: readonly CheckResult[] }) {
  const ok = results.filter((r) => r.ok).length;
  return (
    <div className="space-y-1">
      <p className={`text-sm font-medium ${ok === results.length ? 'text-emerald-800' : 'text-red-800'}`}>
        {ok === results.length ? t('¡Conseguido! Cumple todas las comprobaciones.') : t('Cumple {0} de {1} comprobaciones.', { 0: ok, 1: results.length })}
      </p>
      <ul className="space-y-1 text-sm" aria-label={t('Resultado de la comprobación')}>
        {results.map((r) => (
          <li key={r.label} className={`flex items-start gap-1 ${r.ok ? 'text-emerald-800' : 'text-red-800'}`}>
            {r.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <XCircle size={14} className="mt-0.5 shrink-0" />}
            <span>
              {r.label}: {r.detail}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
