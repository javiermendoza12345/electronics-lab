import { Check, Copy, Images, Link2, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { LONG_LINK } from '../../app/share';
import { t } from '../../app/i18n';

type State = { readonly kind: 'closed' } | { readonly kind: 'busy' } | { readonly kind: 'ready'; readonly url: string; readonly copied: boolean } | { readonly kind: 'error'; readonly message: string };

/**
 * Botón «Compartir enlace»: genera la URL con el proyecto comprimido dentro, la copia al
 * portapapeles si el navegador lo permite y la muestra para copiarla a mano.
 */
export function ShareButton({ makeLink, onCollaborate, onPublish }: { readonly makeLink: () => Promise<string>; readonly onCollaborate: () => void; readonly onPublish: () => void }) {
  const [state, setState] = useState<State>({ kind: 'closed' });
  const box = useRef<HTMLDivElement>(null);
  const open = state.kind !== 'closed';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setState({ kind: 'closed' });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setState({ kind: 'closed' });
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const copy = async (url: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      return false;
    }
  };

  const start = async () => {
    if (open) {
      setState({ kind: 'closed' });
      return;
    }
    setState({ kind: 'busy' });
    try {
      const url = await makeLink();
      setState({ kind: 'ready', url, copied: await copy(url) });
    } catch (e) {
      setState({ kind: 'error', message: t('No se pudo crear el enlace: {0}', { 0: e instanceof Error ? e.message : String(e) }) });
    }
  };

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => void start()} aria-expanded={open} aria-label={t('Compartir enlace')} className="tool-btn" title={t('Compartir enlace: crea una URL que abre una copia de este circuito')}>
        <Link2 size={18} />
      </button>
      {open ? (
        <dialog open aria-label={t('Enlace para compartir')} className="card animate-pop-in absolute left-auto right-0 top-full z-30 mt-1 w-96 p-3 text-sm text-inherit shadow-lg">
          {state.kind === 'busy' ? <p className="text-slate-600">{t('Preparando el enlace…')}</p> : null}
          {state.kind === 'error' ? <p className="text-red-800">{state.message}</p> : null}
          {state.kind === 'ready' ? (
            <>
              <p className="mb-2 text-slate-700">
                {state.copied ? t('Enlace copiado al portapapeles.') : t('Copia este enlace.')} {t('Quien lo abra tendrá su propia copia del circuito; no se sube a ningún servidor.')}
              </p>
              <div className="flex gap-1">
                <input readOnly value={state.url} aria-label={t('Enlace del circuito')} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded border border-slate-300 bg-surface px-2 py-1 font-mono text-xs text-slate-800" />
                <button
                  type="button"
                  className="btn-secondary px-2 py-1"
                  title={t('Copiar')}
                  aria-label={t('Copiar enlace')}
                  onClick={() => void copy(state.url).then((copied) => setState({ ...state, copied }))}
                >
                  {state.copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {state.url.length.toLocaleString('es')} {t('caracteres.')}
                {state.url.length > LONG_LINK ? t(' Es un enlace largo: algunos programas de mensajería lo cortan; si falla, usa Exportar y envía el archivo.') : null}
              </p>
            </>
          ) : null}
          <div className="mt-3 flex flex-col gap-0.5 border-t border-slate-200 pt-2">
            <button
              type="button"
              onClick={() => {
                setState({ kind: 'closed' });
                onCollaborate();
              }}
              className="flex items-center gap-2 rounded px-2 py-1 text-left text-blue-800 hover:bg-slate-100"
            >
              <Users size={15} /> {t('Editar a la vez con otra persona…')}
            </button>
            <button
              type="button"
              onClick={() => {
                setState({ kind: 'closed' });
                onPublish();
              }}
              className="flex items-center gap-2 rounded px-2 py-1 text-left text-blue-800 hover:bg-slate-100"
            >
              <Images size={15} /> {t('Publicar en la galería…')}
            </button>
          </div>
        </dialog>
      ) : null}
    </div>
  );
}
