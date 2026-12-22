import { DatabaseBackup } from 'lucide-react';
import { autoBackup, useBackup } from '../../app/backup';
import { lang, t } from '../../app/i18n';

export const dateText = (iso: string): string => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

/** Abre las copias de seguridad y dice de cuándo es la última. */
export function BackupButton({ projects, onOpen }: { readonly projects: number; readonly onOpen: () => void }) {
  const { loaded, last, error } = useBackup();
  const missing = projects > 0 && last === null;
  let status = '';
  if (error) status = t('La copia automática falló');
  else if (last) status = t('Última copia: {0}', { 0: dateText(last) });
  else if (missing) status = t('Aún no tienes ninguna copia');
  return (
    <span className="ml-auto flex flex-wrap items-center gap-2">
      {loaded ? <span className={`text-xs ${error || missing ? 'text-amber-800' : 'text-slate-500'}`}>{status}</span> : null}
      <button type="button" onClick={onOpen} className="btn-secondary px-2.5 py-1.5">
        <DatabaseBackup size={16} /> {t('Copia de seguridad')}
      </button>
    </span>
  );
}

/** El navegador ha retirado el permiso de la carpeta (suele pasar al reabrirlo). */
export function BackupPaused() {
  const { paused, folder } = useBackup();
  if (!paused) return null;
  return (
    <p className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <span className="min-w-0 flex-1">{t('La copia automática está en pausa: el navegador necesita tu permiso para volver a usar la carpeta «{0}».', { 0: folder ?? '' })}</span>
      <button type="button" onClick={() => void autoBackup.resume()} className="btn-secondary px-2.5 py-1">
        {t('Reanudar')}
      </button>
    </p>
  );
}
