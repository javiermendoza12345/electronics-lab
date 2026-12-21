import { PLC_EXAMPLES, PROCESSES, type PlcDiagnostic } from '@elab/plc';
import type { PlcProgram, Project } from '@elab/schema';
import { ArrowLeft, Cpu, Download, GitCompare, Play, Redo2, Square, Undo2, Users } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CodeEditor } from '../../components/LazyCodeEditor';
import { dashboardHref } from '../../app/router';
import { updateTab } from '../../app/tabs';
import { SyncBanner, type SyncActions } from '../editor/SyncBanner';
import { BrandMark } from '../../components/BrandMark';
import { ThemeToggle } from '../../components/ThemeToggle';
import { LanguageToggle } from '../../components/LanguageToggle';
import { downloadText, exportFileName, projects } from '../../storage';
import { createPlcStore, currentPlcProject, type PlcState, type PlcStore } from '../../stores/plc-store';
import type { PlcFrame } from '../../simulation';
import { useAutosave, type SaveStatus } from '../editor/useAutosave';
import { FbdEditor, type SignalValue } from './FbdEditor';
import { LadderEditor } from './LadderEditor';
import { PlcContext, usePlc, usePlcStore } from './plc-context';
import { ProcessPanel } from './ProcessPanel';
import { usePlcRun, type PlcRunControls } from './usePlcRun';
import { VariablesTable, WatchTable } from './VariablesTable';
import { t } from '../../app/i18n';
import { LiveBadge } from '../collab/LiveBadge';
import { useCollab } from '../collab/useCollab';

const CollabDialog = lazy(() => import('../collab/CollabDialog'));
const VersionsDialog = lazy(() => import('../versions/VersionsDialog').then((m) => ({ default: m.VersionsDialog })));

const LANGUAGES: readonly { readonly id: PlcProgram['language']; readonly label: string }[] = [
  { id: 'ld', label: t('Ladder (LD)') },
  { id: 'fbd', label: t('Bloques (FBD)') },
  { id: 'st', label: t('Texto estructurado (ST)') },
];

/** Editor de un proyecto de PLC: programa en Ladder, FBD o ST, proceso visual y modo RUN. */
export function PlcPage({ project, sync }: { readonly project: Project; readonly sync: SyncActions }) {
  const [store] = useState(() => createPlcStore(project));
  return (
    <PlcContext.Provider value={store}>
      <PlcEditor store={store} sync={sync} />
    </PlcContext.Provider>
  );
}

