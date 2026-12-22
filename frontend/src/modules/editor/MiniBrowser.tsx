import type { WebResponse } from '@elab/arduino';
import { ArrowLeft, RotateCw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../app/i18n';
import { goBack, navigate, networkStore, resolveUrl, typedUrl, useNetwork, type Page } from '../../stores/network';
import { isHtml, renderPage, type PageInfo } from './web-page';

const ICON_BUTTON = 'rounded border border-slate-300 bg-surface p-1 hover:bg-slate-50 disabled:opacity-40';

const ERRORS: Readonly<Record<NonNullable<WebResponse['error']>, string>> = {
  'bad-url': t('Esa dirección no vale. Solo se pueden abrir páginas http:// de la red simulada.'),
  'unknown-host': t('Esa dirección no está en la red simulada, que no tiene salida a Internet.'),
  refused: t('La placa rechazó la conexión: no tiene un servidor escuchando en ese puerto.'),
  timeout: t('La placa no respondió en 10 segundos.'),
  reset: t('La conexión se cortó.'),
  empty: t('La placa cerró la conexión sin responder nada.'),
};

/** Navegador que visita las páginas de la red simulada. */
export function MiniBrowser() {
  const running = useNetwork((s) => s.session !== null);
  const address = useNetwork((s) => s.address);
  const loading = useNetwork((s) => s.loading !== null);
  const page = useNetwork((s) => s.page);
  const canGoBack = useNetwork((s) => s.back.length > 0);
  // La dirección de la primera placa que tenga una, para no tener que copiarla.
  const suggested = useNetwork((s) => s.status?.boards.map((b) => b.station?.ip ?? b.accessPoint?.ip).find((ip) => ip)) ?? '';
  const [draft, setDraft] = useState<string | null>(null);
  const typed = draft ?? (address || suggested);

  return (
    <section aria-label={t('Navegador')} className="flex min-h-0 min-w-0 flex-1 flex-col gap-1">
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim() === '') return;
          setDraft(null);
          navigate(typedUrl(typed));
        }}
      >
        <button type="button" onClick={goBack} disabled={!running || !canGoBack} className={ICON_BUTTON} aria-label={t('Página anterior')} title={t('Página anterior')}>
          <ArrowLeft size={12} />
        </button>
        <button type="button" onClick={() => page && navigate(page.url, { keepHistory: true })} disabled={!running || !page} className={ICON_BUTTON} aria-label={t('Recargar')} title={t('Recargar')}>
          <RotateCw size={12} className={loading ? 'animate-spin' : undefined} />
        </button>
        <input
          value={typed}
          onChange={(e) => setDraft(e.target.value)}
          aria-label={t('Dirección')}
          placeholder={running ? 'http://192.168.1.50/' : t('Pulsa Ejecutar para abrir páginas')}
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 font-mono"
        />
        <button type="submit" disabled={!running} className="rounded-md border border-slate-300 bg-surface px-2 py-1 hover:bg-slate-50 disabled:opacity-50">
          {t('Abrir')}
        </button>
      </form>
      {page ? <PageView page={page} running={running} /> : <p className="p-2 text-slate-500">{t('Escribe la dirección de tu placa, por ejemplo 192.168.1.50, y pulsa Abrir. En http://api.lab hay datos de prueba.')}</p>}
    </section>
  );
}

function PageView({ page, running }: { readonly page: Page; readonly running: boolean }) {
  const { url, response } = page;
  if (response.error) {
    return (
      <p role="alert" className="rounded border border-amber-300 bg-amber-50 p-2 text-amber-900">
        {ERRORS[response.error]}
      </p>
    );
  }
  return (
    <>
      <p className="font-mono text-[11px] text-slate-500" data-testid="web-status">
        {response.status} · {response.type} · {Math.round(response.ms)} ms
      </p>
      {isHtml(response.type, response.body) ? <HtmlView key={response.id} url={url} html={response.body} running={running} /> : <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all rounded border border-slate-200 p-2 font-mono">{response.body}</pre>}
    </>
  );
}

function HtmlView({ url, html, running }: { readonly url: string; readonly html: string; readonly running: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<PageInfo | null>(null);

  useLayoutEffect(() => {
    if (!host.current) return;
    const root = host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    setInfo(renderPage(root, html, ({ url: to, ...rest }) => navigate(resolveUrl(to, url), rest)));
  }, [html, url]);

  const refresh = info?.refresh;
  useEffect(() => {
    if (!refresh || !running) return;
    const timer = setTimeout(
      () => {
        if (networkStore.getState().loading === null) navigate(resolveUrl(refresh.url, url), { keepHistory: true });
      },
      Math.max(0.5, refresh.seconds) * 1000,
    );
    return () => clearTimeout(timer);
  }, [refresh, running, url]);

  return (
    <>
      {info?.scripts ? <p className="text-amber-800">{t('La página trae JavaScript, que aquí no se ejecuta. Los enlaces, los formularios y la recarga automática sí funcionan.')}</p> : null}
      {/* contain encierra la página: ni sus estilos ni un position: fixed salen de este recuadro. */}
      <div className="min-h-0 flex-1 overflow-auto rounded border border-slate-300 bg-white contain-strict">
        <div ref={host} data-testid="web-page" title={info?.title || undefined} />
      </div>
    </>
  );
}
