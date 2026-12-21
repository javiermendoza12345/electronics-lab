import type { CheckResult } from '@elab/academy';
import { AlertTriangle, ExternalLink, Inbox, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { resolvePins } from '../../app/catalog';
import { dashboardHref, editorHref, navigate } from '../../app/router';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { projects } from '../../storage';
import { ResultList } from '../practice/ResultList';
import { decodeSubmission, examTiming, type Submission } from './task';
import { formatCountdown } from '../../app/exam';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const reviewVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

type State =
  | { readonly state: 'loading' }
  | { readonly state: 'error'; readonly message: string }
  | { readonly state: 'ok'; readonly sub: Submission; readonly results: readonly CheckResult[] | null; readonly failure?: string };

/** Página del profesor (`#/entrega/…`): corrige de nuevo la entrega de un alumno. */
export function SubmissionPage({ payload }: { readonly payload: string }) {
  const [s, setS] = useState<State>({ state: 'loading' });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const r = await decodeSubmission(payload, { resolvePins });
      if (!alive) return;
      if (!r.ok) return setS({ state: 'error', message: r.message });
      setS({ state: 'ok', sub: r.value, results: null });
      try {
        const results = await reviewVerifier().verify(r.value.project, r.value.task.checks);
        if (alive) setS({ state: 'ok', sub: r.value, results });
      } catch (e) {
        if (alive) setS({ state: 'ok', sub: r.value, results: null, failure: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [payload]);

  if (s.state !== 'ok') {
    return (
      <div className="min-h-screen">
        <AppHeader section="practice" />
        <main className="mx-auto max-w-xl p-8">
          {s.state === 'error' ? (
            <div role="alert" className="card border-red-200 p-4 text-sm text-red-800">
              <p>{s.message}</p>
              <a href={dashboardHref} className="btn-secondary mt-3 inline-flex px-3 py-1">
                {t('Ir a mis proyectos')}
              </a>
            </div>
          ) : (
            <p className="text-slate-600">{t('Abriendo la entrega…')}</p>
          )}
        </main>
      </div>
    );
  }

  const { sub, results } = s;
  const passed = results?.filter((r) => r.ok).length ?? 0;
  const open = async () => {
    try {
      const copy = await projects().createFrom(sub.project, `${sub.student} · ${sub.task.title}`);
      navigate(editorHref(copy.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="submission-title">
        <header className="space-y-1">
          <p className="flex items-center gap-2 text-xs font-medium tracking-wide text-blue-800 uppercase">
            <Inbox size={14} /> {t('Entrega de')} {sub.student}
          </p>
          <h1 id="submission-title" className="text-2xl font-bold text-slate-900">
            {sub.task.title}
          </h1>
          <p className="text-sm text-slate-600">{t('Entregada el')} {new Date(sub.submittedAt).toLocaleString('es')}.</p>
        </header>

        <ExamSummary sub={sub} />

        <section className="card space-y-3 p-5" aria-label={t('Nota')}>
          {results ? (
            <>
              <p className="text-3xl font-bold text-slate-900" data-testid="submission-score">
                {passed} / {results.length}
                <span className="ml-2 text-base font-normal text-slate-600">{t('comprobaciones superadas (')}{Math.round((100 * passed) / Math.max(1, results.length))} %)</span>
              </p>
              <ResultList results={results} />
              <p className="text-xs text-slate-500">{t('La nota se calcula ahora, en tu navegador, simulando el proyecto que entregó el alumno: no depende de lo que diga el enlace.')}</p>
            </>
          ) : s.failure ? (
            <p className="text-sm text-red-800">{t('No se pudo corregir:')} {s.failure}</p>
          ) : (
            <p className="text-slate-600">{t('Corrigiendo el proyecto del alumno…')}</p>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={() => void open()}>
            <ExternalLink size={15} /> {t('Abrir el proyecto del alumno')}
          </button>
          {error ? <span className="text-sm text-red-800">{error}</span> : null}
        </div>
      </article>
    </div>
  );
}

/** Tiempo empleado en un examen y aviso si las horas no cuadran con el límite. */
function ExamSummary({ sub }: { readonly sub: Submission }) {
  const timing = examTiming(sub);
  if (!timing) return null;
  return (
    <section className="card space-y-2 p-5 text-sm text-slate-700" aria-label={t('Tiempo del examen')}>
      <p className="flex items-center gap-2 font-medium text-slate-900" data-testid="exam-time">
        <Timer size={16} />
        {sub.exam ? t('Empleó {0} de {1} minutos.', { 0: formatCountdown(timing.usedMs), 1: formatCountdown(timing.limitMs) }) : t('La entrega no dice cuándo empezó el examen.')}{' '}
        {sub.exam?.reason === 'timeout' ? t('Se cerró al acabarse el tiempo.') : ''}
      </p>
      {timing.suspicious ? (
        <p role="alert" className="flex items-start gap-2 text-red-800">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {t('Las horas no encajan con el límite: el proyecto se entregó o se modificó fuera de tiempo.')}
        </p>
      ) : null}
      <p className="text-xs text-slate-500">{t('Los tiempos salen del reloj del equipo del alumno. Sin servidor no se pueden garantizar: para un examen importante, vigila el aula.')}</p>
    </section>
  );
}
