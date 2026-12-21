import {
  PRACTICE_DOMAIN_LABELS,
  PRACTICE_LEVELS,
  PRACTICE_LEVEL_LABELS,
  PRACTICE_LEVEL_TEXT,
  PRACTICE_PROJECTS,
  practiceDomain,
  practiceNumber,
  type PracticeDomain,
  type PracticeProject,
} from '@elab/content/practice';
import { Wrench } from 'lucide-react';
import { useState } from 'react';
import { practiceHref } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { t } from '../../app/i18n';

const DOMAINS = Object.keys(PRACTICE_DOMAIN_LABELS) as PracticeDomain[];

const DOMAIN_STYLE: Readonly<Record<PracticeDomain, string>> = {
  analog: 'bg-blue-50 text-blue-800',
  arduino: 'bg-emerald-50 text-emerald-800',
  digital: 'bg-amber-50 text-amber-800',
  plc: 'bg-red-50 text-red-800',
};

/** Índice de los proyectos de práctica, por nivel, con filtro por tipo de simulación. */
export function PracticePage() {
  const [domain, setDomain] = useState<PracticeDomain | null>(null);
  const visible = (p: PracticeProject) => domain === null || practiceDomain(p) === domain;

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <header className="card animate-slide-up flex items-start gap-4 bg-gradient-to-br from-amber-50 to-transparent p-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white">
            <Wrench size={26} />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Proyectos de práctica')}</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              {PRACTICE_PROJECTS.length} {t('proyectos de novato a experto, cada uno con su circuito o programa listo para abrir en el simulador y la explicación de cómo funciona. El resultado de todos se comprueba con los motores de simulación.')}
            </p>
          </div>
        </header>

        <div role="group" aria-label={t('Filtrar por tipo')} className="flex flex-wrap items-center gap-2">
          <FilterChip active={domain === null} onClick={() => setDomain(null)}>
            {t('Todos')}
          </FilterChip>
          {DOMAINS.map((d) => (
            <FilterChip key={d} active={domain === d} onClick={() => setDomain(d)}>
              {PRACTICE_DOMAIN_LABELS[d]}
            </FilterChip>
          ))}
        </div>

        {PRACTICE_LEVELS.map((level) => {
          const list = PRACTICE_PROJECTS.filter((p) => p.level === level && visible(p));
          if (list.length === 0) return null;
          return (
            <section key={level} aria-labelledby={`practica-${level}`} className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-x-3">
                <h2 id={`practica-${level}`} className="text-lg font-semibold text-slate-800">
                  {PRACTICE_LEVEL_LABELS[level]}
                </h2>
                <p className="text-sm text-slate-500">{PRACTICE_LEVEL_TEXT[level]}</p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((p) => (
                  <PracticeCard key={p.id} practice={p} />
                ))}
              </ul>
            </section>
          );
        })}
      </main>
    </div>
  );
}

function FilterChip({ active, onClick, children }: { readonly active: boolean; readonly onClick: () => void; readonly children: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm ${active ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-100'}`}
    >
      {children}
    </button>
  );
}

export function DomainBadge({ practice }: { readonly practice: PracticeProject }) {
  const d = practiceDomain(practice);
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${DOMAIN_STYLE[d]}`}>{PRACTICE_DOMAIN_LABELS[d]}</span>;
}

function PracticeCard({ practice }: { readonly practice: PracticeProject }) {
  const n = practiceNumber(practice);
  return (
    <li>
      <a href={practiceHref(practice.id)} className="card group flex h-full flex-col p-4 hover:border-blue-400 hover:shadow-pop" data-practice={practice.id}>
        <span className="flex items-start gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600" aria-hidden="true">
            {n}
          </span>
          <span className="block font-medium text-slate-900 group-hover:text-blue-800">
            <span className="sr-only">{n}. </span>
            {practice.title}
          </span>
        </span>
        <span className="mt-2 block text-sm text-slate-600">{practice.summary}</span>
        <span className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-xs text-slate-500">
          <DomainBadge practice={practice} />
          {practice.concepts.slice(0, 3).map((c) => (
            <span key={c} className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
              {c}
            </span>
          ))}
        </span>
      </a>
    </li>
  );
}
