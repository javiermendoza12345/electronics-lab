import {
  PRACTICE_LEVELS,
  badges,
  levelProgress,
  practiceDomain,
  projectDomain,
  type Achievements,
  type Badge,
  type BadgeIcon,
  type Challenge,
  type PracticeDomain,
  type PracticeProject,
} from '@elab/content/practice';
import type { Project } from '@elab/schema';
import { Award, CheckCircle2, Crown, Flame, GraduationCap, Layers, Sparkles, Target, Trophy, Wrench, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { challengeHref, practiceHref, teacherHref } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { CHALLENGES, PRACTICE_DOMAIN_LABELS, PRACTICE_LEVEL_LABELS, PRACTICE_LEVEL_TEXT, PRACTICE_PROJECTS, practiceNumber } from '../../app/content';
import { t } from '../../app/i18n';
import { useAchievements } from './achievements';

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
  const { achievements } = useAchievements();
  const visible = (p: PracticeProject) => domain === null || practiceDomain(p) === domain;
  const visibleChallenges = CHALLENGES.filter((c) => domain === null || projectDomain(c.start) === domain);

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
            <p className="mt-3 flex flex-wrap gap-2 text-sm">
              <a
                href="#/practicas"
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById('retos')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="btn-secondary"
              >
                <Target size={15} /> {CHALLENGES.length} {t('retos con evaluación automática')}
              </a>
              <a href={teacherHref} className="btn-secondary">
                <GraduationCap size={15} /> {t('Modo profesor')}
              </a>
            </p>
          </div>
        </header>

        <ProgressPanel achievements={achievements} />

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
                  <PracticeCard key={p.id} practice={p} done={achievements.practices.has(p.id)} />
                ))}
              </ul>
            </section>
          );
        })}

        {visibleChallenges.length > 0 ? (
          <section aria-labelledby="retos" className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 id="retos" className="flex items-center gap-2 text-lg font-semibold text-slate-800">
                <Target size={18} className="text-amber-800" /> {t('Retos')}
              </h2>
              <p className="text-sm text-slate-500">{t('Un circuito o programa que no funciona como debe: arréglalo y la evaluación automática te dice si lo has conseguido.')}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visibleChallenges.map((c) => (
                <ChallengeCard key={c.id} challenge={c} done={achievements.challenges.has(c.id)} />
              ))}
            </ul>
          </section>
        ) : null}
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

