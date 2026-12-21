import { Check, Copy, Users } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { peerLabel, savedName, saveName } from '../../collab/registry';
import { webRtcAvailable } from '../../collab/peer-link';
import { joinSession, type JoinHandle } from '../../collab/session';
import { decodeSignal, type Signal } from '../../collab/signal';
import { dashboardHref, editorHref, replaceRoute } from '../../app/router';
import { t } from '../../app/i18n';
import { AppHeader } from '../../components/AppHeader';
import { requestPersistentStorage } from '../../storage';
import { PeerFields } from './PeerFields';

/** Página de `#/colaborar/…`: aceptar la invitación y devolver el código de respuesta. */
export function JoinPage({ payload }: { readonly payload: string }) {
  const [invite, setInvite] = useState<Signal | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    decodeSignal(payload, 'invite')
      .then((s) => {
        if (!cancelled) setInvite(s);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);
  const problem = webRtcAvailable() ? error : t('Este navegador no admite conexiones directas (WebRTC), así que no puede editar a la vez con otra persona.');
  return (
    <div className="min-h-screen">
      <AppHeader section="projects" />
      <main className="mx-auto max-w-xl px-4 py-10">
        {problem ? (
          <div role="alert" className="card p-6 text-red-800">
            <p>{problem}</p>
            <a href={dashboardHref} className="btn-secondary mt-3 inline-flex px-3 py-1">
              {t('Ir a mis proyectos')}
            </a>
          </div>
        ) : null}
        {!problem && invite ? <Join invite={invite} /> : null}
      </main>
    </div>
  );
}

function Join({ invite }: { readonly invite: Signal }) {
  const [name, setName] = useState(savedName);
  const [stun, setStun] = useState(true);
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handle = useRef<JoinHandle | null>(null);
  // Salir de esta página antes de conectar cancela la espera; después, la sesión sigue en el editor.
  useEffect(
    () => () => {
      handle.current?.cancel();
    },
    [],
  );

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    saveName(name);
    void requestPersistentStorage();
    try {
      const h = await joinSession(invite, { name, stun });
      handle.current = h;
      setAnswer(h.answer);
      const id = await h.ready;
      handle.current = null;
      replaceRoute(editorHref(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setAnswer(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card animate-slide-up space-y-4 p-6">
      <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
        <Users size={22} className="text-blue-700" /> {t('Editar con otra persona')}
      </h1>
      <p className="text-slate-700">{t('{0} te invita a editar a la vez «{1}».', { 0: invite.from.trim() || t('Alguien'), 1: invite.project || t('Proyecto') })}</p>
      {answer === null ? (
        <form onSubmit={(e) => void join(e)} className="space-y-4">
          <PeerFields name={name} onName={setName} stun={stun} onStun={setStun} />
          <p className="text-xs text-slate-500">{t('Al unirte, los dos navegadores se conectan directamente, así que cada uno conoce la dirección de red del otro. Hazlo solo si conoces a quien te invita.')}</p>
          {error ? (
            <p role="alert" className="text-red-800">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? t('Preparando la respuesta…') : t('Unirme')}
          </button>
        </form>
      ) : (
        <Reply code={answer} to={peerLabel(invite.from)} />
      )}
    </div>
  );
}

function Reply({ code, to }: { readonly code: string; readonly to: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard
      .writeText(code)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  return (
    <div className="space-y-2">
      <p className="font-semibold text-slate-800">{t('Envía este código a {0} y deja esta página abierta', { 0: to })}</p>
      <textarea readOnly rows={5} value={code} aria-label={t('Código de respuesta')} onFocus={(e) => e.currentTarget.select()} className="w-full break-all rounded-md border border-slate-300 bg-surface px-2 py-1 font-mono text-xs" />
      <button type="button" onClick={() => void copy()} className="btn-primary">
        {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? t('Código copiado') : t('Copiar código')}
      </button>
      <output className="flex items-center gap-2 text-slate-600">
        <span className="size-2 animate-pulse rounded-full bg-blue-500" aria-hidden="true" /> {t('Esperando la conexión: el proyecto se abrirá solo.')}
      </output>
    </div>
  );
}
