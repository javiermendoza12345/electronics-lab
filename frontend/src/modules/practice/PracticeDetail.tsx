import type { CheckResult } from '@elab/academy';
import type { PracticeProject } from '@elab/content/practice';
import { ArrowLeft, ArrowRight, CheckCircle2, ExternalLink, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { editorHref, navigate, practiceHref, practicesHref } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { academy } from '../../storage';
import { CircuitDiagram } from '../academy/CircuitDiagram';
import { Rich } from '../academy/Rich';
import { practiceKey } from './achievements';
import { DomainBadge } from './PracticePage';
import { PRACTICE_LEVEL_LABELS, PRACTICE_PROJECTS, practiceById, practiceNumber } from '../../app/content';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const practiceVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

/** La copia de trabajo de cada práctica se guarda con el progreso de la Academia, con su propia clave. */
const progressKey = practiceKey;

const LANGUAGE_NAMES = { st: t('Texto Estructurado'), ld: 'Ladder', fbd: 'FBD' } as const;

type Correction = { readonly state: 'idle' } | { readonly state: 'running' } | { readonly state: 'error'; readonly message: string } | { readonly state: 'done'; readonly results: readonly CheckResult[] };

/** Ficha de un proyecto de práctica: explicación, esquema, código y apertura en el simulador. */
export function PracticeDetail({ practiceId }: { readonly practiceId: string }) {
  const practice = practiceById(practiceId);
  const [hasCopy, setHasCopy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    academy()
      .get(progressKey(practiceId))
      .then((p) => {
        if (cancelled) return;
        setHasCopy(p.projectId !== undefined);
        setCompleted(p.completedAt !== undefined);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [practiceId]);

  if (!practice) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-6">
        <p className="text-slate-700">{t('No existe ese proyecto de práctica.')}</p>
        <a href={practicesHref} className="text-sm text-blue-800 underline">
          {t('Volver a las prácticas')}
        </a>
      </div>
    );
  }

  const open = async (fresh: boolean) => {
    try {
      const project = await academy().workingProject(progressKey(practice.id), practice.project, fresh);
      navigate(editorHref(project.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const markDone = async () => {
    try {
      await academy().markCompleted(progressKey(practice.id));
      setCompleted(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const autoChecked = practice.engine !== 'ngspice' && practice.checks.length > 0;

  const index = PRACTICE_PROJECTS.indexOf(practice);
  const prev = PRACTICE_PROJECTS[index - 1];
  const next = PRACTICE_PROJECTS[index + 1];

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="practice-title">
        <a href={practicesHref} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft size={14} /> {t('Prácticas')}
        </a>
        <header className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-xs font-medium tracking-wide text-blue-800 uppercase">
            {t('Nivel')} {PRACTICE_LEVEL_LABELS[practice.level].toLowerCase()} {t('· proyecto')} {practiceNumber(practice)} {t('de')} {PRACTICE_PROJECTS.length}
            <DomainBadge practice={practice} />
          </p>
          <h1 id="practice-title" className="text-2xl font-bold text-slate-900">
            {practice.title}
          </h1>
          <p className="text-slate-600">{practice.summary}</p>
          {completed ? (
            <p className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-sm font-medium text-emerald-800" data-testid="practice-completed">
              <CheckCircle2 size={14} /> {t('Práctica completada')}
            </p>
          ) : null}
          <ul className="flex flex-wrap gap-1.5 pt-1" aria-label={t('Conceptos')}>
            {practice.concepts.map((c) => (
              <li key={c} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                {c}
              </li>
            ))}
          </ul>
        </header>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void open(false)} className="btn-primary">
            <ExternalLink size={15} /> {t('Abrir en el simulador')}
          </button>
          {hasCopy ? (
            <button type="button" onClick={() => void open(true)} title={t('Crea otra copia del proyecto; la anterior sigue en Mis proyectos')} className="btn-secondary">
              <RotateCcw size={15} /> {t('Empezar de nuevo')}
            </button>
          ) : null}
          {error ? <span className="text-sm text-red-800">{error}</span> : null}
        </div>

        <Section title={t('Cómo funciona')}>
          {practice.explanation.map((p) => (
            <p key={p}>
              <Rich text={p} />
            </p>
          ))}
        </Section>
        <Diagram practice={practice} />
        <Section title={t('En el simulador')}>
          <ol className="list-decimal space-y-1 pl-5">
            {practice.steps.map((s) => (
              <li key={s}>
                <Rich text={s} />
              </li>
            ))}
          </ol>
        </Section>
        {practice.code ? (
          <Section title={t('Código fuente')}>
            <pre className="max-h-[32rem] overflow-auto rounded bg-console p-3 text-xs leading-relaxed text-console-fg" aria-label={t('Código fuente del proyecto')}>
              <code>{practice.code.text}</code>
            </pre>
          </Section>
        ) : null}
        <Section title={t('Resultado esperado')}>
          <p>
            <Rich text={practice.expected} />
          </p>
          {practice.checks.length > 0 ? (
            <>
              <p className="mt-2 text-sm text-slate-500">{t('Comprobado con los motores de simulación')}{practice.engine === 'ngspice' ? t(' (ngspice)') : ''}:</p>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                {practice.checks.map((c) => (
                  <li key={c.label} className="flex items-center gap-1">
                    <CheckCircle2 size={13} className="shrink-0 text-emerald-800" /> {c.label}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {autoChecked ? (
            <CheckCopy practice={practice} onPassed={() => void markDone()} />
          ) : completed ? null : (
            <div className="mt-3 rounded border border-slate-200 bg-surface p-3">
              <p className="text-sm text-slate-600">{t('Esta práctica se comprueba mirando la simulación (ngspice). Cuando la hayas hecho y veas el resultado esperado, márcala.')}</p>
              <button type="button" onClick={() => void markDone()} className="btn-secondary mt-2">
                <CheckCircle2 size={15} /> {t('Marcar como hecha')}
              </button>
            </div>
          )}
        </Section>
        {practice.variations.length > 0 ? (
          <Section title={t('Prueba a cambiar')}>
            <ul className="list-disc space-y-1 pl-5">
              {practice.variations.map((v) => (
                <li key={v.text}>
                  <Rich text={v.text} />
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        <nav aria-label={t('Otros proyectos')} className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-4 text-sm">
          {prev ? (
            <a href={practiceHref(prev.id)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
              <ArrowLeft size={14} /> {prev.title}
            </a>
          ) : (
            <span />
          )}
          {next ? (
            <a href={practiceHref(next.id)} className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900">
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

function Diagram({ practice }: { readonly practice: PracticeProject }) {
  const { project } = practice;
  if (project.circuit.components.length > 0) {
    return (
      <Section title={t('Esquema')}>
        <CircuitDiagram circuit={project.circuit} title={t('Esquema del proyecto {0}', { 0: practice.title })} />
      </Section>
    );
  }
  if (!project.plc) return null;
  return (
    <Section title={t('Esquema')}>
      <p className="text-sm text-slate-600">
        {t('Programa de PLC en')} <strong>{LANGUAGE_NAMES[project.plc.language]}</strong> {t('con el proceso visual conectado a sus entradas y salidas. Ábrelo en el simulador para verlo y ejecutarlo.')}
      </p>
    </Section>
  );
}

/** Comprueba la copia del alumno con las mismas comprobaciones que el proyecto original. */
function CheckCopy({ practice, onPassed }: { readonly practice: PracticeProject; readonly onPassed: () => void }) {
  const [correction, setCorrection] = useState<Correction>({ state: 'idle' });

  const check = async () => {
    setCorrection({ state: 'running' });
    try {
      const project = await academy().savedProject(progressKey(practice.id));
      if (!project) {
        setCorrection({ state: 'error', message: t('Todavía no tienes una copia de este proyecto: pulsa «Abrir en el simulador», móntalo o modifícalo y vuelve.') });
        return;
      }
      const results = await practiceVerifier().verify(project, practice.checks);
      setCorrection({ state: 'done', results });
      if (results.every((r) => r.ok)) onPassed();
    } catch (e) {
      setCorrection({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="mt-3 rounded border border-slate-200 bg-surface p-3">
      <p className="text-sm text-slate-600">{t('¿Has cambiado tu copia o la has montado tú? Compruébala con los mismos criterios.')}</p>
      <button type="button" onClick={() => void check()} disabled={correction.state === 'running'} className="btn-secondary mt-2">
        {correction.state === 'running' ? t('Comprobando…') : t('Comprobar mi copia')}
      </button>
      {correction.state === 'error' ? <p className="mt-2 text-sm text-red-800">{correction.message}</p> : null}
      {correction.state === 'done' ? (
        <ul className="mt-2 space-y-1 text-sm" aria-label={t('Resultado de la comprobación')}>
          {correction.results.map((r) => (
            <li key={r.label} className={`flex items-start gap-1 ${r.ok ? 'text-emerald-800' : 'text-red-800'}`}>
              {r.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" /> : <XCircle size={14} className="mt-0.5 shrink-0" />}
              <span>
                {r.label}: {r.detail}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
