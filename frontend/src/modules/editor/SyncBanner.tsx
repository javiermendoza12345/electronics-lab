import { TriangleAlert } from 'lucide-react';
import type { SaveStatus } from './useAutosave';
import { t } from '../../app/i18n';

export interface SyncActions {
  /** Descarta lo de esta pestaña y vuelve a leer el proyecto guardado. */
  readonly reload: () => void;
  /** Cierra la pestaña del proyecto. */
  readonly close: () => void;
}

/**
 * Aviso cuando el mismo proyecto se cambió o eliminó en otra pestaña o ventana del
 * navegador. El guardado automático queda en pausa hasta que se elige una versión.
 */
export function SyncBanner({ status, onKeepMine, reload, close }: { readonly status: SaveStatus; readonly onKeepMine: () => void } & SyncActions) {
  if (status.state !== 'conflict') return null;
  const removed = status.reason === 'removed';
  let text: string;
  if (removed) text = t('Este proyecto se eliminó en otra pestaña o ventana del navegador.');
  else if (status.unsaved) text = t('Este proyecto se cambió en otra pestaña o ventana del navegador, y aquí tienes cambios sin guardar.');
  else text = t('Este proyecto se cambió en otra pestaña o ventana del navegador.');
  return (
    <div role="alert" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
      <TriangleAlert size={16} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {text} {t('El guardado automático está en pausa para que una versión no borre la otra.')}
      </span>
      <button type="button" onClick={onKeepMine} className="btn-primary px-2.5 py-1 text-xs">
        {removed ? t('Guardar de nuevo') : t('Conservar esta versión')}
      </button>
      <button type="button" onClick={removed ? close : reload} className="btn-secondary px-2.5 py-1 text-xs">
        {removed ? t('Cerrar pestaña') : t('Usar la otra versión')}
      </button>
    </div>
  );
}
