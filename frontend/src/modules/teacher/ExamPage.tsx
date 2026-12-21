import type { CheckResult } from '@elab/academy';
import { CheckCircle2, ClipboardList, ExternalLink, Play, Send, Timer } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { finishExam, isRunning, startExam, useExams, useNow, type ExamRecord } from '../../app/exam';
import { t } from '../../app/i18n';
import { editorHref, navigate, submissionHref, taskHref } from '../../app/router';
import { appUrl } from '../../app/share';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { academy } from '../../storage';
import { CircuitDiagram } from '../academy/CircuitDiagram';
import { ResultList } from '../practice/ResultList';
import { ExamClock } from './ExamClock';
import { LinkBox } from './LinkBox';
import { encodeSubmission, type ExamRules, type Task } from './task';

let verifier: ExerciseVerifier | null = null;
const examVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

const STUDENT_KEY = 'elab.student';

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Página del alumno para un examen: instrucciones, trabajo contrarreloj y entrega única. */
export function ExamPage({ task, rules, taskId, payload }: { readonly task: Task; readonly rules: ExamRules; readonly taskId: string; readonly payload: string }) {
  const record = useExams().find((e) => e.key === taskId);
  const now = useNow(record !== undefined && !record.finished);
  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="task-title">
        <header className="space-y-1">
          <p className="flex items-center gap-2 text-xs font-medium tracking-wide text-blue-800 uppercase">
            <ClipboardList size={14} /> {t('Examen')}
            {task.author ? t(' de {0}', { 0: task.author }) : ''}
            <ExamClock bare />
          </p>
          <h1 id="task-title" className="text-2xl font-bold text-slate-900">
            {task.title}
          </h1>
        </header>
        {record === undefined ? <Intro task={task} rules={rules} onStart={() => startExam({ key: taskId, title: task.title, href: taskHref(payload), ...rules })} /> : null}
        {record && !record.finished ? isRunning(record, now) ? <Running task={task} rules={rules} taskId={taskId} /> : <p className="text-slate-700">{t('Se acabó el tiempo. Guardando tu trabajo…')}</p> : null}
        {record?.finished ? <Delivery task={task} record={record} finished={record.finished} /> : null}
      </article>
    </div>
  );
}

