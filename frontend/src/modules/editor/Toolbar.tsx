import {
  ArrowLeft,
  Box,
  CircuitBoard,
  Download,
  FlipHorizontal2,
  Focus,
  Maximize,
  MousePointer2,
  Redo2,
  RotateCw,
  Search,
  Spline,
  Tag,
  Trash2,
  WandSparkles,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { resolveType } from '../../app/catalog';
import { toggleFocusMode, usePanelLayout } from '../../app/panel-layout';
import { dashboardHref } from '../../app/router';
import { BrandMark } from '../../components/BrandMark';
import { ThemeToggle } from '../../components/ThemeToggle';
import { LanguageToggle } from '../../components/LanguageToggle';
import { setViewMode, useViewMode, type ViewMode } from '../../app/view-mode';
import { circuitBounds } from '../../stores/circuit/geometry';
import { canRedo, canUndo } from '../../stores/circuit/history';
import { fitViewport, type Tool } from '../../stores/editor-store';
import { GRID_PX, clampScale, zoomAround } from './CircuitCanvas';
import { useEditor, useEditorStore } from './editor-context';
import { ShareButton } from './ShareButton';
import { ArrangeMenu, ClipboardButtons, HistoryMenu, ImageMenu, type PcbExport } from './ToolbarMenus';
import type { SaveStatus } from './useAutosave';
import { t } from '../../app/i18n';

export function Toolbar({ status, onExport, onShareLink, onPng, onSvg, onPcb, onPalette, onAssistant, onVersions, onCollaborate, onPublish }: { /** Asistente; null durante un examen sin ayudas. */ readonly onAssistant: (() => void) | null; readonly onVersions: () => void; readonly onCollaborate: () => void; readonly onPublish: () => void; readonly onPalette: () => void; readonly status: SaveStatus; readonly onExport: () => void; readonly onShareLink: () => Promise<string>; readonly onPng: () => void; readonly onSvg: () => void; readonly onPcb: (kind: PcbExport) => void }) {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  const hasSelection = useEditor((s) => s.selection.size > 0);
  const undoable = useEditor((s) => canUndo(s.history));
  const redoable = useEditor((s) => canRedo(s.history));
  const s = store.getState();
  const panels = usePanelLayout();
  const focused = panels.library && panels.simulation && panels.sidebar;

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
    <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-1 gap-y-1 border-b border-slate-200 bg-surface px-2 py-1.5 shadow-panel">
      <a href={dashboardHref} className="group flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-sm text-slate-700 hover:bg-slate-100" title={t('Volver a mis proyectos')}>
        <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-0.5" />
        <BrandMark size={22} />
        <span className="sr-only 2xl:not-sr-only">{t('Proyectos')}</span>
      </a>
      <ProjectName />
      <Divider />
      <Group>
      {toolButton({ kind: 'select' }, t('Seleccionar (V)'), <MousePointer2 size={18} />)}
      {toolButton({ kind: 'wire' }, t('Cable (W)'), <Spline size={18} />)}
      {toolButton({ kind: 'label' }, t('Etiqueta de red (L)'), <Tag size={18} />)}
      </Group>
      <Group>
      <ToolButton label={t('Girar (R)')} disabled={!hasSelection} onClick={s.rotate}>
        <RotateCw size={18} />
      </ToolButton>
      <ToolButton label={t('Reflejar (F)')} disabled={!hasSelection} onClick={s.flip}>
        <FlipHorizontal2 size={18} />
      </ToolButton>
      <ToolButton label={t('Eliminar (Supr)')} disabled={!hasSelection} onClick={s.deleteSelection}>
        <Trash2 size={18} />
      </ToolButton>
      </Group>
      <Group>
      <ClipboardButtons
        button={(label, disabled, onClick, icon) => (
          <ToolButton key={label} label={label} disabled={disabled} onClick={onClick}>
            {icon}
          </ToolButton>
        )}
      />
      <ArrangeMenu />
      </Group>
      <Group>
      <ToolButton label={t('Deshacer (Ctrl+Z)')} disabled={!undoable} onClick={s.undo}>
        <Undo2 size={18} />
      </ToolButton>
      <ToolButton label={t('Rehacer (Ctrl+Y)')} disabled={!redoable} onClick={s.redo}>
        <Redo2 size={18} />
      </ToolButton>
      <HistoryMenu onVersions={onVersions} />
      </Group>
      <Group>
      <ToolButton label={t('Alejar')} onClick={() => zoom(1 / 1.25)}>
        <ZoomOut size={18} />
      </ToolButton>
      <ToolButton label={t('Acercar')} onClick={() => zoom(1.25)}>
        <ZoomIn size={18} />
      </ToolButton>
      <ToolButton label={t('Encuadrar todo')} onClick={fit}>
        <Maximize size={18} />
      </ToolButton>
      <ToolButton label={t('Modo foco: ocultar paneles (Ctrl+Mayús+F)')} active={focused} onClick={toggleFocusMode}>
        <Focus size={18} />
      </ToolButton>
      </Group>
      <ToolButton label={t('Buscar en el circuito y comandos (Ctrl+K)')} onClick={onPalette}>
        <Search size={18} />
      </ToolButton>
      <ToolButton label={onAssistant ? t('Armar un circuito desde una descripción') : t('El asistente está desactivado durante el examen')} disabled={onAssistant === null} onClick={() => onAssistant?.()}>
        <WandSparkles size={18} />
      </ToolButton>
      <ViewToggle />
      {/* Un solo bloque a la derecha: si no cabe en la fila, baja entero y sigue alineado a la derecha. */}
      <div className="ml-auto flex shrink-0 items-center gap-1">
      <SaveIndicator status={status} />
      <LanguageToggle />
      <ThemeToggle />
      <ImageMenu onPng={onPng} onSvg={onSvg} onPcb={onPcb} />
      <ShareButton makeLink={onShareLink} onCollaborate={onCollaborate} onPublish={onPublish} />
      <button type="button" onClick={onExport} title={t('Exportar')} className="btn-secondary ml-1 shrink-0 whitespace-nowrap px-2.5 py-1">
        <Download size={16} /> <span className="sr-only xl:not-sr-only">{t('Exportar')}</span>
      </button>
      </div>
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
      aria-label={t('Nombre del proyecto')}
      value={draft ?? name}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      maxLength={200}
      className="w-36 min-w-0 truncate rounded-md border xl:w-40 2xl:w-56 border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-slate-800 hover:border-slate-300 focus:border-slate-400 focus:bg-surface"
    />
  );
}

