import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { dismissUpdate, updateApp, usePwaState } from './pwa';
import { t } from './i18n';

/**
 * Aviso de versión nueva. Se muestra en todas las páginas; actualizar recarga la página
 * (los proyectos están en IndexedDB y no se pierden, pero una simulación en marcha sí se
 * detiene), por eso no se hace sin preguntar.
 */
export function UpdateBanner() {
  const { needRefresh } = usePwaState();
  const [busy, setBusy] = useState(false);
  if (!needRefresh) return null;
  return (
    <output aria-label={t('Actualización disponible')} className="fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded border border-blue-300 bg-surface p-3 text-sm shadow-lg">
      <RefreshCw size={18} className="mt-0.5 shrink-0 text-blue-800" />
      <div className="space-y-2">
        <p className="text-slate-800">{t('Hay una versión nueva de Electronics Lab. Al actualizar se recarga la página; tus proyectos siguen guardados.')}</p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void updateApp().finally(() => setBusy(false));
            }}
            className="rounded bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {t('Actualizar ahora')}
          </button>
          <button type="button" onClick={dismissUpdate} className="rounded px-3 py-1 text-slate-600 hover:bg-slate-100">
            {t('Más tarde')}
          </button>
        </div>
      </div>
    </output>
  );
}