function Intro({ task, rules, onStart }: { readonly task: Task; readonly rules: ExamRules; readonly onStart: () => void }) {
  const [name, setName] = useState(() => localStorage.getItem(STUDENT_KEY) ?? '');
  const nameId = useId();
  const [error, setError] = useState<string | null>(null);
  const start = () => {
    if (!name.trim()) return setError(t('Escribe tu nombre para que tu profesor sepa de quién es la entrega.'));
    try {
      localStorage.setItem(STUDENT_KEY, name.trim());
      onStart();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <section className="card space-y-4 p-5">
      <h2 className="text-lg font-semibold text-slate-900">{t('Antes de empezar')}</h2>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
        <li>
          {t('Tienes {0} minutos desde que pulses el botón. El enunciado aparece entonces.', { 0: rules.minutes })}
        </li>
        <li>{t('El reloj no se para aunque recargues la página o la cierres.')}</li>
        <li>{t('Al acabar el tiempo se entrega lo que tengas guardado; también puedes entregar antes. Solo hay una entrega.')}</li>
        <li>{t('Puntos que se corrigen de forma automática: {0}.', { 0: task.checks.length })}</li>
        <li>{rules.help ? t('Puedes usar el tutor y comprobar tu trabajo durante el examen.') : t('El tutor, la comprobación automática y la edición con otra persona están desactivados hasta que entregues.')}</li>
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <div className="text-sm">
          <label htmlFor={nameId} className="text-slate-700">
            {t('Tu nombre')}
          </label>
          <input id={nameId} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className="mt-1 block w-64 rounded border border-slate-300 bg-surface px-2 py-1 text-slate-900" />
        </div>
        <button type="button" className="btn-primary" onClick={start}>
          <Play size={15} /> {t('Empezar el examen')}
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function Running({ task, rules, taskId }: { readonly task: Task; readonly rules: ExamRules; readonly taskId: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [results, setResults] = useState<readonly CheckResult[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const open = async () => {
    try {
      const project = await academy().workingProject(taskId, { ...task.project, name: t('Examen: {0}', { 0: task.title }) });
      navigate(editorHref(project.id));
    } catch (e) {
      setMessage(errorText(e));
    }
  };
  const check = async () => {
    setChecking(true);
    setMessage(null);
    try {
      const project = await academy().savedProject(taskId);
      if (project) setResults(await examVerifier().verify(project, task.checks));
      else setMessage(t('Todavía no has empezado: pulsa «Abrir en el simulador», haz la tarea y vuelve.'));
    } catch (e) {
      setMessage(errorText(e));
    } finally {
      setChecking(false);
    }
  };
  const submit = async () => {
    try {
      await academy().freeze(taskId);
      finishExam(taskId, 'submitted');
    } catch (e) {
      setMessage(errorText(e));
    }
  };

  return (
    <>
      {task.instructions.trim() ? <p className="whitespace-pre-line text-slate-700">{task.instructions}</p> : null}
      <button type="button" onClick={() => void open()} className="btn-primary">
        <ExternalLink size={15} /> {t('Abrir en el simulador')}
      </button>
      {task.project.circuit.components.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-slate-900">{t('Punto de partida')}</h2>
          <CircuitDiagram circuit={task.project.circuit} title={t('Esquema de partida de la tarea {0}', { 0: task.title })} />
        </section>
      ) : null}
      <section className="space-y-2 text-slate-700">
        <h2 className="text-lg font-semibold text-slate-900">{t('Qué se corrige')}</h2>
        <ul className="list-disc space-y-0.5 pl-5 text-sm">
          {task.checks.map((c, i) => (
            <li key={`${i}-${c.label}`}>{c.label}</li>
          ))}
        </ul>
        {rules.help ? (
          <button type="button" className="btn-secondary" disabled={checking} onClick={() => void check()}>
            {checking ? t('Comprobando…') : t('Comprobar mi copia')}
          </button>
        ) : null}
        {results ? <ResultList results={results} /> : null}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <Send size={18} /> {t('Entregar')}
        </h2>
        {confirming ? (
          <>
            <p className="text-sm text-slate-700">{t('¿Entregar ya? Después no podrás cambiar nada.')}</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary" onClick={() => void submit()}>
                {t('Sí, entregar')}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>
                {t('Seguir con el examen')}
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="btn-secondary" onClick={() => setConfirming(true)}>
            {t('Terminar y entregar')}
          </button>
        )}
      </section>
      {message ? (
        <p role="alert" className="text-sm text-red-800">
          {message}
        </p>
      ) : null}
    </>
  );
}

/** Tras el cierre: el enlace de entrega se rehace siempre a partir del proyecto congelado. */
function Delivery({ task, record, finished }: { readonly task: Task; readonly record: ExamRecord; readonly finished: NonNullable<ExamRecord['finished']> }) {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const project = (await academy().get(record.key)).frozen ?? task.project;
        const payload = await encodeSubmission({
          task,
          student: localStorage.getItem(STUDENT_KEY)?.trim() || t('Sin nombre'),
          project,
          submittedAt: new Date(finished.at).toISOString(),
          exam: { startedAt: new Date(record.startedAt).toISOString(), reason: finished.reason },
        });
        if (alive) setLink(appUrl(submissionHref(payload)));
      } catch (e) {
        if (alive) setError(errorText(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [task, record, finished]);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        {finished.reason === 'timeout' ? <Timer size={18} className="text-amber-800" /> : <CheckCircle2 size={18} className="text-emerald-800" />}
        {finished.reason === 'timeout' ? t('Se acabó el tiempo') : t('Examen terminado')}
      </h2>
      <p className="text-sm text-slate-700">{t('Tu trabajo ha quedado cerrado como estaba. Copia este enlace y envíaselo a tu profesor: al abrirlo verá tu nota. Si lo pierdes, vuelve a esta página.')}</p>
      {link ? <LinkBox url={link} label={t('Enlace de entrega')} /> : null}
      {error ? (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      ) : null}
    </section>
  );
}
