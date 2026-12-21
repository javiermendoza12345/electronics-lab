import { MAX_NAME } from '../../collab/registry';
import { t } from '../../app/i18n';

/** Nombre y alcance de la conexión: lo piden igual quien invita y quien se une. */
export function PeerFields({ name, onName, stun, onStun }: { readonly name: string; readonly onName: (v: string) => void; readonly stun: boolean; readonly onStun: (v: boolean) => void }) {
  return (
    <div className="space-y-2">
      <div>
        <label htmlFor="collab-name" className="mb-1 block text-xs font-medium text-slate-600">
          {t('Tu nombre')}
        </label>
        <input id="collab-name" value={name} onChange={(e) => onName(e.target.value)} maxLength={MAX_NAME} placeholder={t('Para que la otra persona sepa quién eres')} className="w-full rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm" />
      </div>
      <label className="flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" checked={stun} onChange={(e) => onStun(e.target.checked)} className="mt-0.5" />
        <span>{t('Permitir conexiones fuera de mi red. Para ello el navegador pregunta su dirección pública a un servidor STUN de Google o Cloudflare, que no ve el proyecto. Desmárcalo si están en la misma red.')}</span>
      </label>
    </div>
  );
}
