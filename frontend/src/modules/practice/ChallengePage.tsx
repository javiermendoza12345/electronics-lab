import type { CheckResult } from '@elab/academy';
import type { Challenge } from '@elab/content/practice';
import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, RotateCcw, Target } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { challengeHref, editorHref, navigate, practicesHref } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { academy } from '../../storage';
import { CircuitDiagram } from '../academy/CircuitDiagram';
import { Rich } from '../academy/Rich';
import { challengeKey } from './achievements';
import { ResultList } from './ResultList';
import { DomainBadge } from './PracticePage';
import { CHALLENGES, PRACTICE_LEVEL_LABELS, challengeById } from '../../app/content';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const challengeVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

type Correction = { readonly state: 'idle' } | { readonly state: 'running' } | { readonly state: 'error'; readonly message: string } | { readonly state: 'done'; readonly results: readonly CheckResult[] };

/** Ficha de un reto: objetivo, punto de partida, evaluación automática y solución. */
export function ChallengePage({ challengeId }: { readonly challengeId: string }) {
  const challenge = challengeById(challengeId);
  const [hasCopy, setHasCopy] = useState(false);
  const [completedAt, setCompletedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState<Correction>({ state: 'idle' });

  useEffect(() => {
    let cancelled = false;
    academy()
      .get(challengeKey(challengeId))
      .then((p) => {
        if (cancelled) return;
        setHasCopy(p.projectId !== undefined);
        setCompletedAt(p.completedAt ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [challengeId]);

  if (!challenge) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-6">
        <p className="text-slate-700">{t('No existe ese reto.')}</p>
        <a href={practicesHref} className="text-sm text-blue-800 underline">
          {t('Volver a las prácticas')}
        </a>
      </div>
    );
  }

  const open = async (fresh: boolean) => {
    try {
      const project = await academy().workingProject(challengeKey(challenge.id), challenge.start, fresh);
      navigate(editorHref(project.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const check = async () => {
    setCorrection({ state: 'running' });
    try {
      const project = await academy().savedProject(challengeKey(challenge.id));
      if (!project) {
        setCorrection({ state: 'error', message: t('Todavía no has empezado el reto: pulsa «Empezar el reto», haz los cambios en el simulador y vuelve.') });
        return;
      }
      const results = await challengeVerifier().verify(project, challenge.checks);
      setCorrection({ state: 'done', results });
      if (results.every((r) => r.ok)) setCompletedAt((await academy().markCompleted(challengeKey(challenge.id))).completedAt ?? null);
    } catch (e) {
      setCorrection({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const index = CHALLENGES.indexOf(challenge);
  const prev = CHALLENGES[index - 1];
  const next = CHALLENGES[index + 1];
  const passed = completedAt !== null;

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="challenge-title">
        <a href={`${practicesHref}`} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={14} /> {t('Prácticas y retos')}
        </a>
        <header className="space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-blue-800 uppercase">
            <Target size={14} /> {t('Reto')} {index + 1} {t('de')} {CHALLENGES.length} {t('· nivel')} {PRACTICE_LEVEL_LABELS[challenge.level].toLowerCase()}
            <DomainBadge project={challenge.start} />
          </p>
          <h1 id="challenge-title" className="text-2xl font-bold text-slate-900">
            {challenge.title}
          </h1>
          {passed ? (
            <p className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-sm font-medium text-emerald-800" data-testid="challenge-passed">
              <CheckCircle2 size={14} /> {t('Reto superado')}
            </p>
          ) : null}
        </header>

        <section className="card space-y-2 border-amber-300 bg-amber-50/40 p-4">
          <h2 className="text-sm font-semibold tracking-wide text-amber-800 uppercase">{t('Objetivo')}</h2>
          <p className="text-slate-800">
            <Rich text={challenge.goal} />
          </p>
          <p className="text-sm text-slate-600">
            <Rich text={challenge.rules} />
          </p>
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void open(false)} className="btn-primary">
            <ExternalLink size={15} /> {hasCopy ? t('Seguir con mi intento') : t('Empezar el reto')}
          </button>
          {hasCopy ? (
            <button type="button" onClick={() => void open(true)} title={t('Crea otra copia del punto de partida; la anterior sigue en Mis proyectos')} className="btn-secondary">
              <RotateCcw size={15} /> {t('Empezar de nuevo')}
            </button>
          ) : null}
          {error ? <span className="text-sm text-red-800">{error}</span> : null}
        </div>

        <StartDiagram challenge={challenge} />

        <Section title={t('Evaluación automática')}>
          <p className="text-sm text-slate-600">{t('Al comprobar, tu copia se simula con los mismos motores que el editor y se mide:')}</p>
          <ul className="space-y-0.5 text-sm text-slate-700">
            {challenge.checks.map((c) => (
              <li key={c.label} className="flex items-center gap-1">
                <Target size={13} className="shrink-0 text-amber-800" /> {c.label}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void check()} disabled={correction.state === 'running'} className="btn-secondary mt-1">
            {correction.state === 'running' ? t('Comprobando…') : t('Comprobar mi solución')}
          </button>
          {correction.state === 'error' ? <p className="text-sm text-red-800">{correction.message}</p> : null}
          {correction.state === 'done' ? <ResultList results={correction.results} /> : null}
        </Section>

        <details className="rounded border border-slate-200 bg-surface p-3 text-sm text-slate-700">
          <summary className="cursor-pointer font-medium">{t('Pista')}</summary>
          <p className="mt-2">
            <Rich text={challenge.hint} />
          </p>
        </details>
        <details open={passed} className="rounded border border-slate-200 bg-surface p-3 text-sm text-slate-700">
          <summary className="cursor-pointer font-medium">{passed ? t('Solución') : t('Me rindo: ver la solución')}</summary>
          <p className="mt-2">
            <Rich text={challenge.solution} />
          </p>
        </details>

        <nav aria-label={t('Otros retos')} className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-sm">
          {prev ? (
            <a href={challengeHref(prev.id)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
              <ArrowLeft size={14} /> {prev.title}
            </a>
          ) : (
            <span />
          )}
          {next ? (
            <a href={challengeHref(next.id)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
              {next.title} <ArrowRight size={14} />
            </a>
          ) : null}
        </nav>
      </article>
    </div>
  );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="space-y-2 text-slate-700">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function StartDiagram({ challenge }: { readonly challenge: Challenge }) {
  const { start } = challenge;
  if (start.circuit.components.length > 0) {
    return (
      <Section title={t('Punto de partida')}>
        <CircuitDiagram circuit={start.circuit} title={t('Esquema de partida del reto {0}', { 0: challenge.title })} />
      </Section>
    );
  }
  return (
    <Section title={t('Punto de partida')}>
      <p className="text-sm text-slate-600">{t('Programa de PLC con su proceso visual. Ábrelo en el simulador para verlo y cambiarlo.')}</p>
    </Section>
  );
}