export function DomainBadge({ practice, project }: { readonly practice?: PracticeProject; readonly project?: Project }) {
  const d = practice ? practiceDomain(practice) : project ? projectDomain(project) : 'analog';
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${DOMAIN_STYLE[d]}`}>{PRACTICE_DOMAIN_LABELS[d]}</span>;
}

function PracticeCard({ practice, done }: { readonly practice: PracticeProject; readonly done: boolean }) {
  const n = practiceNumber(practice);
  return (
    <li>
      <a href={practiceHref(practice.id)} className="card group flex h-full flex-col p-4 hover:border-blue-400 hover:shadow-pop" data-practice={practice.id}>
        <span className="flex items-start gap-3">
          <span
            className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}
            aria-hidden="true"
          >
            {done ? <CheckCircle2 size={15} /> : n}
          </span>
          <span className="block font-medium text-slate-900 group-hover:text-blue-800">
            <span className="sr-only">
              {n}. {done ? t('(completada) ') : ''}
            </span>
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

function ChallengeCard({ challenge, done }: { readonly challenge: Challenge; readonly done: boolean }) {
  return (
    <li>
      <a href={challengeHref(challenge.id)} className="card group flex h-full flex-col p-4 hover:border-amber-400 hover:shadow-pop" data-challenge={challenge.id}>
        <span className="flex items-start gap-3">
          <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${done ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'}`} aria-hidden="true">
            {done ? <CheckCircle2 size={15} /> : <Target size={15} />}
          </span>
          <span className="block font-medium text-slate-900 group-hover:text-blue-800">
            {done ? <span className="sr-only">{t('(superado)')} </span> : null}
            {challenge.title}
          </span>
        </span>
        <span className="mt-2 block text-sm text-slate-600">{challenge.goal.replace(/\*\*|`/g, '')}</span>
        <span className="mt-auto flex flex-wrap items-center gap-1.5 pt-3 text-xs text-slate-500">
          <DomainBadge project={challenge.start} />
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{PRACTICE_LEVEL_LABELS[challenge.level]}</span>
        </span>
      </a>
    </li>
  );
}

const BADGE_ICONS: Readonly<Record<BadgeIcon, LucideIcon>> = { spark: Sparkles, level: Layers, domain: Award, streak: Flame, trophy: Trophy, target: Target, crown: Crown };

const LEVEL_BAR: Readonly<Record<string, string>> = { novato: 'bg-emerald-500', basico: 'bg-blue-500', intermedio: 'bg-amber-500', avanzado: 'bg-red-500', experto: 'bg-violet-500' };

/** Progreso por nivel e insignias. Todo se guarda en este navegador, sin cuenta. */
function ProgressPanel({ achievements }: { readonly achievements: Achievements }) {
  const levels = levelProgress(achievements);
  const all = badges(achievements, t);
  const earned = all.filter((b) => b.earned).length;
  return (
    <section aria-labelledby="progreso" className="card grid gap-6 p-5 lg:grid-cols-[2fr_3fr]">
      <div className="space-y-3">
        <h2 id="progreso" className="text-lg font-semibold text-slate-900">
          {t('Tu progreso')}
        </h2>
        <ul className="space-y-2">
          {levels.map((l) => (
            <li key={l.level} className="text-sm">
              <div className="flex justify-between text-slate-700">
                <span>{PRACTICE_LEVEL_LABELS[l.level]}</span>
                <span className="text-slate-500">
                  {l.done}/{l.total} {t('prácticas')}{l.challengesTotal > 0 ? t(' · {0}/{1} retos', { 0: l.challengesDone, 1: l.challengesTotal }) : ''}
                </span>
              </div>
              <div
                className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-label={t('Progreso del nivel {0}', { 0: PRACTICE_LEVEL_LABELS[l.level].toLowerCase() })}
                aria-valuemin={0}
                aria-valuemax={l.total + l.challengesTotal}
                aria-valuenow={l.done + l.challengesDone}
              >
                <div className={`h-full rounded-full ${LEVEL_BAR[l.level] ?? 'bg-blue-500'}`} style={{ width: `${(100 * (l.done + l.challengesDone)) / Math.max(1, l.total + l.challengesTotal)}%` }} />
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">{t('Una práctica cuenta como hecha al pasar «Comprobar mi copia» (o al marcarla tú, si no tiene comprobación automática). Se guarda en este navegador.')}</p>
      </div>
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-800">
          {t('Insignias')} <span className="font-normal text-slate-500">({earned} {t('de')} {all.length})</span>
        </h3>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={t('Insignias')}>
          {all.map((b) => (
            <BadgeItem key={b.id} badge={b} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function BadgeItem({ badge }: { readonly badge: Badge }) {
  const Icon = BADGE_ICONS[badge.icon];
  return (
    <li
      className={`flex items-start gap-2 rounded-lg border p-2 ${badge.earned ? 'border-amber-300 bg-amber-50' : 'border-slate-200 opacity-70'}`}
      title={badge.description}
      data-badge={badge.id}
      data-earned={badge.earned}
    >
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${badge.earned ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-400'}`} aria-hidden="true">
        <Icon size={16} />
      </span>
      <span className="min-w-0 text-xs">
        <span className="block font-medium text-slate-800">
          {badge.title}
          <span className="sr-only">{badge.earned ? t(' (ganada)') : t(' (pendiente)')}</span>
        </span>
        <span className="block text-slate-500">{badge.earned ? badge.description : `${badge.done}/${badge.total}`}</span>
      </span>
    </li>
  );
}
