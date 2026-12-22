import { useState } from 'react';
import { desktopUpdater, useDesktopUpdate } from '../../app/desktop-update';
import { t } from '../../app/i18n';
import { APP_VERSION, markNewsSeen, RELEASES, useHasNews } from '../../app/releases';
import { ReleaseNotes } from '../../components/ReleaseNotes';
import { Modal } from '../editor/parts/Modal';

/** Número de versión; al pulsarlo se abren las novedades. Un punto avisa tras actualizar. */
export function VersionButton() {
  const [open, setOpen] = useState(false);
  const news = useHasNews();
  return (
    <>
      <button
        type="button"
        title={t('Ver las novedades')}
        onClick={() => {
          markNewsSeen();
          setOpen(true);
        }}
        className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-surface px-2.5 py-0.5 text-xs text-slate-600 hover:border-blue-400 hover:text-slate-900"
      >
        {t('Versión {0}', { 0: APP_VERSION })}
        {news ? <span className="rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white">{t('Novedades')}</span> : null}
      </button>
      {open ? (
        <Modal title={t('Novedades')} onClose={() => setOpen(false)}>
          <UpdateCheck />
          <ReleaseNotes releases={RELEASES} />
        </Modal>
      ) : null}
    </>
  );
}

/** Solo en el escritorio: buscar una versión nueva sin esperar a la búsqueda periódica. */
function UpdateCheck() {
  const { supported, phase, version, error } = useDesktopUpdate();
  if (!supported) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-slate-200 pb-4">
      <button type="button" disabled={phase !== 'idle' && phase !== 'current' && phase !== 'available'} onClick={() => void desktopUpdater.check(true)} className="btn-primary py-1.5">
        {t('Buscar actualizaciones')}
      </button>
      <output className="text-slate-600">
        {phase === 'checking' ? t('Buscando…') : null}
        {phase === 'current' ? t('Tienes la última versión.') : null}
        {version ? t('Electronics Lab {0} está disponible', { 0: version }) : null}
      </output>
      {error ? (
        <p role="alert" className="w-full break-words text-red-800">
          {error}
        </p>
      ) : null}
    </div>
  );
}