function SaveIndicator({ status }: { readonly status: SaveStatus }) {
  const dot = { saved: 'bg-emerald-500', pending: 'bg-amber-500', saving: 'animate-pulse bg-blue-500', error: 'bg-red-500', conflict: 'bg-red-500' }[status.state];
  const bad = status.state === 'error' || status.state === 'conflict';
  return (
    <output title={status.state === 'error' ? status.message : saveText(status)} className={`mr-1 flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs ${bad ? 'font-semibold text-red-800' : 'text-slate-500'}`}>
      <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {/* Con poco ancho queda solo el punto de color (y el texto como título y para lectores de pantalla). */}
      <span className={bad ? undefined : 'sr-only 2xl:not-sr-only'}>{saveText(status)}</span>
    </output>
  );
}

/** Texto del estado de guardado (también lo usa el editor de PLC). */
export function saveText(status: SaveStatus): string {
  switch (status.state) {
    case 'saved':
      return t('Guardado en este navegador');
    case 'pending':
      return t('Cambios sin guardar…');
    case 'saving':
      return 'Guardando…';
    case 'error':
      return t('Error al guardar');
    case 'conflict':
      return t('Guardado en pausa');
  }
}

function Divider() {
  return <span className="mx-1 h-6 w-px shrink-0 bg-slate-200" aria-hidden="true" />;
}

/** Grupo de botones de la barra, como en las barras de KiCad: un bloque por función. */
function Group({ children }: { readonly children: ReactNode }) {
  return <div className="mx-0.5 flex shrink-0 items-center gap-0.5 rounded-lg bg-slate-50 p-0.5">{children}</div>;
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
      className="tool-btn"
    >
      {children}
    </button>
  );
}

/** Esquema normalizado o piezas con su aspecto real, como en los simuladores de escritorio. */
function ViewToggle() {
  const mode = useViewMode();
  const option = (value: ViewMode, label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-pressed={mode === value}
      aria-label={label}
      title={label}
      onClick={() => setViewMode(value)}
      className="tool-btn gap-1 px-2 text-xs font-medium"
    >
      {icon}
      <span className="hidden lg:inline">{value === 'realistic' ? t('Realista') : t('Esquema')}</span>
    </button>
  );
  return (
    <Group>
      {option('schematic', t('Vista de esquema'), <CircuitBoard size={16} />)}
      {option('realistic', t('Vista realista'), <Box size={16} />)}
    </Group>
  );
}
