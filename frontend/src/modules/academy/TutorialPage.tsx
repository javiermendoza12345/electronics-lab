import { PASS_SCORE, gradeQuiz, type CheckResult, type Exercise, type QuizGrade, type Tutorial } from '@elab/academy';
import { ArrowLeft, CheckCircle2, ExternalLink, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { academyHref, editorHref, navigate } from '../../app/router';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { academy, type TutorialProgress } from '../../storage';
import { AppHeader } from '../../components/AppHeader';
import { CircuitDiagram } from './CircuitDiagram';
import { Rich } from './Rich';
import { LEVEL_LABELS, tutorialById } from '../../app/content';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const exerciseVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

const LANGUAGE_NAMES = { st: t('Texto Estructurado'), ld: 'Ladder', fbd: 'FBD' } as const;

/** Lección completa de un tutorial: teoría, circuito, ejercicios corregidos y evaluación. */
export function TutorialPage({ tutorialId }: { readonly tutorialId: string }) {
  const tutorial = tutorialById(tutorialId);
  const [progress, setProgress] = useState<TutorialProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    academy()
      .get(tutorialId)
      .then((p) => {
        if (!cancelled) setProgress(p);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tutorialId]);

  if (!tutorial) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-6">
        <p className="text-slate-700">{t('No existe ese tutorial.')}</p>
        <a href={academyHref} className="text-sm text-blue-800 underline">
          {t('Volver a la Academia')}
        </a>
      </div>
    );
  }

  const open = async (fresh: boolean) => {
    try {
      const project = await academy().workingProject(tutorial.id, tutorial.project, fresh);
      navigate(editorHref(project.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-screen">
    <AppHeader section="academy" />
    <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="tutorial-title">
      <a href={academyHref} className="inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft size={14} /> {t('Academia')}
      </a>
      <header className="space-y-1">
        <p className="text-xs font-medium tracking-wide text-blue-800 uppercase">
          {t('Nivel')} {LEVEL_LABELS[tutorial.level].toLowerCase()} {t('· tutorial')} {tutorial.order}
        </p>
        <h1 id="tutorial-title" className="text-2xl font-bold text-slate-900">
          {tutorial.title}
        </h1>
        <p className="text-slate-600">{tutorial.summary}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void open(false)} className="btn-primary">
          <ExternalLink size={15} /> {t('Abrir en el simulador')}
        </button>
        {progress?.projectId ? (
          <button
            type="button"
            onClick={() => void open(true)}
            title={t('Crea otra copia del proyecto del tutorial; la anterior sigue en Mis proyectos')}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw size={15} /> {t('Empezar de nuevo')}
          </button>
        ) : null}
        {error ? <span className="text-sm text-red-800">{error}</span> : null}
      </div>

      <Section title={t('Objetivo')}>
        <p>
          <Rich text={tutorial.objective} />
        </p>
      </Section>
      <Section title={t('Materiales')}>
        <ul className="list-disc space-y-0.5 pl-5">
          {tutorial.materials.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </Section>
      <Diagram tutorial={tutorial} />
      <Section title={t('Componentes')}>
        <dl className="space-y-2">
          {tutorial.components.map((c) => (
            <div key={c.name}>
              <dt className="font-medium text-slate-800">{c.name}</dt>
              <dd className="text-slate-600">
                <Rich text={c.description} />
              </dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section title={t('Paso a paso')}>
        <ol className="list-decimal space-y-1 pl-5">
          {tutorial.steps.map((s) => (
            <li key={s}>
              <Rich text={s} />
            </li>
          ))}
        </ol>
      </Section>
      {tutorial.code ? (
        <Section title={t('Código fuente')}>
          <pre className="overflow-x-auto rounded bg-console p-3 text-xs leading-relaxed text-console-fg" aria-label={t('Código fuente del tutorial')}>
            <code>{tutorial.code.text}</code>
          </pre>
        </Section>
      ) : null}
      <Section title={t('Resultado esperado')}>
        <p>
          <Rich text={tutorial.expected} />
        </p>
        <p className="mt-2 text-sm text-slate-500">{t('Se comprueba automáticamente con los motores de simulación:')}</p>
        <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
          {tutorial.checks.map((c) => (
            <li key={c.label} className="flex items-center gap-1">
              <CheckCircle2 size={13} className="text-emerald-800" /> {c.label}
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('Errores frecuentes')}>
        <ul className="space-y-2">
          {tutorial.commonErrors.map((e) => (
            <li key={e.error}>
              <span className="font-medium text-slate-800">{e.error}</span>{' '}
              <span className="text-slate-600">
                <Rich text={e.fix} />
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t('Ejercicios')}>
        <p className="mb-3 text-sm text-slate-500">{t('Haz los cambios en tu copia del proyecto (botón «Abrir en el simulador») y vuelve aquí para corregirlos.')}</p>
        <ol className="space-y-3">
          {tutorial.exercises.map((e, i) => (
            <ExerciseCard key={e.id} tutorial={tutorial} exercise={e} index={i + 1} done={progress?.exercises.includes(e.id) ?? false} onProgress={setProgress} />
          ))}
        </ol>
      </Section>
      <Quiz tutorial={tutorial} best={progress?.quiz} onProgress={setProgress} />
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

function Diagram({ tutorial }: { readonly tutorial: Tutorial }) {
  const { project } = tutorial;
  if (project.circuit.components.length > 0) {
    return (
      <Section title={t('Diagrama')}>
        <CircuitDiagram circuit={project.circuit} title={t('Esquema del tutorial {0}', { 0: tutorial.title })} />
      </Section>
    );
  }
  if (!project.plc) return null;
  return (
    <Section title={t('Diagrama')}>
      <p className="text-sm text-slate-600">
        {t('Programa de PLC en')} <strong>{LANGUAGE_NAMES[project.plc.language]}</strong> {t('con el proceso visual conectado a sus entradas y salidas. Ábrelo en el simulador para verlo y ejecutarlo.')}
      </p>
    </Section>
  );
}

type Correction = { readonly state: 'idle' } | { readonly state: 'running' } | { readonly state: 'error'; readonly message: string } | { readonly state: 'done'; readonly results: readonly CheckResult[] };

function ExerciseCard({
  tutorial,
  exercise,
  index,
  done,
  onProgress,
}: {
  readonly tutorial: Tutorial;
  readonly exercise: Exercise;
  readonly index: number;
  readonly done: boolean;
  readonly onProgress: (p: TutorialProgress) => void;
}) {
  const [correction, setCorrection] = useState<Correction>({ state: 'idle' });

  const check = async () => {
    setCorrection({ state: 'running' });
    try {
      const project = await academy().savedProject(tutorial.id);
      if (!project) {
        setCorrection({ state: 'error', message: t('Todavía no tienes una copia de este tutorial: pulsa «Abrir en el simulador», haz el cambio y vuelve.') });
        return;
      }
      const results = await exerciseVerifier().verify(project, exercise.checks);
      setCorrection({ state: 'done', results });
      if (results.every((r) => r.ok)) onProgress(await academy().markExercise(tutorial.id, exercise.id));
    } catch (e) {
      setCorrection({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <li className="rounded border border-slate-200 bg-surface p-3" data-exercise={exercise.id}>
      <p className="font-medium text-slate-800">
        {t('Ejercicio')} {index}. <Rich text={exercise.prompt} />
      </p>
      <details className="mt-1 text-sm text-slate-600">
        <summary className="cursor-pointer">{t('Pista')}</summary>
        <p className="mt-1">
          <Rich text={exercise.hint} />
        </p>
      </details>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void check()}
          disabled={correction.state === 'running'}
          className="rounded border border-blue-600 px-2.5 py-1 text-sm text-blue-800 hover:bg-blue-50 disabled:opacity-50"
        >
          {correction.state === 'running' ? t('Corrigiendo…') : t('Comprobar mi proyecto')}
        </button>
        {done ? (
          <span className="inline-flex items-center gap-1 text-sm text-emerald-800" data-testid="exercise-done">
            <CheckCircle2 size={14} /> {t('Superado')}
          </span>
        ) : null}
      </div>
      {correction.state === 'error' ? <p className="mt-2 text-sm text-red-800">{correction.message}</p> : null}
      {correction.state === 'done' ? (
        <ul className="mt-2 space-y-1 text-sm" aria-label={t('Resultado de la corrección')}>
          {correction.results.map((r) => (
            <li key={r.label} className={r.ok ? 'text-emerald-800' : 'text-red-800'} data-ok={String(r.ok)}>
              <span className="inline-flex items-center gap-1 font-medium">
                {r.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />} {r.label}
              </span>
              <span className="block pl-5 text-slate-600">{r.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Quiz({ tutorial, best, onProgress }: { readonly tutorial: Tutorial; readonly best: TutorialProgress['quiz']; readonly onProgress: (p: TutorialProgress) => void }) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => tutorial.quiz.map(() => null));
  const [grade, setGrade] = useState<QuizGrade | null>(null);

  const submit = async () => {
    const g = gradeQuiz(tutorial.quiz, answers);
    setGrade(g);
    onProgress(await academy().saveQuiz(tutorial.id, g));
  };

  return (
    <section className="space-y-3 text-slate-700" aria-labelledby="evaluacion">
      <h2 id="evaluacion" className="text-lg font-semibold text-slate-900">
        {t('Evaluación')}
      </h2>
      <p className="text-sm text-slate-500">
        {t('Se aprueba con un')} {Math.round(PASS_SCORE * 100)} {t('% de aciertos.')}
        {best ? t(' Tu mejor resultado: {0} de {1}.', { 0: best.correct, 1: best.total }) : ''}
      </p>
      {tutorial.quiz.map((q, i) => (
        <fieldset key={q.question} className="rounded border border-slate-200 bg-surface p-3">
          <legend className="px-1 font-medium text-slate-800">
            {i + 1}. {q.question}
          </legend>
          <div className="space-y-1">
            {q.options.map((o, j) => (
              <label key={o} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`pregunta-${i}`}
                  checked={answers[i] === j}
                  onChange={() => {
                    setAnswers((a) => a.map((v, k) => (k === i ? j : v)));
                    setGrade(null);
                  }}
                />
                <span>{o}</span>
              </label>
            ))}
          </div>
          {grade ? (
            <p className={`mt-2 text-sm ${answers[i] === q.answer ? 'text-emerald-800' : 'text-red-800'}`}>
              {answers[i] === q.answer ? t('Correcto. ') : t('Incorrecto: la respuesta es «{0}». ', { 0: q.options[q.answer] ?? '' })}
              {q.explanation}
            </p>
          ) : null}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void submit()} className="btn-primary">
          {t('Corregir evaluación')}
        </button>
        {grade ? (
          <output className={`text-sm font-medium ${grade.passed ? 'text-emerald-800' : 'text-red-800'}`} data-testid="quiz-grade">
            {grade.correct} {t('de')} {grade.total} {t('correctas:')} {grade.passed ? t('aprobada') : t('no aprobada')}
          </output>
        ) : null}
      </div>
    </section>
  );
}
