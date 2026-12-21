import { Images, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { galleryShareHref } from '../../app/router';
import { registerParts } from '../../app/user-parts';
import { t } from '../../app/i18n';
import { AppHeader } from '../../components/AppHeader';
import { CircuitCard } from './CircuitCard';
import { COMMUNITY, searchCircuits } from './community';

// Las piezas propias que traen los circuitos, para poder dibujarlos.
registerParts(COMMUNITY.flatMap((c) => c.project.library ?? []));
const TAGS = [...new Set(COMMUNITY.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b));

/** Galería de la comunidad: buscar circuitos y abrir una copia. */
export function GalleryPage() {
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const found = useMemo(() => searchCircuits(COMMUNITY, query, tag), [query, tag]);
  return (
    <div className="min-h-screen">
      <AppHeader section="gallery" />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Galería')}</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">{t('Circuitos compartidos por la comunidad. Abre una copia, cámbiala y comparte la tuya: con un enlace para quien quieras, o proponiéndola para esta página.')}</p>
          </div>
          <a href={galleryShareHref()} className="btn-primary">
            <Images size={16} /> {t('Compartir mis circuitos')}
          </a>
        </header>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-56 flex-1">
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('Buscar en la galería')} placeholder={t('Buscar por nombre, autor o tema')} className="w-full rounded-md border border-slate-300 bg-surface py-1.5 pl-8 pr-3 text-sm" />
          </label>
          {TAGS.map((x) => (
            <button key={x} type="button" aria-pressed={tag === x} onClick={() => setTag(tag === x ? null : x)} className={`rounded-full border px-3 py-1 text-xs ${tag === x ? 'border-blue-400 bg-blue-50 font-medium text-blue-900' : 'border-slate-300 text-slate-600 hover:bg-slate-100'}`}>
              {x}
            </button>
          ))}
        </div>
        {found.length === 0 ? <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600">{t('Ningún circuito coincide con la búsqueda.')}</p> : null}
        <ul aria-label={t('Circuitos de la galería')} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {found.map((c) => (
            <CircuitCard key={c.id} title={c.title} author={c.author} description={c.description} tags={c.tags} project={c.project} />
          ))}
        </ul>
      </main>
    </div>
  );
}
