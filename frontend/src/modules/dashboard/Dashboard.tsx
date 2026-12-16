import { Copy, Download, FilePlus2, FolderOpen, GraduationCap, Pencil, Trash2, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { EngineSelfTest } from '../../app/EngineSelfTest';
import { useOfflineReady } from '../../app/pwa';
import { academyHref, editorHref, navigate } from '../../app/router';
import { downloadText, exportFileName, projects, requestPersistentStorage, type ProjectSummary } from '../../storage';

type Notice = { readonly kind: 'ok' | 'error'; readonly lines: readonly string[] } | null;

/** Panel principal: proyectos guardados en este navegador. */
export function Dashboard() {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const offlineReady = useOfflineReady();

  const refresh = useCallback(async () => {
    try {
      setList(await projects().list());
    } catch (e) {
      setList([]);
      setNotice({ kind: 'error', lines: [`No se puede leer el almacenamiento local: ${e instanceof Error ? e.message : String(e)}`] });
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

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      setNotice({ kind: 'error', lines: [e instanceof Error ? e.message : String(e)] });
    }
    await refresh();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Electronics Lab</h1>
          <p className="text-sm text-slate-600">Tus proyectos se guardan solo en este navegador. Exporta un archivo para llevarlos a otro equipo.</p>
        </div>
        {offlineReady ? <span className="rounded bg-emerald-50 px-2 py-1 text-xs text-emerald-800">Disponible sin conexión</span> : null}
      </header>

      <a href={academyHref} className="flex items-center gap-3 rounded border border-blue-200 bg-blue-50 p-3 hover:border-blue-400">
        <GraduationCap size={28} className="shrink-0 text-blue-700" />
        <span>
          <span className="block font-semibold text-slate-900">Academia</span>
          <span className="block text-sm text-slate-600">Tutoriales de principiante a avanzado con el circuito listo para abrir, ejercicios corregidos por el simulador y evaluación.</span>
        </span>
      </a>

      <NewProjectForm onCreated={(id) => navigate(editorHref(id))} />
      <ImportButton
        onResult={async (n) => {
          setNotice(n);
          await refresh();
        }}
      />
      {notice ? <NoticeBox notice={notice} onClose={() => setNotice(null)} /> : null}

      <section aria-label="Mis proyectos" className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-800">Mis proyectos</h2>
        {list === null ? <p className="text-sm text-slate-500">Cargando…</p> : null}
        {list?.length === 0 ? <p className="text-sm text-slate-500">Todavía no hay proyectos. Crea uno o importa un archivo .elab.json.</p> : null}
        <ul className="divide-y divide-slate-200 rounded border border-slate-200 bg-white">
          {list?.map((p) => (
            <ProjectRow key={p.id} project={p} run={run} />
          ))}
        </ul>
      </section>

      <details className="rounded border border-slate-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Diagnóstico del motor de simulación</summary>
        <div className="mt-3">
          <EngineSelfTest />
        </div>
      </details>

      <footer className="text-xs text-slate-500">
        Software libre con licencia MIT.{' '}
        {import.meta.env.PROD ? (
          <a href={`${import.meta.env.BASE_URL}third-party-licenses.txt`} className="underline">
            Licencias de terceros
          </a>
        ) : null}
      </footer>
    </div>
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
      const p = await projects().create(name || (kind === 'plc' ? 'Nuevo programa PLC' : 'Nuevo circuito'), kind);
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
        placeholder="Nombre del nuevo circuito"
        aria-label="Nombre del nuevo circuito"
        maxLength={200}
        className="min-w-64 flex-1 rounded border border-slate-300 px-3 py-2 text-sm"
      />
      <select value={kind} onChange={(e) => setKind(e.target.value === 'plc' ? 'plc' : 'analog')} aria-label="Tipo de proyecto" className="rounded border border-slate-300 bg-white px-2 py-2 text-sm">
        <option value="analog">Circuito (analógico, Arduino, digital)</option>
        <option value="plc">Programa de PLC (Ladder, FBD, ST)</option>
      </select>
      <button type="submit" disabled={busy} className="flex items-center gap-2 rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
        <FilePlus2 size={16} /> Nuevo proyecto
      </button>
    </form>
  );
}

function ImportButton({ onResult }: { readonly onResult: (n: Notice) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const onFile = async (file: File) => {
    const outcome = await projects().importText(await file.text());
    if (!outcome.ok) {
      await onResult({ kind: 'error', lines: [`No se pudo importar "${file.name}":`, ...outcome.errors.slice(0, 8).map((e) => (e.path ? `${e.message} (${e.path})` : e.message))] });
      return;
    }
    const lines = [`Importado "${outcome.project.name}".`];
    if (outcome.renamed) lines.push('Ya tenías un proyecto con el mismo identificador: se importó como copia.');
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
      <button type="button" onClick={() => input.current?.click()} className="flex items-center gap-2 rounded border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
        <Upload size={16} /> Importar archivo .elab.json
      </button>
    </div>
  );
}

function NoticeBox({ notice, onClose }: { readonly notice: NonNullable<Notice>; readonly onClose: () => void }) {
  const style = notice.kind === 'ok' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-red-300 bg-red-50 text-red-900';
  return (
    <div role={notice.kind === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded border p-3 text-sm ${style}`}>
      <ul className="space-y-0.5">
        {notice.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      <button type="button" onClick={onClose} className="text-xs underline">
        Cerrar
      </button>
    </div>
  );
}

function ProjectRow({ project, run }: { readonly project: ProjectSummary; readonly run: (fn: () => Promise<void>) => Promise<void> }) {
  const [mode, setMode] = useState<'view' | 'rename' | 'confirm-delete'>('view');
  const [name, setName] = useState(project.name);
  const updated = new Date(project.updatedAt).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });

  if (mode === 'rename') {
    return (
      <li className="p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => projects().rename(project.id, name)).then(() => setMode('view'));
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nuevo nombre" maxLength={200} autoFocus className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm" />
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white">
            Guardar
          </button>
          <button type="button" onClick={() => setMode('view')} className="rounded px-3 py-1 text-sm text-slate-600">
            Cancelar
          </button>
        </form>
      </li>
    );
  }

  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      <a href={editorHref(project.id)} className="min-w-0 flex-1">
        <span className="block truncate font-medium text-slate-900">{project.name}</span>
        <span className="text-xs text-slate-500">
          {project.kind === 'plc' ? 'Programa de PLC' : `${project.componentCount} componentes`} · modificado {updated}
        </span>
      </a>
      {mode === 'confirm-delete' ? (
        <span className="flex items-center gap-2 text-sm">
          ¿Eliminar definitivamente?
          <button type="button" onClick={() => void run(() => projects().remove(project.id))} className="rounded bg-red-600 px-2 py-1 text-white">
            Eliminar
          </button>
          <button type="button" onClick={() => setMode('view')} className="rounded px-2 py-1 text-slate-600">
            Cancelar
          </button>
        </span>
      ) : (
        <span className="flex gap-1">
          <RowButton label="Abrir" onClick={() => navigate(editorHref(project.id))}>
            <FolderOpen size={16} />
          </RowButton>
          <RowButton label="Renombrar" onClick={() => setMode('rename')}>
            <Pencil size={16} />
          </RowButton>
          <RowButton label="Duplicar" onClick={() => void run(async () => void (await projects().duplicate(project.id)))}>
            <Copy size={16} />
          </RowButton>
          <RowButton
            label="Exportar"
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
          <RowButton label="Eliminar" onClick={() => setMode('confirm-delete')}>
            <Trash2 size={16} />
          </RowButton>
        </span>
      )}
    </li>
  );
}

function RowButton({ label, onClick, children }: { readonly label: string; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} className="rounded p-1.5 text-slate-600 hover:bg-slate-100">
      {children}
    </button>
  );
}
