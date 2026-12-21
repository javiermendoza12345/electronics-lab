import type { Project } from '@elab/schema';
import { Cpu, FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { editorHref, navigate } from '../../app/router';
import { t } from '../../app/i18n';
import { projects } from '../../storage';
import { CircuitDiagram } from '../academy/CircuitDiagram';

/** Un circuito de la galería: miniatura, datos y botón para abrir una copia propia. */
export function CircuitCard({ title, author = '', description = '', tags = [], project }: { readonly title: string; readonly author?: string; readonly description?: string; readonly tags?: readonly string[]; readonly project: Project }) {
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    try {
      const copy = await projects().createFrom(project, title);
      navigate(editorHref(copy.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <li className="card flex animate-fade-in flex-col gap-3 p-4">
      <div className="flex h-44 items-center justify-center overflow-hidden rounded bg-slate-50 [&>svg]:h-full">
        {project.kind === 'plc' ? <Cpu size={48} className="text-amber-700" aria-label={t('Programa de PLC')} /> : <CircuitDiagram circuit={project.circuit} title={t('Esquema de {0}', { 0: title })} />}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <h3 className="font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500">
          {author ? `${t('Por {0}', { 0: author })} · ` : ''}
          {project.kind === 'plc' ? t('Programa de PLC') : t('{0} piezas', { 0: project.circuit.components.length })}
        </p>
        {description ? <p className="text-sm text-slate-600">{description}</p> : null}
        {tags.length > 0 ? (
          <p className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <span key={tag} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                {tag}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-red-800">
          {error}
        </p>
      ) : null}
      <button type="button" onClick={() => void open()} className="btn-secondary self-start">
        <FolderOpen size={15} /> {t('Abrir una copia')}
      </button>
    </li>
  );
}
