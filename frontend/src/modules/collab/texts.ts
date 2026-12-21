import { peerLabel, type CollabStatus } from '../../collab/registry';
import { t } from '../../app/i18n';

/** Por qué terminó una sesión, dicho a la persona. */
export function endedText(status: Extract<CollabStatus, { state: 'ended' }>): string {
  const kept = t('Tu copia del proyecto sigue aquí.');
  switch (status.reason) {
    case 'left':
      return `${t('{0} terminó la sesión.', { 0: peerLabel(status.peer) })} ${kept}`;
    case 'lost':
      return `${t('Se perdió la conexión con {0}.', { 0: peerLabel(status.peer) })} ${kept}`;
    case 'failed':
      return t('No se pudo conectar. Puede que una de las dos redes bloquee las conexiones directas: prueben en la misma red o con otra conexión, y crea una invitación nueva.');
    case 'stopped':
      return `${t('Terminaste la sesión.')} ${kept}`;
  }
}
