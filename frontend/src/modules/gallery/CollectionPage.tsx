import { useEffect, useState } from 'react';
import { resolvePins } from '../../app/catalog';
import { galleryHref } from '../../app/router';
import { registerParts } from '../../app/user-parts';
import { t } from '../../app/i18n';
import { AppHeader } from '../../components/AppHeader';
import { CircuitCard } from './CircuitCard';
import { decodeCollection, type DecodedCollection } from './collection';

/** Página de `#/galeria/ver/…`: la colección que alguien compartió por enlace. */
export function CollectionPage({ payload }: { readonly payload: string }) {
  const [result, setResult] = useState<DecodedCollection | null>(null);
  useEffect(() => {
    let cancelled = false;
    void decodeCollection(payload, { resolvePins }).then((r) => {
      if (cancelled) return;
      if (r.ok) registerParts(r.value.projects.flatMap((p) => p.library ?? []));
      setResult(r);
    });
    return () => {
      cancelled = true;
    };
  }, [payload]);
  return (
    <div className="min-h-screen">
      <AppHeader section="gallery" />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        {result === null ? <p className="text-slate-600">{t('Abriendo la colección…')}</p> : null}
        {result?.ok === false ? (
          <div role="alert" className="card mx-auto max-w-xl p-6 text-red-800">
            <p>{result.message}</p>
            <a href={galleryHref} className="btn-secondary mt-3 inline-flex px-3 py-1">
              {t('Ir a la galería')}
            </a>
          </div>
        ) : null}
        {result?.ok ? (
          <>
            <header>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t('Colección compartida')}</p>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">{result.value.title}</h1>
              {result.value.author ? <p className="text-sm text-slate-600">{t('Por {0}', { 0: result.value.author })}</p> : null}
              {result.value.description ? <p className="mt-2 max-w-2xl whitespace-pre-line text-sm text-slate-700">{result.value.description}</p> : null}
            </header>
            <ul aria-label={t('Circuitos de la colección')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {result.value.projects.map((p) => (
                <CircuitCard key={p.id} title={p.name} project={p} />
              ))}
            </ul>
          </>
        ) : null}
      </main>
    </div>
  );
}
