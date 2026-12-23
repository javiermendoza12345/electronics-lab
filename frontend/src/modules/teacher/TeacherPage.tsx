import type { Check, CheckResult } from '@elab/academy';
import type { Project } from '@elab/schema';
import { GraduationCap, Link2, Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { taskHref } from '../../app/router';
import { appUrl } from '../../app/share';
import { AppHeader } from '../../components/AppHeader';
import { ExerciseVerifier } from '../../simulation/academy/verifier';
import { projects, type ProjectSummary } from '../../storage';
import { ResultList } from '../practice/ResultList';
import { ROW_KIND_LABELS, componentOptions, needsComponent, newRow, rowToCheck, type CheckRow, type RowKind } from './check-builder';
import { LinkBox } from './LinkBox';
import { MAX_EXAM_MINUTES, MIN_EXAM_MINUTES } from '../../app/exam';
import { MAX_CHECKS, encodeTask } from './task';
import { CHALLENGES } from '../../app/content';
import { t } from '../../app/i18n';

let verifier: ExerciseVerifier | null = null;
const teacherVerifier = (): ExerciseVerifier => (verifier ??= new ExerciseVerifier());

type Source = { readonly kind: 'project'; readonly id: string } | { readonly kind: 'challenge'; readonly id: string };

const input = 'w-full rounded border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-900';

/** Modo profesor: crea una tarea con evaluación automática y la comparte por enlace. */
export function TeacherPage() {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [instructions, setInstructions] = useState('');
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [rows, setRows] = useState<CheckRow[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [trial, setTrial] = useState<{ readonly what: string; readonly results: readonly CheckResult[] } | 'running' | null>(null);
  const [solutionId, setSolutionId] = useState('');
  const [isExam, setIsExam] = useState(false);
  const [minutes, setMinutes] = useState('45');
  const [help, setHelp] = useState(false);

  useEffect(() => {
    projects()
      .list()
      .then(setList)
      .catch(() => setList([]));
  }, []);

  const choose = async (next: Source | null) => {
    setSource(next);
    setLink(null);
    setTrial(null);
    if (!next) return setProject(null);
    if (next.kind === 'challenge') {
      const c = CHALLENGES.find((x) => x.id === next.id);
      if (!c) return;
      setProject(c.start);
      if (!title) setTitle(c.title);
      if (!instructions) setInstructions(`${c.goal}\n\n${c.rules}`.replace(/\*\*|`/g, ''));
      setRows(c.checks.map((check) => newRow('fixed', '', check)));
      return;
    }
    const loaded = await projects().load(next.id);
    if (loaded.ok) setProject(loaded.project);
    else setProblem(loaded.message);
  };

  const built = rows.map((r) => rowToCheck(r, project));
  const errors = built.map((b, i) => (typeof b === 'string' ? t('Comprobación {0}: {1}.', { 0: i + 1, 1: b }) : null)).filter((e): e is string => e !== null);
  const checks = built.filter((b): b is Check => typeof b !== 'string');

  const update = (key: number, change: Partial<CheckRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const tryWith = async (what: string, target: Project | null) => {
    if (!target) return;
    setTrial('running');
    try {
      setTrial({ what, results: await teacherVerifier().verify(target, checks) });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      setTrial(null);
    }
  };

  const trySolution = async () => {
    const loaded = solutionId ? await projects().load(solutionId) : null;
    if (loaded?.ok) await tryWith(t('la solución «{0}»', { 0: loaded.project.name }), loaded.project);
  };

  const create = async () => {
    setProblem(null);
    if (!project) return setProblem(t('Elige el proyecto de partida.'));
    if (!title.trim()) return setProblem(t('Ponle un título a la tarea.'));
    if (errors.length > 0 || checks.length === 0) return setProblem(errors[0] ?? t('Añade al menos una comprobación.'));
    const limit = Number(minutes);
    if (isExam && !(limit >= MIN_EXAM_MINUTES && limit <= MAX_EXAM_MINUTES)) return setProblem(t('El tiempo del examen debe estar entre {0} y {1} minutos.', { 0: MIN_EXAM_MINUTES, 1: MAX_EXAM_MINUTES }));
    try {
      // Las conclusiones del profesor no viajan a los alumnos.
      const start = { ...project };
      delete start.report;
      const payload = await encodeTask({ title: title.trim(), instructions, author: author.trim(), project: start, checks, ...(isExam ? { exam: { minutes: limit, help } } : {}) });
      setLink(appUrl(taskHref(payload)));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader section="practice" />
      <main className="mx-auto max-w-4xl animate-fade-in space-y-6 px-4 py-8">
        <header className="card flex items-start gap-4 bg-gradient-to-br from-blue-50 to-transparent p-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <GraduationCap size={26} />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Modo profesor')}</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              {t('Crea una tarea con corrección automática y compártela con un enlace. Tus alumnos la abren, la resuelven en su navegador y te devuelven otro enlace con su trabajo: al abrirlo, la aplicación lo vuelve a corregir. No hace falta cuenta ni servidor.')}
            </p>
          </div>
        </header>

        <Step n={1} title={t('Enunciado')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Labeled label={t('Título de la tarea')}>
              {(id) => <input id={id} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} className={input} />}
            </Labeled>
            <Labeled label={t('Profesor (opcional)')}>
              {(id) => <input id={id} value={author} maxLength={100} onChange={(e) => setAuthor(e.target.value)} className={input} />}
            </Labeled>
          </div>
          <Labeled label={t('Instrucciones para el alumno')}>
            {(id) => <textarea id={id} value={instructions} maxLength={4000} rows={5} onChange={(e) => setInstructions(e.target.value)} className={input} placeholder={t('Qué tiene que conseguir, qué puede cambiar y qué no…')} />}
          </Labeled>
        </Step>

        <Step n={2} title={t('Proyecto de partida')}>
          <p className="text-sm text-slate-600">{t('El alumno recibe una copia de este proyecto. Puede ser uno tuyo (prepáralo antes en el editor) o el punto de partida de un reto, con sus comprobaciones.')}</p>
          <Labeled label={t('Proyecto')}>
            {(id) => (
              <select
                id={id}
                className={input}
                value={source ? `${source.kind}:${source.id}` : ''}
                onChange={(e) => {
                  const [kind, ...rest] = e.target.value.split(':');
                  void choose(kind === 'project' || kind === 'challenge' ? { kind, id: rest.join(':') } : null);
                }}
              >
                <option value="">{t('Elige un proyecto…')}</option>
                {list.length > 0 ? (
                  <optgroup label={t('Mis proyectos')}>
                    {list.map((p) => (
                      <option key={p.id} value={`project:${p.id}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                <optgroup label={t('Retos (con sus comprobaciones)')}>
                  {CHALLENGES.map((c) => (
                    <option key={c.id} value={`challenge:${c.id}`}>
                      {c.title}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}
          </Labeled>
          {project ? (
            <p className="text-xs text-slate-500">
              {project.circuit.components.length} {t('piezas')}{project.plc ? t(' · programa de PLC') : ''}
              {(project.code?.length ?? 0) > 0 ? t(' · programa de Arduino') : ''}
            </p>
          ) : null}
        </Step>

        <Step n={3} title={t('Comprobaciones')}>
          <p className="text-sm text-slate-600">{t('Lo que se mide al corregir, con los mismos motores que el simulador. Los valores admiten prefijos (3,3 · 10m · 4k7).')}</p>
          <ul className="space-y-3">
            {rows.map((row, i) => (
              <RowEditor key={row.key} index={i} row={row} project={project} error={typeof built[i] === 'string' ? (built[i] as string) : null} onChange={(c) => update(row.key, c)} onRemove={() => setRows((rs) => rs.filter((r) => r.key !== row.key))} />
            ))}
          </ul>
          <AddRow disabled={rows.length >= MAX_CHECKS} onAdd={(kind) => setRows((rs) => [...rs, newRow(kind, componentOptions(project, kind)[0]?.id ?? '')])} />
          {checks.length > 0 && project ? (
            <div className="space-y-2 rounded border border-slate-200 bg-surface p-3">
              <p className="text-sm text-slate-700">{t('Prueba las comprobaciones antes de enviar la tarea: el punto de partida no debería aprobar y tu solución, sí.')}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn-secondary" disabled={trial === 'running'} onClick={() => void tryWith(t('el punto de partida'), project)}>
                  {t('Probar con el punto de partida')}
                </button>
                <select aria-label={t('Proyecto con la solución')} className={`${input} w-auto`} value={solutionId} onChange={(e) => setSolutionId(e.target.value)}>
                  <option value="">{t('Proyecto con tu solución…')}</option>
                  {list.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn-secondary" disabled={!solutionId || trial === 'running'} onClick={() => void trySolution()}>
                  {t('Probar con la solución')}
                </button>
              </div>
              {trial === 'running' ? <p className="text-sm text-slate-600">{t('Comprobando…')}</p> : null}
              {trial && trial !== 'running' ? (
                <div>
                  <p className="text-xs text-slate-500">{t('Resultado con')} {trial.what}:</p>
                  <ResultList results={trial.results} />
                </div>
              ) : null}
            </div>
          ) : null}
        </Step>

        <Step n={4} title={t('Compartir')}>
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input
              type="checkbox"
              checked={isExam}
              onChange={(e) => {
                setIsExam(e.target.checked);
                setLink(null);
              }}
            />
            {t('Es un examen con tiempo límite')}
          </label>
          {isExam ? (
            <div className="space-y-2 rounded border border-slate-200 bg-surface p-3">
              <div className="w-40">
                <Labeled label={t('Duración (minutos)')}>
                  {(id) => (
                    <input
                      id={id}
                      type="number"
                      min={MIN_EXAM_MINUTES}
                      max={MAX_EXAM_MINUTES}
                      value={minutes}
                      onChange={(e) => {
                        setMinutes(e.target.value);
                        setLink(null);
                      }}
                      className={input}
                    />
                  )}
                </Labeled>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={help}
                  onChange={(e) => {
                    setHelp(e.target.checked);
                    setLink(null);
                  }}
                />
                {t('Permitir el tutor, la comprobación automática y la edición con otra persona durante el examen')}
              </label>
              <p className="text-xs text-slate-500">{t('El enunciado no se ve hasta empezar. Al acabar el tiempo el trabajo se cierra solo y el alumno te envía su enlace de entrega. El reloj es el de su equipo: verás cuánto tardó y un aviso si las horas no cuadran.')}</p>
            </div>
          ) : null}
          <button type="button" className="btn-primary" onClick={() => void create()}>
            <Link2 size={15} /> {t('Crear enlace de la tarea')}
          </button>
          {problem ? (
            <p role="alert" className="text-sm text-red-800">
              {problem}
            </p>
          ) : null}
          {link ? (
            <div className="space-y-2">
              <p className="text-sm text-slate-700">{t('Envía este enlace a tus alumnos. Cuando terminen, te mandarán un enlace de entrega: ábrelo aquí mismo para ver su nota.')}</p>
              <LinkBox url={link} label={t('Enlace de la tarea')} />
            </div>
          ) : null}
        </Step>
      </main>
    </div>
  );
}

function Step({ n, title, children }: { readonly n: number; readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="card space-y-3 p-5" aria-labelledby={`paso-${n}`}>
      <h2 id={`paso-${n}`} className="flex items-center gap-2 text-lg font-semibold text-slate-900">
        <span className="flex size-6 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Labeled({ label, children }: { readonly label: string; readonly children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="block text-sm">
      <label htmlFor={id} className="text-slate-700">
        {label}
      </label>
      <div className="mt-1">{children(id)}</div>
    </div>
  );
}

function AddRow({ disabled, onAdd }: { readonly disabled: boolean; readonly onAdd: (kind: RowKind) => void }) {
  const [kind, setKind] = useState<Exclude<RowKind, 'fixed'>>('reading');
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={t('Tipo de comprobación')} value={kind} onChange={(e) => setKind(e.target.value as Exclude<RowKind, 'fixed'>)} className={`${input} w-auto`}>
        {(Object.keys(ROW_KIND_LABELS) as Exclude<RowKind, 'fixed'>[]).map((k) => (
          <option key={k} value={k}>
            {ROW_KIND_LABELS[k]}
          </option>
        ))}
      </select>
      <button type="button" className="btn-secondary" disabled={disabled} onClick={() => onAdd(kind)}>
        <Plus size={15} /> {t('Añadir comprobación')}
      </button>
    </div>
  );
}

function RowEditor({
  index,
  row,
  project,
  error,
  onChange,
  onRemove,
}: {
  readonly index: number;
  readonly row: CheckRow;
  readonly project: Project | null;
  readonly error: string | null;
  readonly onChange: (c: Partial<CheckRow>) => void;
  readonly onRemove: () => void;
}) {
  const options = componentOptions(project, row.kind);
  const small = 'w-24 rounded border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-900';
  const field = (label: string, key: 'min' | 'max' | 'at' | 'text' | 'input' | 'output', className = small, placeholder = '') => (
    <label className="text-xs text-slate-600">
      <span>{label}</span>
      <input value={row[key]} placeholder={placeholder} onChange={(e) => onChange({ [key]: e.target.value })} className={`mt-0.5 block ${className}`} />
    </label>
  );
  const title = row.kind === 'fixed' ? t('Comprobación del reto') : ROW_KIND_LABELS[row.kind];
  return (
    <li className="rounded border border-slate-200 bg-surface p-3" data-check-row={row.kind}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-800">
          {index + 1}. {title}
        </p>
        <button type="button" onClick={onRemove} className="btn-ghost p-1" aria-label={t('Quitar la comprobación {0}', { 0: index + 1 })}>
          <Trash2 size={15} />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        {needsComponent(row.kind) ? (
          <label className="text-xs text-slate-600">
            <span>{t('Pieza')}</span>
            <select value={row.component} onChange={(e) => onChange({ component: e.target.value })} className="mt-0.5 block rounded border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-900">
              <option value="">{options.length === 0 ? t('No hay ninguna en el proyecto') : t('Elige…')}</option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.ref}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {row.kind === 'reading' || row.kind === 'actuator' || row.kind === 'blink' ? (
          <>
            {field(t('Mínimo'), 'min')}
            {field(t('Máximo'), 'max')}
          </>
        ) : null}
        {row.kind === 'reading' ? field(t('Instante (s, transitorio)'), 'at', small, t('opcional')) : null}
        {row.kind === 'led' || row.kind === 'plc-output' ? (
          <label className="text-xs text-slate-600">
            <span>{t('Estado')}</span>
            <select value={row.lit ? '1' : '0'} onChange={(e) => onChange({ lit: e.target.value === '1' })} className="mt-0.5 block rounded border border-slate-300 bg-surface px-2 py-1 text-sm text-slate-900">
              <option value="1">{row.kind === 'led' ? t('Encendido') : t('Activada')}</option>
              <option value="0">{row.kind === 'led' ? t('Apagado') : t('Desactivada')}</option>
            </select>
          </label>
        ) : null}
        {row.kind === 'truth' ? field(t('Columna esperada'), 'text', `${small} w-32 font-mono`, '0110') : null}
        {row.kind === 'serial' ? (
          <>
            {field(t('Texto esperado'), 'text', `${small} w-48`)}
            {field(t('Tras (s)'), 'at', small, '2')}
          </>
        ) : null}
        {row.kind === 'plc-output' ? (
          <>
            {field(t('Pulsar %IX0.'), 'input', 'w-14 rounded border border-slate-300 bg-surface px-2 py-1 text-sm')}
            {field(t('Esperar (ms)'), 'at', small, '100')}
            {field(t('Salida %QX0.'), 'output', 'w-14 rounded border border-slate-300 bg-surface px-2 py-1 text-sm')}
          </>
        ) : null}
        <label className="min-w-48 flex-1 text-xs text-slate-600">
          <span>{t('Texto para el alumno')}</span>
          <input value={row.label} placeholder={t('Se genera solo')} onChange={(e) => onChange({ label: e.target.value })} className={`mt-0.5 block ${input}`} />
        </label>
      </div>
      {error ? <p className="mt-1 text-xs text-red-800">{t('Falta:')} {error}.</p> : null}
    </li>
  );
}
