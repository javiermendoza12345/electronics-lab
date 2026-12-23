import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Cable,
  CircuitBoard,
  Box,
  Clipboard,
  Copy,
  Factory, FileOutput, FileText,
  GitCompare,
  Layers,
  CopyPlus,
  Group as GroupIcon,
  History,
  Image,
  LayoutGrid,
  Ungroup,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AlignMode } from '../../stores/circuit/arrange';
import { describeChange } from '../../stores/circuit/history-labels';
import { idsOf } from '../../stores/circuit/selection';
import { useEditor, useEditorStore } from './editor-context';
import { useViewMode } from '../../app/view-mode';
import { withArtBounds } from './realistic/RealisticArt';
import { t } from '../../app/i18n';

/**
 * Botón que abre un panel flotante; se cierra al hacer clic fuera o pulsar Esc.
 * `align="right"` lo abre hacia la izquierda, para los botones cercanos al borde derecho.
 */
function Menu({ label, icon, disabled = false, align = 'left', footer, children }: { readonly label: string; readonly icon: ReactNode; readonly disabled?: boolean; readonly align?: 'left' | 'right'; readonly footer?: (close: () => void) => ReactNode; readonly children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={root} className="relative">
      <button type="button" title={label} aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)} className="tool-btn">
        {icon}
      </button>
      {open ? (
        <div className={`card animate-pop-in absolute ${align === 'right' ? 'right-0 whitespace-nowrap' : 'left-0'} top-full z-30 mt-1 min-w-56 p-1 text-sm shadow-lg`}>
          <div role="menu" aria-label={label}>
            {children(() => setOpen(false))}
          </div>
          {footer?.(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({ label, hint, icon, disabled = false, active = false, onClick }: { readonly label: string; readonly hint?: string; readonly icon?: ReactNode; readonly disabled?: boolean; readonly active?: boolean; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent ${active ? 'bg-blue-50 font-semibold text-blue-800' : 'text-slate-700'}`}
    >
      {icon ? <span className="text-slate-500">{icon}</span> : null}
      <span className="flex-1">{label}</span>
      {hint ? <span className="font-mono text-[10px] text-slate-400">{hint}</span> : null}
    </button>
  );
}

const ALIGN: readonly { readonly mode: AlignMode; readonly label: string; readonly icon: ReactNode }[] = [
  { mode: 'left', label: t('Alinear a la izquierda'), icon: <AlignStartVertical size={16} /> },
  { mode: 'hcenter', label: t('Centrar en horizontal'), icon: <AlignCenterVertical size={16} /> },
  { mode: 'right', label: t('Alinear a la derecha'), icon: <AlignEndVertical size={16} /> },
  { mode: 'top', label: t('Alinear arriba'), icon: <AlignStartHorizontal size={16} /> },
  { mode: 'vcenter', label: t('Centrar en vertical'), icon: <AlignCenterHorizontal size={16} /> },
  { mode: 'bottom', label: t('Alinear abajo'), icon: <AlignEndHorizontal size={16} /> },
  { mode: 'hspread', label: t('Repartir en horizontal'), icon: <AlignHorizontalSpaceAround size={16} /> },
  { mode: 'vspread', label: t('Repartir en vertical'), icon: <AlignVerticalSpaceAround size={16} /> },
];

/** Copiar, pegar y duplicar. */
export function ClipboardButtons({ button }: { readonly button: (label: string, disabled: boolean, onClick: () => void, icon: ReactNode) => ReactNode }) {
  const store = useEditorStore();
  const hasSelection = useEditor((s) => s.selection.size > 0);
  const canPaste = useEditor((s) => s.clipboard !== null);
  const s = store.getState();
  return (
    <>
      {button(t('Copiar (Ctrl+C)'), !hasSelection, s.copy, <Copy size={18} />)}
      {button(t('Pegar (Ctrl+V)'), !canPaste, s.paste, <Clipboard size={18} />)}
      {button(t('Duplicar (Ctrl+D)'), !hasSelection, s.duplicate, <CopyPlus size={18} />)}
    </>
  );
}

/** Alinear, repartir, agrupar y desagrupar los componentes seleccionados. */
export function ArrangeMenu() {
  const store = useEditorStore();
  const count = useEditor((s) => idsOf(s.selection, 'c').size);
  const grouped = useEditor((s) => {
    const ids = idsOf(s.selection, 'c');
    return s.history.present.components.some((c) => ids.has(c.id) && c.group !== undefined);
  });
  const view = useViewMode();
  const s = store.getState();
  return (
    <Menu label={t('Organizar')} icon={<LayoutGrid size={18} />} disabled={count === 0}>
      {(close) => (
        <>
          {ALIGN.map((a) => (
            <MenuItem
              key={a.mode}
              label={a.label}
              icon={a.icon}
              disabled={count < (a.mode.endsWith('spread') ? 3 : 2)}
              onClick={() => {
                // En la vista realista se mide el dibujo, que ocupa más que el símbolo.
                s.align(a.mode, view === 'realistic' ? { measure: withArtBounds } : undefined);
                close();
              }}
            />
          ))}
          <hr className="my-1 border-slate-200" />
          <MenuItem
            label={t('Agrupar')}
            hint={t('Ctrl+G')}
            icon={<GroupIcon size={16} />}
            disabled={count < 2}
            onClick={() => {
              s.group();
              close();
            }}
          />
          <MenuItem
            label={t('Desagrupar')}
            hint={t('Ctrl+Mayús+G')}
            icon={<Ungroup size={16} />}
            disabled={!grouped}
            onClick={() => {
              s.ungroup();
              close();
            }}
          />
        </>
      )}
    </Menu>
  );
}

/** Historial de cambios: cada paso se describe y se puede volver a cualquiera de ellos. */
export function HistoryMenu({ onVersions }: { readonly onVersions: () => void }) {
  const store = useEditorStore();
  const history = useEditor((s) => s.history);
  const states = [...history.past, history.present, ...history.future];
  const current = history.past.length;
  // Del más reciente al más antiguo, como en los editores gráficos (solo con el menú abierto).
  const rows = () => states.map((c, i) => ({ i, label: i === 0 ? t('Estado inicial') : describeChange(states[i - 1] ?? c, c) })).reverse();
  return (
    <Menu
      label={t('Historial de cambios')}
      icon={<History size={18} />}
      footer={(close) => (
        <button
          type="button"
          onClick={() => {
            onVersions();
            close();
          }}
          className="mt-1 flex w-full items-center gap-2 border-t border-slate-200 px-2 py-1.5 text-left text-blue-800 hover:bg-slate-100"
        >
          <GitCompare size={15} /> {t('Versiones del proyecto…')}
        </button>
      )}
    >
      {(close) => (
        <div className="max-h-80 overflow-y-auto" data-history>
          {rows().map((r) => (
            <MenuItem
              key={r.i}
              label={r.label}
              active={r.i === current}
              {...(r.i > current ? { hint: t('deshecho') } : {})}
              onClick={() => {
                store.getState().jumpHistory(r.i - current);
                close();
              }}
            />
          ))}
        </div>
      )}
    </Menu>
  );
}

/** Llevar el circuito a la mesa: guía de montaje en protoboard, hojas para calcar, Gerber para fabricar, vista 3D, proyecto de KiCad o la ventana de diseño. */
export type PcbExport = 'pdf' | 'gerber' | '3d' | 'kicad' | 'studio' | 'breadboard';

/**
 * Guardar el esquema como imagen o como diseño de placa para fabricarla.
 * No se llama «Exportar» para no confundirse con el proyecto.
 */
export function ImageMenu({ onPng, onSvg, onReport, onPcb }: { readonly onPng: () => void; readonly onSvg: () => void; readonly onReport: () => void; readonly onPcb: (kind: PcbExport) => void }) {
  return (
    <Menu label={t('Guardar imagen')} icon={<Image size={18} />} align="right">
      {(close) => (
        <>
          <MenuItem
            label={t('Imagen PNG (vista actual)')}
            onClick={() => {
              onPng();
              close();
            }}
          />
          <MenuItem
            label={t('Dibujo SVG (esquema)')}
            onClick={() => {
              onSvg();
              close();
            }}
          />
          <MenuItem
            label={t('Montar en protoboard, cable por cable')}
            icon={<Cable size={16} />}
            onClick={() => {
              onPcb('breadboard');
              close();
            }}
          />
          <MenuItem
            label={t('Informe de práctica (PDF)')}
            icon={<FileText size={16} />}
            onClick={() => {
              onReport();
              close();
            }}
          />
          <MenuItem
            label={t('Diseñar la placa: dos caras, reglas y materiales')}
            icon={<Layers size={16} />}
            onClick={() => {
              onPcb('studio');
              close();
            }}
          />
          <MenuItem
            label={t('Placa para calcar (PDF a tamaño real)')}
            icon={<CircuitBoard size={16} />}
            onClick={() => {
              onPcb('pdf');
              close();
            }}
          />
          <MenuItem
            label={t('Placa para fabricar (Gerber en ZIP)')}
            icon={<Factory size={16} />}
            onClick={() => {
              onPcb('gerber');
              close();
            }}
          />
          <MenuItem
            label={t('Ver la placa montada en 3D')}
            icon={<Box size={16} />}
            onClick={() => {
              onPcb('3d');
              close();
            }}
          />
          <MenuItem
            label={t('Proyecto de KiCad (esquema y placa en ZIP)')}
            icon={<FileOutput size={16} />}
            onClick={() => {
              onPcb('kicad');
              close();
            }}
          />
        </>
      )}
    </Menu>
  );
}