function PlcEditor({ store, sync }: { readonly store: PlcStore; readonly sync: SyncActions }) {
  const onRename = useCallback((name: string) => store.getState().rename(name), [store]);
  const { status, flush, keepMine } = useAutosave(store, currentPlcProject, { onRename });
  const projectName = usePlc((s) => s.project.name);
  useEffect(() => updateTab(store.getState().project.id, { name: projectName }), [store, projectName]);
  const controls = usePlcRun(store);
  const session = useCollab(store, currentPlcProject);
  const [dialog, setDialog] = useState<'versions' | 'collab' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const openCollab = useCallback(() => setDialog('collab'), []);
  const getProject = useCallback(() => currentPlcProject(store.getState()), [store]);
  const language = usePlc((s) => s.plc.language);
  const run = usePlc((s) => s.run);
  const diagnostics = usePlc((s) => s.diagnostics);
  const frame = run.status === 'run' || run.status === 'fault' ? run.frame : null;

  const highlight = useMemo(() => {
    const set = new Set<string>();
    for (const d of diagnostics) if (d.element) set.add(d.element);
    if (run.status === 'fault' && run.element) set.add(run.element);
    return set;
  }, [diagnostics, run]);

  const valueOf = useMemo((): SignalValue | null => (frame ? signalLookup(frame) : null), [frame]);

  const onExport = useCallback(async () => {
    await flush();
    const p = currentPlcProject(store.getState());
    downloadText(exportFileName(p.name), await projects().exportText(p));
  }, [flush, store]);

  return (
    <div className="relative flex h-full flex-col">
      {dialog ? (
        <Suspense fallback={null}>
          {dialog === 'versions' ? <VersionsDialog getProject={getProject} onRestore={store.getState().restore} onClose={closeDialog} /> : <CollabDialog projectId={store.getState().project.id} onClose={closeDialog} />}
        </Suspense>
      ) : null}
      <LiveBadge session={session} onOpen={openCollab} className="absolute bottom-3 left-3 z-20" />
      <SyncBanner status={status} onKeepMine={() => void keepMine()} {...sync} />
      <Header status={status} controls={controls} onExport={() => void onExport()} onVersions={() => setDialog('versions')} onCollaborate={openCollab} />
      <div className="flex min-h-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col" aria-label={t('Programa')}>
          <LanguageTabs />
          <div className="paper min-h-0 flex-1 bg-surface">
            {language === 'ld' ? <LadderEditor power={frame?.power ?? null} highlight={highlight} /> : null}
            {language === 'fbd' ? <FbdEditor valueOf={valueOf} highlight={highlight} /> : null}
            {language === 'st' ? <StEditor /> : null}
          </div>
          <Problems diagnostics={diagnostics} language={language} />
        </main>
        <aside className="flex w-[26rem] shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-surface" aria-label={t('Proceso y variables')}>
          <Section title={t('Proceso')}>
            <ProcessPanel frame={frame} operate={controls.operate} />
          </Section>
          {frame ? (
            <Section title={t('Valores en vivo')}>
              <WatchTable watch={frame.watch} />
            </Section>
          ) : null}
          {language === 'st' ? null : (
            <Section title={t('Variables')}>
              <VariablesTable highlight={highlight} />
            </Section>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Valores de las señales de un fotograma: variables, «instancia.salida» y direcciones de E/S. */
function signalLookup(frame: PlcFrame): SignalValue {
  const byName = new Map(frame.watch.map((w) => [w.name.toUpperCase(), w.value]));
  return (name) => {
    const n = name.toUpperCase();
    const io = /^%([IQ])X(\d)\.(\d)$/.exec(n);
    if (io) {
      const bit = Number(io[2]) * 8 + Number(io[3]);
      return ((io[1] === 'I' ? frame.inputs : frame.outputs) >> bit) & 1;
    }
    if (n === 'TRUE') return 1;
    if (n === 'FALSE') return 0;
    return byName.get(n);
  };
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="border-b border-slate-200 p-3" aria-label={title}>
      <h2 className="panel-title mb-2">{title}</h2>
      {children}
    </section>
  );
}

function LanguageTabs() {
  const language = usePlc((s) => s.plc.language);
  const store = usePlcStore();
  return (
    <div role="tablist" aria-label={t('Lenguaje')} className="flex gap-1 border-b border-slate-200 bg-surface px-2 pt-1.5">
      {LANGUAGES.map((l) => (
        <button
          key={l.id}
          type="button"
          role="tab"
          aria-selected={language === l.id}
          onClick={() => store.getState().update((p) => (p.language === l.id ? p : { ...p, language: l.id }))}
          className={`-mb-px rounded-t-md border border-b-0 px-3 py-1.5 text-xs font-medium ${language === l.id ? 'border-slate-200 bg-slate-50 text-slate-900 shadow-[inset_0_2px_0_var(--color-blue-500)]' : 'border-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'}`}
        >
          {l.label}
        </button>
      ))}
      <span className="ml-auto self-center pb-1 text-[11px] text-slate-500">{t('Cada lenguaje guarda su propio programa; se ejecuta el de la pestaña activa.')}</span>
    </div>
  );
}

function StEditor() {
  const st = usePlc((s) => s.plc.st);
  const store = usePlcStore();
  const onChange = useCallback((text: string) => store.getState().update((p) => (p.st === text ? p : { ...p, st: text })), [store]);
  return (
    <div className="h-full p-2">
      <CodeEditor value={st} onChange={onChange} label={t('Programa en Texto Estructurado')} language="st" />
    </div>
  );
}

function diagnosticWhere(d: PlcDiagnostic, language: PlcProgram['language']): string {
  if (d.line) return t('Línea {0}', { 0: d.line });
  if (!d.element) return '';
  if (d.element.startsWith('var:')) return t('Variable {0}', { 0: d.element.slice(4) });
  if (d.element.startsWith('b:')) return t('Bloque {0}', { 0: d.element.slice(2) });
  return language === 'ld' ? t('Escalón {0}, celda {1}', { 0: d.element.split(':')[0] ?? '', 1: d.element }) : d.element;
}

function Problems({ diagnostics, language }: { readonly diagnostics: readonly PlcDiagnostic[]; readonly language: PlcProgram['language'] }) {
  const run = usePlc((s) => s.run);
  return (
    <div className="max-h-36 shrink-0 overflow-y-auto border-t border-slate-200 bg-surface px-3 py-1.5 text-xs" aria-label={t('Problemas')}>
      {run.status === 'fault' ? (
        <p role="alert" className="mb-1 rounded bg-red-50 px-2 py-1 text-red-800">
          {t('PLC en STOP por un fallo:')} {run.message}
          {run.element ? ` (${diagnosticWhere({ message: '', element: run.element }, language)})` : ''}
        </p>
      ) : null}
      {run.status === 'error' ? (
        <p role="alert" className="mb-1 rounded bg-red-50 px-2 py-1 text-red-800">
          {run.message}
        </p>
      ) : null}
      {diagnostics.length === 0 ? (
        <p className="text-emerald-800">{t('El programa compila sin errores.')}</p>
      ) : (
        <ul className="space-y-0.5 text-red-800" aria-label={t('Errores de compilación')}>
          {diagnostics.map((d, i) => (
            <li key={`${i}-${d.message}`}>
              {diagnosticWhere(d, language) ? <span className="font-medium">{diagnosticWhere(d, language)}: </span> : null}
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const saveText = (s: SaveStatus): string => {
  switch (s.state) {
    case 'saved':
      return t('Guardado en este navegador');
    case 'saving':
      return 'Guardando…';
    case 'pending':
      return t('Cambios sin guardar…');
    case 'error':
      return t('No se pudo guardar: {0}', { 0: s.message });
    case 'conflict':
      return t('Guardado en pausa');
  }
};

function Header({ status, controls, onExport, onVersions, onCollaborate }: { readonly onVersions: () => void; readonly onCollaborate: () => void; readonly status: SaveStatus; readonly controls: PlcRunControls; readonly onExport: () => void }) {
  const name = usePlc((s) => s.project.name);
  const store = usePlcStore();
  const run = usePlc((s) => s.run);
  const cycleMs = usePlc((s) => s.plc.cycleMs);
  const process = usePlc((s) => s.plc.process);
  const canUndo = usePlc((s) => s.past.length > 0);
  const canRedo = usePlc((s) => s.future.length > 0);
  const hasErrors = usePlc((s) => s.diagnostics.length > 0);
  const changedWhileRunning = usePlc((s) => s.run.status === 'run' && s.revision !== s.runRevision);
  const running = run.status === 'run' || run.status === 'loading';
  const [example, setExample] = useState(PLC_EXAMPLES[0]?.id ?? '');

  return (
    <header className="shrink-0 border-b border-slate-200 bg-surface shadow-panel">
      <div className="flex h-12 items-center gap-2 border-b border-slate-100 px-2">
      <a href={dashboardHref} className="group flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-slate-700 hover:bg-slate-100" title={t('Volver a mis proyectos')}>
        <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-0.5" />
        <BrandMark size={22} />
        <span className="sr-only sm:not-sr-only">{t('Proyectos')}</span>
      </a>
      <h1 className="min-w-0 truncate px-1 text-sm font-semibold text-slate-900">{name}</h1>
      <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
        <Cpu size={11} /> {t('PLC')}
      </span>
      <div className="mx-1 flex items-center gap-0.5 rounded-lg bg-slate-50 p-0.5">
        <HeaderButton label={t('Deshacer')} disabled={!canUndo} onClick={() => store.getState().undo()}>
          <Undo2 size={17} />
        </HeaderButton>
        <HeaderButton label={t('Rehacer')} disabled={!canRedo} onClick={() => store.getState().redo()}>
          <Redo2 size={17} />
        </HeaderButton>
        <HeaderButton label={t('Versiones del proyecto')} disabled={false} onClick={onVersions}>
          <GitCompare size={17} />
        </HeaderButton>
        <HeaderButton label={t('Editar con otra persona')} disabled={false} onClick={onCollaborate}>
          <Users size={17} />
        </HeaderButton>
      </div>
      <div className="flex-1" />
      <output className={`mr-1 hidden shrink-0 items-center gap-1.5 whitespace-nowrap text-xs md:flex ${status.state === 'error' || status.state === 'conflict' ? 'font-semibold text-red-800' : 'text-slate-500'}`}>
        <span className={`size-1.5 rounded-full ${{ saved: 'bg-emerald-500', pending: 'bg-amber-500', saving: 'animate-pulse bg-blue-500', error: 'bg-red-500', conflict: 'bg-red-500' }[status.state]}`} aria-hidden="true" />
        {saveText(status)}
      </output>
      <LanguageToggle />
      <ThemeToggle />
      <button type="button" onClick={onExport} className="btn-secondary ml-1 px-2.5 py-1">
        <Download size={16} /> {t('Exportar')}
      </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-slate-50 px-3 py-1.5">
      <div className="flex items-center gap-1.5">
      <label className="flex items-center gap-1 text-xs text-slate-600">
        <span>{t('Ejemplo')}</span>
        <select value={example} onChange={(e) => setExample(e.target.value)} className="rounded-md border border-slate-300 bg-surface px-1 py-0.5 text-xs">
          {PLC_EXAMPLES.map((x) => (
            <option key={x.id} value={x.id}>
              {t(x.name)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={running}
        onClick={() => {
          const ex = PLC_EXAMPLES.find((x) => x.id === example);
          if (ex) store.getState().update((p) => ({ ...p, ...ex.program }));
        }}
        title={t('Sustituye el programa de los tres lenguajes por el del ejemplo (Deshacer lo recupera)')}
        className="rounded-md border border-slate-300 bg-surface px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-40"
      >
        {t('Cargar ejemplo')}
      </button>
      </div>
      <label className="flex items-center gap-1 text-xs text-slate-600">
        <span>{t('Proceso')}</span>
        <select
          value={process}
          disabled={running}
          onChange={(e) => store.getState().update((p) => ({ ...p, process: e.target.value as PlcProgram['process'] }))}
          className="rounded-md border border-slate-300 bg-surface px-1 py-0.5 text-xs disabled:opacity-60"
        >
          <option value="none">{t('Ninguno (entradas manuales)')}</option>
          {[...PROCESSES.values()].map((p) => (
            <option key={p.id} value={p.id}>
              {t(p.name)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-xs text-slate-600">
        <span>{t('Ciclo (ms)')}</span>
        <input
          type="number"
          min={1}
          max={1000}
          value={cycleMs}
          disabled={running}
          onChange={(e) => {
            const v = Math.round(Number(e.target.value));
            if (v >= 1 && v <= 1000) store.getState().update((p) => ({ ...p, cycleMs: v }));
          }}
          className="w-16 rounded-md border border-slate-300 px-1 py-0.5 text-xs disabled:opacity-60"
        />
      </label>
      <div className="ml-auto flex items-center gap-2">
        <RunStatus run={run} changed={changedWhileRunning} />
        {running ? (
          <button type="button" onClick={controls.stop} className="btn bg-red-600 py-1 font-semibold tracking-wide text-white shadow-sm hover:bg-red-700">
            <Square size={14} /> {t('STOP')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void controls.start()}
            disabled={hasErrors}
            title={hasErrors ? t('Corrige los errores de compilación para pasar a RUN.') : undefined}
            className="btn bg-emerald-600 py-1 font-semibold tracking-wide text-white shadow-sm hover:bg-emerald-700"
          >
            <Play size={14} /> {t('RUN')}
          </button>
        )}
      </div>
      </div>
    </header>
  );
}

function HeaderButton({ label, disabled, onClick, children }: { readonly label: string; readonly disabled: boolean; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="tool-btn">
      {children}
    </button>
  );
}

const RUN_TONE = {
  run: { box: 'border-emerald-300 bg-emerald-50 font-medium text-emerald-800', dot: 'animate-pulse bg-emerald-500' },
  fault: { box: 'border-red-300 bg-red-50 text-red-800', dot: 'bg-red-500' },
  idle: { box: 'border-slate-200 bg-surface text-slate-600', dot: 'bg-slate-400' },
} as const;

const toneOf = (status: PlcState['run']['status']): keyof typeof RUN_TONE => (status === 'run' || status === 'fault' ? status : 'idle');

function RunStatus({ run, changed }: { readonly run: PlcState['run']; readonly changed: boolean }) {
  let text = 'STOP';
  if (run.status === 'loading') text = 'Cargando…';
  else if (run.status === 'run') {
    const f = run.frame;
    text = f ? `RUN · t = ${(f.timeMs / 1000).toFixed(1)} s · ${f.scans.toLocaleString('es')} ciclos${f.speed > 0 && f.speed < 0.8 ? t(' · {0} % de la velocidad real', { 0: Math.round(f.speed * 100) }) : ''}` : 'RUN';
  } else if (run.status === 'fault') text = t('STOP por fallo');
  return (
    <output className={`flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs ${RUN_TONE[toneOf(run.status)].box}`} data-testid="plc-status">
      <span className={`size-2 rounded-full ${RUN_TONE[toneOf(run.status)].dot}`} aria-hidden="true" />
      {text}
      {changed ? t(' · el programa cambió: pulsa STOP y RUN para cargarlo') : ''}
    </output>
  );
}
