import type { Project } from '@elab/schema';
import { Bookmark, History, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { resolveType } from '../../app/catalog';
import { lang, t } from '../../app/i18n';
import { registerParts } from '../../app/user-parts';
import { versions, type ProjectVersion } from '../../storage';
import { diffProjects } from '../../stores/diff/project-diff';
import { Modal } from '../editor/parts/Modal';
import { DiffView } from './DiffView';

const CURRENT = 'actual';

const when = (iso: string): string => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' });

function versionName(v: ProjectVersion): string {
  if (v.label) return v.label;
  return v.kind === 'restore' ? t('Antes de restaurar') : t('Guardado automático');
}

/** Tamaño del proyecto en una línea, para reconocer la versión de un vistazo. */
function summary(p: Project): string {
  if (p.kind === 'plc') return t('{0} escalones, {1} bloques', { 0: p.plc?.rungs.length ?? 0, 1: p.plc?.blocks.length ?? 0 });
  return t('{0} piezas, {1} cables', { 0: p.circuit.components.length, 1: p.circuit.wires.length });
}

/**
 * Versiones anteriores de un proyecto: compararlas con la actual (o entre sí), ponerles
 * nombre y volver a cualquiera de ellas.
 */
export function VersionsDialog({ getProject, onRestore, onClose }: { readonly getProject: () => Project; readonly onRestore: (version: Project) => void; readonly onClose: () => void }) {
  const [current, setCurrent] = useState(getProject);
  const [list, setList] = useState<readonly ProjectVersion[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [against, setAgainst] = useState(CURRENT);
  const [label, setLabel] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const rows = await versions().list(current.id);
    for (const v of rows) registerParts(v.project.library ?? []);
    setList(rows);
  }, [current.id]);
  useEffect(() => {
    // La lista se lee del navegador al abrir la ventana.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh().catch((e: unknown) => {
      setList([]);
      setMessage(e instanceof Error ? e.message : String(e));
    });
  }, [refresh]);

  const version = list?.find((v) => v.id === selected) ?? list?.[0];
  const other = list?.find((v) => v.id === against && v.id !== version?.id);
  // Siempre de la más antigua a la más reciente: «añadido» es lo que se añadió después.
  const pair = useMemo(() => {
    if (!version) return null;
    const a = { name: `${versionName(version)} · ${when(version.at)}`, at: version.at, project: version.project };
    if (!other) return [a, { name: t('Versión actual'), project: current }] as const;
    const b = { name: `${versionName(other)} · ${when(other.at)}`, at: other.at, project: other.project };
    return a.at <= b.at ? ([a, b] as const) : ([b, a] as const);
  }, [version, other, current]);
  const diff = useMemo(() => (pair ? diffProjects(pair[0].project, pair[1].project, resolveType) : null), [pair]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    await versions().capture(getProject(), 'named', label || t('Versión del {0}', { 0: when(new Date().toISOString()) }));
    setLabel('');
    setMessage(t('Versión guardada.'));
    await refresh();
  };
  const restore = async (v: ProjectVersion) => {
    await versions().capture(getProject(), 'restore');
    onRestore(v.project);
    setCurrent(getProject());
    setAgainst(CURRENT);
    setSelected(v.id);
    setMessage(t('Proyecto restaurado. Lo que tenías antes quedó guardado en esta lista.'));
    await refresh();
  };
  const remove = async (v: ProjectVersion) => {
    await versions().remove(v.id);
    if (against === v.id) setAgainst(CURRENT);
    setSelected(null);
    await refresh();
  };

  return (
    <Modal title={t('Versiones del proyecto')} onClose={onClose} wide>
      <form onSubmit={(e) => void save(e)} className="mb-3 flex flex-wrap items-center gap-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={100} aria-label={t('Nombre de la versión')} placeholder={t('Nombre, por ejemplo «Funciona con 5 V»')} className="min-w-48 flex-1 rounded-md border border-slate-300 bg-surface px-2 py-1" />
        <button type="submit" className="btn-primary py-1">
          <Bookmark size={15} /> {t('Guardar versión')}
        </button>
      </form>
      {message ? <output className="mb-3 block rounded-md bg-blue-50 px-3 py-1.5 text-blue-900">{message}</output> : null}
      {list?.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-slate-600">
          <History size={24} className="mx-auto mb-2 text-slate-400" />
          <p>{t('Todavía no hay versiones anteriores. Se guardan solas mientras trabajas, y puedes guardar una con nombre cuando quieras.')}</p>
        </div>
      ) : null}
      {list && version && pair && diff ? (
        <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
          <ul aria-label={t('Versiones guardadas')} className="max-h-[60vh] space-y-1 overflow-y-auto">
            {list.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  aria-pressed={v.id === version.id}
                  onClick={() => setSelected(v.id)}
                  className={`w-full rounded-md border px-2.5 py-1.5 text-left ${v.id === version.id ? 'border-blue-300 bg-blue-50' : 'border-transparent hover:bg-slate-100'}`}
                >
                  <span className="flex items-center gap-1 font-medium text-slate-800">
                    {v.kind === 'named' ? <Bookmark size={12} className="shrink-0 text-blue-700" /> : null}
                    <span className="truncate">{versionName(v)}</span>
                  </span>
                  <span className="block text-xs text-slate-500">{when(v.at)}</span>
                  <span className="block text-xs text-slate-500">{summary(v.project)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-slate-600">
                <span className="shrink-0">{t('Comparar con')}</span>
                <select value={other ? against : CURRENT} onChange={(e) => setAgainst(e.target.value)} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-surface px-1 py-1">
                  <option value={CURRENT}>{t('Versión actual')}</option>
                  {list
                    .filter((v) => v.id !== version.id)
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {versionName(v)} · {when(v.at)}
                      </option>
                    ))}
                </select>
              </label>
              <button type="button" onClick={() => void restore(version)} className="btn-secondary py-1">
                <RotateCcw size={14} /> {t('Restaurar esta versión')}
              </button>
              <button type="button" onClick={() => void remove(version)} aria-label={t('Borrar esta versión')} title={t('Borrar esta versión')} className="tool-btn">
                <Trash2 size={15} />
              </button>
            </div>
            <DiffView before={pair[0].project} after={pair[1].project} diff={diff} beforeName={pair[0].name} afterName={pair[1].name} />
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
