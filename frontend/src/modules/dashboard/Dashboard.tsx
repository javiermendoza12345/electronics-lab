import { Activity, CircuitBoard, Copy, Cpu, Download, FilePlus2, FolderOpen, GraduationCap, Pencil, Stethoscope, Trash2, Upload, WifiOff, Wrench } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { EngineSelfTest } from '../../app/EngineSelfTest';
import { AppHeader } from '../../components/AppHeader';
import { useOfflineReady } from '../../app/pwa';
import { academyHref, editorHref, navigate, practicesHref } from '../../app/router';
import { closeTab } from '../../app/tabs';
import { downloadText, exportFileName, projectEvents, projects, requestPersistentStorage, type ProjectSummary } from '../../storage';
import { t } from '../../app/i18n';
import { BackupButton, BackupPaused } from './BackupButton';
import { KicadImportButton } from './KicadImportButton';
import { TourButton, TourCard } from './TourCard';
import { VersionButton } from './VersionButton';

const BackupDialog = lazy(() => import('./BackupDialog').then((m) => ({ default: m.BackupDialog })));

type Notice = { readonly kind: 'ok' | 'error'; readonly lines: readonly string[] } | null;

/** Panel principal: proyectos guardados en este navegador. */
export function Dashboard() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [backup, setBackup] = useState(false);
  const offlineReady = useOfflineReady();

  const refresh = useCallback(async () => {
    try {
      setList(await projects().list());
    } catch (e) {
      setList([]);
      setNotice({ kind: 'error', lines: [t('No se puede leer el almacenamiento local: {0}', { 0: e instanceof Error ? e.message : String(e) })] });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    projects()
      .list()
      .then((l) => {
        if (!cancelled) setList(l);
      })
      .catch(() => {
        if (!cancelled) void refresh();
      });
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  // La lista se mantiene al día con lo que cambien otras pestañas del navegador.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = projectEvents().subscribe(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 250);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [refresh]);

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      setNotice({ kind: 'error', lines: [e instanceof Error ? e.message : String(e)] });
    }
    await refresh();
  };

  const onImported = async (n: NonNullable<Notice>) => {
    setNotice(n);
    await refresh();
  };

  return (
    <div className="min-h-screen">
      <AppHeader section="projects">
        {offlineReady ? (
          <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
            <WifiOff size={12} /> {t('Disponible sin conexión')}
          </span>
        ) : null}
      </AppHeader>
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        {list ? <TourCard projects={list} /> : null}
        <section className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <div className="card animate-slide-up overflow-hidden">
            <div className="border-b border-slate-200 bg-gradient-to-br from-blue-50 to-transparent p-6">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t('Electronics Lab')}</h1>
                <VersionButton />
              </div>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                {t('Diseña esquemas, simula circuitos analógicos y digitales, programa Arduino y PLC. Tus proyectos se guardan solo en este navegador; exporta un archivo para llevarlos a otro equipo.')}
              </p>
              <ul className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
                <Feature icon={<Activity size={13} />}>{t('ngspice y MNA')}</Feature>
                <Feature icon={<Cpu size={13} />}>{t('Arduino, Pico y ESP32')}</Feature>
                <Feature icon={<CircuitBoard size={13} />}>{t('Lógica digital')}</Feature>
                <Feature icon={<FolderOpen size={13} />}>{t('PLC: Ladder, FBD y ST')}</Feature>
              </ul>
            </div>
            <div className="space-y-3 p-6">
              <h2 className="panel-title">
                <FilePlus2 size={13} /> {t('Nuevo proyecto')}
              </h2>
              <NewProjectForm onCreated={(id) => navigate(editorHref(id))} />
              <div className="flex flex-wrap items-center gap-x-2">
                <ImportButton onResult={onImported} />
                <KicadImportButton onResult={onImported} />
                <TourButton />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-4">
            <a href={academyHref} className="card group flex flex-1 animate-slide-up flex-col gap-3 p-6 hover:border-blue-400">
              <span className="flex size-11 items-center justify-center rounded-lg bg-blue-50 text-blue-800 transition-transform group-hover:scale-105">
                <GraduationCap size={24} />
              </span>
              <span className="block text-lg font-semibold text-slate-900">{t('Academia')}</span>
              <span className="block text-sm text-slate-600">{t('Tutoriales de principiante a avanzado con el circuito listo para abrir, ejercicios corregidos por el simulador y evaluación.')}</span>
              <span className="mt-auto text-sm font-medium text-blue-800 group-hover:underline">{t('Empezar a aprender →')}</span>
            </a>
            <a href={practicesHref} className="card group flex flex-1 animate-slide-up flex-col gap-3 p-6 hover:border-blue-400">
              <span className="flex size-11 items-center justify-center rounded-lg bg-amber-50 text-amber-800 transition-transform group-hover:scale-105">
                <Wrench size={24} />
              </span>
              <span className="block text-lg font-semibold text-slate-900">{t('Prácticas')}</span>
              <span className="block text-sm text-slate-600">{t('Proyectos completos de novato a experto, listos para abrir y verificados en el simulador.')}</span>
              <span className="mt-auto text-sm font-medium text-blue-800 group-hover:underline">{t('Ver proyectos →')}</span>
            </a>
          </div>
        </section>

        {notice ? <NoticeBox notice={notice} onClose={() => setNotice(null)} /> : null}

        <section aria-label={t('Mis proyectos')} className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold text-slate-800">{t('Mis proyectos')}</h2>
            {list && list.length > 0 ? <span className="text-xs text-slate-500">{list.length} {t('en este navegador')}</span> : null}
            {list ? <BackupButton projects={list.length} onOpen={() => setBackup(true)} /> : null}
          </div>
          <BackupPaused />
          {list === null ? <p className="text-sm text-slate-500">{t('Cargando…')}</p> : null}
          {list?.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">{t('Todavía no hay proyectos. Crea uno o importa un archivo .elab.json.')}</p>
          ) : null}
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list?.map((p) => (
              <ProjectRow key={p.id} project={p} run={run} />
            ))}
          </ul>
        </section>

        <details className="card p-4">
          <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <Stethoscope size={16} className="text-slate-500" /> {t('Diagnóstico del motor de simulación')}
          </summary>
          <div className="mt-3">
            <EngineSelfTest />
          </div>
        </details>

        <footer className="border-t border-slate-200 pt-4 text-xs text-slate-500">
          {t('Software libre con licencia MIT.')}{' '}
          {import.meta.env.PROD ? (
            <a href={`${import.meta.env.BASE_URL}third-party-licenses.txt`} className="underline hover:text-slate-800">
              {t('Licencias de terceros')}
            </a>
          ) : null}
        </footer>
      </main>
      {backup ? (
        <Suspense fallback={null}>
          <BackupDialog projects={list?.length ?? 0} onClose={() => setBackup(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}

function Feature({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) {
  return (
    <li className="flex items-center gap-1 rounded-full border border-slate-200 bg-surface px-2.5 py-1">
      {icon}
      {children}
    </li>
  );
}

function NewProjectForm({ onCreated }: { readonly onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'analog' | 'plc'>('analog');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      void requestPersistentStorage();
      const p = await projects().create(name || (kind === 'plc' ? t('Nuevo programa PLC') : t('Nuevo circuito')), kind);
      onCreated(p.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('Nombre del nuevo circuito')}
        aria-label={t('Nombre del nuevo circuito')}
        maxLength={200}
        className="min-w-56 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-400"
      />
      <select value={kind} onChange={(e) => setKind(e.target.value === 'plc' ? 'plc' : 'analog')} aria-label={t('Tipo de proyecto')} className="rounded-md border border-slate-300 bg-surface px-2 py-2 text-sm">
        <option value="analog">{t('Circuito (analógico, Arduino, digital)')}</option>
        <option value="plc">{t('Programa de PLC (Ladder, FBD, ST)')}</option>
      </select>
      <button type="submit" disabled={busy} className="btn-primary py-2">
        <FilePlus2 size={16} /> {t('Nuevo proyecto')}
      </button>
    </form>
  );
}

function ImportButton({ onResult }: { readonly onResult: (n: NonNullable<Notice>) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const onFile = async (file: File) => {
    const outcome = await projects().importText(await file.text());
    if (!outcome.ok) {
      await onResult({ kind: 'error', lines: [t('No se pudo importar "{0}":', { 0: file.name }), ...outcome.errors.slice(0, 8).map((e) => (e.path ? `${e.message} (${e.path})` : e.message))] });
      return;
    }
    const lines = [t('Importado "{0}".', { 0: outcome.project.name })];
    if (outcome.renamed) lines.push(t('Ya tenías un proyecto con el mismo identificador: se importó como copia.'));
    lines.push(...outcome.warnings.map((w) => w.message));
    await onResult({ kind: 'ok', lines });
  };
  return (
    <div>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void onFile(file);
        }}
        data-testid="import-input"
      />
      <button type="button" onClick={() => input.current?.click()} className="btn-ghost px-2">
        <Upload size={16} /> {t('Importar archivo .elab.json')}
      </button>
    </div>
  );
}

function NoticeBox({ notice, onClose }: { readonly notice: NonNullable<Notice>; readonly onClose: () => void }) {
  const Box = notice.kind === 'error' ? 'div' : 'output';
  const style = notice.kind === 'ok' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-red-300 bg-red-50 text-red-900';
  return (
    <Box role={notice.kind === 'error' ? 'alert' : undefined} className={`flex animate-pop-in items-start justify-between gap-3 rounded-lg border p-3 text-sm ${style}`}>
      <ul className="space-y-0.5">
        {notice.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      <button type="button" onClick={onClose} className="text-xs underline">
        {t('Cerrar')}
      </button>
    </Box>
  );
}

function ProjectRow({ project, run }: { readonly project: ProjectSummary; readonly run: (fn: () => Promise<void>) => Promise<void> }) {
  const [mode, setMode] = useState<'view' | 'rename' | 'confirm-delete'>('view');
  const renameInput = useRef<HTMLInputElement>(null);
  // Al pasar a renombrar, el cursor va directo al campo del nombre.
  useEffect(() => {
    if (mode === 'rename') renameInput.current?.focus();
  }, [mode]);
  const [name, setName] = useState(project.name);
  const updated = new Date(project.updatedAt).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });

  if (mode === 'rename') {
    return (
      <li className="card p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => projects().rename(project.id, name)).then(() => setMode('view'));
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label={t('Nuevo nombre')} ref={renameInput} maxLength={200} className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" />
          <button type="submit" className="btn-primary py-1">
            {t('Guardar')}
          </button>
          <button type="button" onClick={() => setMode('view')} className="rounded px-3 py-1 text-sm text-slate-600">
            {t('Cancelar')}
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className="card group flex animate-fade-in flex-col gap-3 p-4 hover:border-slate-300 hover:shadow-pop">
      <a href={editorHref(project.id)} className="flex min-w-0 items-start gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${project.kind === 'plc' ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-800'}`}>
          {project.kind === 'plc' ? <Cpu size={20} /> : <CircuitBoard size={20} />}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium text-slate-900 group-hover:text-blue-800">{project.name}</span>
          <span className="block text-xs text-slate-500">
            {project.kind === 'plc' ? t('Programa de PLC') : t('{0} componentes', { 0: project.componentCount })} {t('· modificado')} {updated}
          </span>
        </span>
      </a>
      {mode === 'confirm-delete' ? (
        <span className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-sm">
          <span>{t('¿Eliminar definitivamente?')}</span>
          <button type="button" onClick={() =>
              void run(async () => {
                // Primero se cierra su pestaña, si estaba abierta, para no volver a guardarlo.
                closeTab(project.id);
                await projects().remove(project.id);
              })
            } className="btn bg-red-600 px-2 py-1 text-white hover:bg-red-700">
            {t('Eliminar')}
          </button>
          <button type="button" onClick={() => setMode('view')} className="rounded px-2 py-1 text-slate-600">
            {t('Cancelar')}
          </button>
        </span>
      ) : (
        <span className="flex gap-1 border-t border-slate-100 pt-2">
          <RowButton label={t('Abrir')} onClick={() => navigate(editorHref(project.id))}>
            <FolderOpen size={16} />
          </RowButton>
          <RowButton label={t('Renombrar')} onClick={() => setMode('rename')}>
            <Pencil size={16} />
          </RowButton>
          <RowButton label={t('Duplicar')} onClick={() =>
              void run(async () => {
                await projects().duplicate(project.id);
              })
            }>
            <Copy size={16} />
          </RowButton>
          <RowButton
            label={t('Exportar')}
            onClick={() =>
              void run(async () => {
                const loaded = await projects().load(project.id);
                if (!loaded.ok) throw new Error(loaded.message);
                downloadText(exportFileName(loaded.project.name), await projects().exportText(loaded.project));
              })
            }
          >
            <Download size={16} />
          </RowButton>
          <RowButton label={t('Eliminar')} onClick={() => setMode('confirm-delete')}>
            <Trash2 size={16} />
          </RowButton>
        </span>
      )}
    </li>
  );
}

function RowButton({ label, onClick, children }: { readonly label: string; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="tool-btn">
      {children}
    </button>
  );
}
