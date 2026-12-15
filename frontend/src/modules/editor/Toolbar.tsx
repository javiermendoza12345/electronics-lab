import {
  ArrowLeft,
  Download,
  FlipHorizontal2,
  Maximize,
  MousePointer2,
  Redo2,
  RotateCw,
  Spline,
  Tag,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { resolveType } from '../../app/catalog';
import { dashboardHref } from '../../app/router';
import { circuitBounds } from '../../stores/circuit/geometry';
import { canRedo, canUndo } from '../../stores/circuit/history';
import { fitViewport, type Tool } from '../../stores/editor-store';
import { GRID_PX, clampScale, zoomAround } from './CircuitCanvas';
import { useEditor, useEditorStore } from './editor-context';
import type { SaveStatus } from './useAutosave';

export function Toolbar({ status, onExport }: { readonly status: SaveStatus; readonly onExport: () => void }) {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  const hasSelection = useEditor((s) => s.selection.size > 0);
  const undoable = useEditor((s) => canUndo(s.history));
  const redoable = useEditor((s) => canRedo(s.history));
  const s = store.getState();

  const zoom = (factor: number) => {
    const { viewport, viewSize } = store.getState();
    s.setViewport(zoomAround(viewport, { x: viewSize.width / 2, y: viewSize.height / 2 }, clampScale(viewport.scale * factor)));
  };
  const fit = () => {
    const st = store.getState();
    st.setViewport(fitViewport(st.history.present, st.viewSize, GRID_PX, (c) => circuitBounds(c, resolveType)));
  };
  const toolButton = (t: Tool, label: string, icon: ReactNode) => (
    <ToolButton label={label} active={tool.kind === t.kind} onClick={() => s.setTool(t)}>
      {icon}
    </ToolButton>
  );

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-2">
      <a href={dashboardHref} className="flex items-center gap-1 rounded px-2 py-1 text-sm text-slate-700 hover:bg-slate-100" title="Volver a mis proyectos">
        <ArrowLeft size={16} /> Proyectos
      </a>
      <ProjectName />
      <Divider />
      {toolButton({ kind: 'select' }, 'Seleccionar (V)', <MousePointer2 size={18} />)}
      {toolButton({ kind: 'wire' }, 'Cable (W)', <Spline size={18} />)}
      {toolButton({ kind: 'label' }, 'Etiqueta de red (L)', <Tag size={18} />)}
      <Divider />
      <ToolButton label="Girar (R)" disabled={!hasSelection} onClick={s.rotate}>
        <RotateCw size={18} />
      </ToolButton>
      <ToolButton label="Reflejar (F)" disabled={!hasSelection} onClick={s.flip}>
        <FlipHorizontal2 size={18} />
      </ToolButton>
      <ToolButton label="Eliminar (Supr)" disabled={!hasSelection} onClick={s.deleteSelection}>
        <Trash2 size={18} />
      </ToolButton>
      <Divider />
      <ToolButton label="Deshacer (Ctrl+Z)" disabled={!undoable} onClick={s.undo}>
        <Undo2 size={18} />
      </ToolButton>
      <ToolButton label="Rehacer (Ctrl+Y)" disabled={!redoable} onClick={s.redo}>
        <Redo2 size={18} />
      </ToolButton>
      <Divider />
      <ToolButton label="Alejar" onClick={() => zoom(1 / 1.25)}>
        <ZoomOut size={18} />
      </ToolButton>
      <ToolButton label="Acercar" onClick={() => zoom(1.25)}>
        <ZoomIn size={18} />
      </ToolButton>
      <ToolButton label="Encuadrar todo" onClick={fit}>
        <Maximize size={18} />
      </ToolButton>
      <div className="flex-1" />
      <SaveIndicator status={status} />
      <button type="button" onClick={onExport} className="flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-sm text-slate-700 hover:bg-slate-100">
        <Download size={16} /> Exportar
      </button>
    </header>
  );
}

function ProjectName() {
  const name = useEditor((s) => s.project.name);
  const rename = useEditor((s) => s.renameProject);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) rename(draft);
    setDraft(null);
  };
  return (
    <input
      aria-label="Nombre del proyecto"
      value={draft ?? name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      maxLength={200}
      className="w-56 rounded border border-transparent px-2 py-1 text-sm font-semibold text-slate-800 hover:border-slate-300 focus:border-slate-400"
    />
  );
}

function SaveIndicator({ status }: { readonly status: SaveStatus }) {
  const text = {
    saved: 'Guardado en este navegador',
    pending: 'Cambios sin guardar…',
    saving: 'Guardando…',
    error: 'Error al guardar',
  }[status.state];
  return (
    <span role="status" title={status.state === 'error' ? status.message : undefined} className={`mr-2 text-xs ${status.state === 'error' ? 'font-semibold text-red-700' : 'text-slate-500'}`}>
      {text}
    </span>
  );
}

function Divider() {
  return <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden="true" />;
}

function ToolButton({ label, active = false, disabled = false, onClick, children }: { readonly label: string; readonly active?: boolean; readonly disabled?: boolean; readonly onClick: () => void; readonly children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`rounded p-1.5 ${active ? 'bg-blue-100 text-blue-700' : 'text-slate-700 hover:bg-slate-100'} disabled:cursor-not-allowed disabled:opacity-35`}
    >
      {children}
    </button>
  );
}
