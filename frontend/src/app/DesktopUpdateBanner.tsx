import { Download } from 'lucide-react';
import { ReleaseNotes } from '../components/ReleaseNotes';
import { desktopUpdater, useDesktopUpdate } from './desktop-update';
import { t } from './i18n';

/** Aviso de versión nueva en la aplicación de escritorio, con sus novedades. */
export function DesktopUpdateBanner() {
  const { phase, version, releases, progress, error, dismissed } = useDesktopUpdate();
  const busy = phase === 'downloading' || phase === 'installing';
  if (version === null || dismissed || !(busy || phase === 'available')) return null;
  return (
    <section aria-label={t('Actualización disponible')} className="fixed bottom-4 right-4 z-50 flex w-96 max-w-[calc(100%-2rem)] items-start gap-3 rounded border border-blue-300 bg-surface p-3 text-sm shadow-lg">
      <Download size={18} className="mt-0.5 shrink-0 text-blue-800" />
      <div className="min-w-0 flex-1 space-y-2">
        <output className="block font-medium text-slate-900">{t('Electronics Lab {0} está disponible', { 0: version })}</output>
        {releases.length > 0 ? (
          <div className="max-h-48 overflow-y-auto">
            <ReleaseNotes releases={releases} />
          </div>
        ) : null}
        {busy ? (
          <>
            <p className="text-slate-600">{phase === 'installing' ? t('Instalando y reiniciando…') : t('Descargando…')}</p>
            <progress aria-label={t('Descarga de la actualización')} value={phase === 'installing' ? 1 : (progress ?? undefined)} max={1} className="h-2 w-full accent-blue-600" />
          </>
        ) : (
          <>
            <p className="text-slate-600">{t('Se guardan tus proyectos y la aplicación se reinicia.')}</p>
            {error ? (
              <p role="alert" className="break-words text-red-800">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button type="button" onClick={() => void desktopUpdater.install()} className="rounded bg-blue-600 px-3 py-1 font-medium text-white hover:bg-blue-700">
                {t('Actualizar y reiniciar')}
              </button>
              <button type="button" onClick={desktopUpdater.dismiss} className="rounded px-3 py-1 text-slate-600 hover:bg-slate-100">
                {t('Más tarde')}
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
