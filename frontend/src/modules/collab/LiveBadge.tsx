import { Users, X } from 'lucide-react';
import { useState } from 'react';
import { peerLabel, useCollabStatus, type CollabStatus, type LiveSession } from '../../collab/registry';
import { t } from '../../app/i18n';
import { endedText } from './texts';

/** Estado de la sesión, siempre a la vista: con quién se edita o por qué terminó. */
export function LiveBadge({ session, onOpen, className }: { readonly session: LiveSession | null; readonly onOpen: () => void; readonly className: string }) {
  const status = useCollabStatus(session);
  const [dismissed, setDismissed] = useState<CollabStatus | null>(null);
  if (!status || status === dismissed || status.state === 'invited') return null;
  if (status.state === 'ended') {
    if (status.reason === 'stopped') return null;
    return (
      <output className={`${className} flex max-w-sm animate-fade-in items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow-pop`}>
        {endedText(status)}
        <button type="button" aria-label={t('Cerrar aviso')} onClick={() => setDismissed(status)} className="rounded p-0.5 hover:bg-amber-100">
          <X size={13} />
        </button>
      </output>
    );
  }
  return (
    <button type="button" onClick={onOpen} className={`${className} flex animate-fade-in items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-900 shadow-pop`}>
      <Users size={13} /> {status.state === 'connected' ? t('En vivo con {0}', { 0: peerLabel(status.peer) }) : t('Conectando…')}
    </button>
  );
}
