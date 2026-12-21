import type { CheckResult } from '@elab/academy';
import { CheckCircle2, ClipboardList, ExternalLink, RotateCcw, Send } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { resolvePins } from '../../app/catalog';
import { dashboardHref, editorHref, navigate, submissionHref } from '../../app/router';
import { appUrl } from '../../app/share';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { academy } from '../../storage';
import { CircuitDiagram } from '../academy/CircuitDiagram';
import { ResultList } from '../practice/ResultList';
import { ExamPage } from './ExamPage';
import { LinkBox } from './LinkBox';
import { decodeTask, encodeSubmission, taskKey, type Task } from './task';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const taskVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

const STUDENT_KEY = 'elab.student';

type Loaded = { readonly state: 'loading' } | { readonly state: 'error'; readonly message: string } | { readonly state: 'ok'; readonly task: Task };

/** Página del alumno (`#/tarea/…`): enunciado, copia de trabajo, corrección y entrega. */
export function TaskPage({ payload }: { readonly payload: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [hasCopy, setHasCopy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<readonly CheckResult[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [student, setStudent] = useState(() => localStorage.getItem(STUDENT_KEY) ?? '');
  const [link, setLink] = useState<string | null>(null);
  const key = taskKey(payload);
  const nameId = useId();

  useEffect(() => {
    let alive = true;
    void decodeTask(payload, { resolvePins }).then((r) => {
      if (alive) setLoaded(r.ok ? { state: 'ok', task: r.value } : { state: 'error', message: r.message });
    });
    academy()
      .get(key)
      .then((p) => {
        if (!alive) return;
        setHasCopy(p.projectId !== undefined);
        setCompleted(p.completedAt !== undefined);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [payload, key]);

  if (loaded.state !== 'ok') {
    return (
      <div className="min-h-screen">
        <AppHeader section="practice" />
        <main className="mx-auto max-w-xl p-8">
          {loaded.state === 'error' ? (
            <div role="alert" className="card border-red-200 p-4 text-sm text-red-800">
              <p>{loaded.message}</p>
              <a href={dashboardHref} className="btn-secondary mt-3 inline-flex px-3 py-1">
                {t('Ir a mis proyectos')}
              </a>
            </div>
          ) : (
            <p className="text-slate-600">{t('Abriendo la tarea…')}</p>
          )}
        </main>
      </div>
    );
  }
  const { task } = loaded;
  if (task.exam) return <ExamPage task={task} rules={task.exam} taskId={key} payload={payload} />;

  const open = async (fresh: boolean) => {
    try {
      const project = await academy().workingProject(key, { ...task.project, name: t('Tarea: {0}', { 0: task.title }) }, fresh);
      navigate(editorHref(project.id));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  const check = async () => {
    setRunning(true);
    setMessage(null);
    try {
      const project = await academy().savedProject(key);
      if (!project) {
        setMessage(t('Todavía no has empezado: pulsa «Abrir en el simulador», haz la tarea y vuelve.'));
        return;
      }
      const r = await taskVerifier().verify(project, task.checks);
      setResults(r);
      if (r.every((x) => x.ok)) {
        await academy().markCompleted(key);
        setCompleted(true);
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  const submit = async () => {
    setMessage(null);
    const name = student.trim();
    if (!name) return setMessage(t('Escribe tu nombre para que tu profesor sepa de quién es la entrega.'));
    const project = await academy().savedProject(key);
    if (!project) return setMessage(t('Todavía no has empezado: pulsa «Abrir en el simulador», haz la tarea y vuelve.'));
    localStorage.setItem(STUDENT_KEY, name);
    try {
      setLink(appUrl(submissionHref(await encodeSubmission({ task, student: name, project, submittedAt: new Date().toISOString() }))));
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <article className="mx-auto max-w-3xl animate-fade-in space-y-6 px-4 py-8" aria-labelledby="task-title">
        <header className="space-y-1">
          <p className="flex items-center gap-2 text-xs font-medium tracking-wide text-blue-800 uppercase">
            <ClipboardList size={14} /> {t('Tarea')}{task.author ? t(' de {0}', { 0: task.author }) : ''}
          </p>
          <h1 id="task-title" className="text-2xl font-bold text-slate-900">
            {task.title}
          </h1>
          {completed ? (
            <p className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-sm font-medium text-emerald-800">
              <CheckCircle2 size={14} /> {t('Tu copia cumple todas las comprobaciones')}
            </p>
          ) : null}
        </header>
        {task.instructions.trim() ? <p className="whitespace-pre-line text-slate-700">{task.instructions}</p> : null}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void open(false)} className="btn-primary">
            <ExternalLink size={15} /> {hasCopy ? t('Seguir con mi copia') : t('Abrir en el simulador')}
          </button>
          {hasCopy ? (
            <button type="button" onClick={() => void open(true)} className="btn-secondary" title={t('Crea otra copia del proyecto de partida; la anterior sigue en Mis proyectos')}>
              <RotateCcw size={15} /> {t('Empezar de nuevo')}
            </button>
          ) : null}
        </div>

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
          <button type="button" className="btn-secondary" disabled={running} onClick={() => void check()}>
            {running ? t('Comprobando…') : t('Comprobar mi copia')}
          </button>
          {results ? <ResultList results={results} /> : null}
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <Send size={18} /> {t('Entregar')}
          </h2>
          <p className="text-sm text-slate-600">{t('Crea un enlace con tu proyecto y envíaselo a tu profesor. Al abrirlo, la aplicación vuelve a corregir tu trabajo.')}</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="text-sm">
              <label htmlFor={nameId} className="text-slate-700">
                {t('Tu nombre')}
              </label>
              <input id={nameId} value={student} maxLength={100} onChange={(e) => setStudent(e.target.value)} className="mt-1 block w-64 rounded border border-slate-300 bg-surface px-2 py-1 text-slate-900" />
            </div>
            <button type="button" className="btn-primary" onClick={() => void submit()}>
              {t('Crear enlace de entrega')}
            </button>
          </div>
          {link ? <LinkBox url={link} label={t('Enlace de entrega')} /> : null}
        </section>
        {message ? (
          <p role="alert" className="text-sm text-red-800">
            {message}
          </p>
        ) : null}
      </article>
    </div>
  );
}
