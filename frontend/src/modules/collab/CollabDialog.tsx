import { Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { peerLabel, savedName, saveName, useCollabStatus, useSession, type CollabStatus, type LiveSession } from '../../collab/registry';
import { webRtcAvailable } from '../../collab/peer-link';
import { startSession } from '../../collab/session';
import { t } from '../../app/i18n';
import { Modal } from '../editor/parts/Modal';
import { LinkBox } from '../teacher/LinkBox';
import { endedText } from './texts';
import { PeerFields } from './PeerFields';

/** Ventana «Editar con otra persona»: invitar, conectar y terminar la sesión. */
export default function CollabDialog({ projectId, onClose }: { readonly projectId: string; readonly onClose: () => void }) {
  const session = useSession(projectId);
  const status = useCollabStatus(session);
  return (
    <Modal title={t('Editar con otra persona')} onClose={onClose}>
      {webRtcAvailable() ? <Content projectId={projectId} session={session} status={status} /> : <p className="text-red-800">{t('Este navegador no admite conexiones directas (WebRTC), así que no puede editar a la vez con otra persona.')}</p>}
    </Modal>
  );
}

function Content({ projectId, session, status }: { readonly projectId: string; readonly session: LiveSession | null; readonly status: CollabStatus | null }) {
  if (!session || !status || status.state === 'ended') return <Invite projectId={projectId} ended={status?.state === 'ended' ? status : null} />;
  if (status.state === 'invited') return <Answer session={session} link={status.link} />;
  if (status.state === 'connecting') return <p className="text-slate-600">{t('Conectando…')}</p>;
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 font-medium text-slate-800">
        <Users size={16} className="text-emerald-700" /> {t('Estás editando a la vez con {0}.', { 0: peerLabel(status.peer) })}
      </p>
      <p className="text-slate-600">{t('Los cambios se ven al momento en los dos lados y cada uno guarda su propia copia. Deshacer solo deshace lo tuyo.')}</p>
      <button type="button" onClick={() => session.stop()} className="btn-secondary">
        {t('Terminar sesión')}
      </button>
    </div>
  );
}

function Invite({ projectId, ended }: { readonly projectId: string; readonly ended: Extract<CollabStatus, { state: 'ended' }> | null }) {
  const [name, setName] = useState(savedName);
  const [stun, setStun] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    saveName(name);
    try {
      await startSession(projectId, { name, stun });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void invite(e)} className="space-y-3">
      {ended ? <output className="block rounded-md bg-amber-50 px-3 py-2 text-amber-900">{endedText(ended)}</output> : null}
      <p className="text-slate-600">{t('Dos personas pueden trabajar en el mismo circuito, cada una en su navegador. La conexión es directa y cifrada: no hay cuentas ni pasa por ningún servidor nuestro.')}</p>
      <PeerFields name={name} onName={setName} stun={stun} onStun={setStun} />
      {error ? (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={busy} className="btn-primary">
        {busy ? t('Preparando la invitación…') : t('Crear invitación')}
      </button>
    </form>
  );
}

function Answer({ session, link }: { readonly session: LiveSession; readonly link: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await session.accept(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <form onSubmit={(e) => void connect(e)} className="space-y-4">
      <section className="space-y-1.5">
        <h3 className="font-semibold text-slate-800">{t('1. Envía este enlace a la otra persona')}</h3>
        <LinkBox url={link} label={t('Enlace de invitación')} />
        <p className="text-xs text-slate-500">{t('Sirve para una sola persona y mientras tengas abierto este proyecto. Lleva tu dirección de red: envíalo solo a quien quieras invitar.')}</p>
      </section>
      <section className="space-y-1.5">
        <h3 className="font-semibold text-slate-800">{t('2. Pega el código de respuesta que te devuelva')}</h3>
        <textarea value={code} onChange={(e) => setCode(e.target.value)} rows={3} aria-label={t('Código de respuesta')} spellCheck={false} className="w-full rounded-md border border-slate-300 bg-surface px-2 py-1 font-mono text-xs" />
        {error ? (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <button type="submit" disabled={code.trim() === ''} className="btn-primary">
            {t('Conectar')}
          </button>
          <button type="button" onClick={() => session.stop()} className="btn-secondary">
            {t('Cancelar invitación')}
          </button>
        </div>
      </section>
    </form>
  );
}
