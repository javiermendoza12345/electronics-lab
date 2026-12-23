import type { Project } from '@elab/schema';
import { ExternalLink, Link2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { collectionHref } from '../../app/router';
import { appUrl, encodeShare, shareUrl, withoutBoard } from '../../app/share';
import { t } from '../../app/i18n';
import { AppHeader } from '../../components/AppHeader';
import { savedName, saveName } from '../../collab/registry';
import { downloadText, exportFileName, projects, type ProjectSummary } from '../../storage';
import { LinkBox } from '../teacher/LinkBox';
import { encodeCollection, LIMITS, MAX_ITEMS, proposalUrl } from './collection';

async function load(ids: readonly string[]): Promise<Project[]> {
  const out: Project[] = [];
  for (const id of ids) {
    const r = await projects().load(id);
    if (!r.ok) throw new Error(r.message);
    out.push(r.project);
  }
  return out;
}

const FIELD = 'w-full rounded-md border border-slate-300 bg-surface px-2 py-1.5 text-sm';

/** Compartir circuitos propios: en un enlace, o proponer uno para la galería de la comunidad. */
export function SharePage({ projectId }: { readonly projectId: string | null }) {
  const [list, setList] = useState<readonly ProjectSummary[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(projectId ? [projectId] : []));
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState(savedName);
  const [description, setDescription] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    projects()
      .list()
      .then((rows) => {
        if (cancelled) return;
        setList(rows);
        const first = rows.find((p) => p.id === projectId);
        if (first) setTitle((now) => now || first.name);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const ids = (list ?? []).filter((p) => chosen.has(p.id)).map((p) => p.id);
  // Un enlace ya creado deja de corresponder a lo elegido en cuanto se cambia algo.
  const touch = () => {
    setLink(null);
    setNote(null);
    setError(null);
  };
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
    touch();
  };
  const run = async (action: () => Promise<void>) => {
    touch();
    saveName(author);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const createLink = () =>
    run(async () => {
      setLink(appUrl(collectionHref(await encodeCollection({ title: title || t('Mis circuitos'), author, description, projects: await load(ids) }))));
    });
  const propose = () =>
    run(async () => {
      const [project] = await load(ids);
      if (!project) return;
      const file = await projects().exportText(withoutBoard(project));
      const proposal = proposalUrl({ title: title.trim() || project.name, author: author.trim(), description: description.trim() }, shareUrl(await encodeShare(file)));
      if (proposal.attach) {
        downloadText(exportFileName(project.name), file);
        setNote(t('El circuito es grande para ir en la propuesta: se ha descargado su archivo .elab.json. Arrástralo al texto de la incidencia antes de enviarla.'));
      }
      window.open(proposal.url, '_blank', 'noopener');
    });

  return (
    <div className="min-h-screen">
      <AppHeader section="gallery" />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Compartir mis circuitos')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('Elige uno o varios proyectos. Con el enlace, quien lo abra ve la colección y puede guardar una copia de cada circuito.')}</p>
        </header>
        <fieldset className="card p-4">
          <legend className="sr-only">{t('Proyectos que se comparten')}</legend>
          {list?.length === 0 ? <p className="text-sm text-slate-600">{t('Todavía no tienes proyectos en este navegador.')}</p> : null}
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {list?.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-slate-100">
                  <input type="checkbox" checked={chosen.has(p.id)} disabled={!chosen.has(p.id) && ids.length >= MAX_ITEMS} onChange={() => toggle(p.id)} />
                  <span className="min-w-0 truncate text-slate-800">{p.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="card space-y-3 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="gallery-title" className="mb-1 block text-xs font-medium text-slate-600">
                {t('Título')}
              </label>
              <input id="gallery-title" value={title} maxLength={LIMITS.title} onChange={(e) => {
                setTitle(e.target.value);
                touch();
              }} className={FIELD} />
            </div>
            <div>
              <label htmlFor="gallery-author" className="mb-1 block text-xs font-medium text-slate-600">
                {t('Autor (opcional)')}
              </label>
              <input id="gallery-author" value={author} maxLength={40} onChange={(e) => {
                setAuthor(e.target.value);
                touch();
              }} className={FIELD} />
            </div>
          </div>
          <div>
            <label htmlFor="gallery-description" className="mb-1 block text-xs font-medium text-slate-600">
              {t('Descripción')}
            </label>
            <textarea id="gallery-description" value={description} rows={3} maxLength={LIMITS.description} onChange={(e) => {
                setDescription(e.target.value);
                touch();
              }} className={FIELD} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={ids.length === 0} onClick={() => void createLink()} className="btn-primary">
              <Link2 size={15} /> {t('Crear enlace de la colección')}
            </button>
            <button type="button" disabled={ids.length !== 1} onClick={() => void propose()} className="btn-secondary">
              <ExternalLink size={15} /> {t('Proponer para la galería')}
            </button>
          </div>
          <p className="text-xs text-slate-500">{t('Proponer (un circuito cada vez) abre GitHub con el texto ya escrito; hace falta una cuenta de GitHub y la propuesta es pública. Nada se envía hasta que tú la publiques allí.')}</p>
          {link ? <LinkBox url={link} label={t('Enlace de la colección')} /> : null}
          {note ? <output className="block rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{note}</output> : null}
          {error ? (
            <p role="alert" className="text-sm text-red-800">
              {error}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}
