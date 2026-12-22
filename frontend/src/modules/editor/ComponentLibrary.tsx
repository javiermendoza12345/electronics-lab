import { CATEGORY_LABELS } from '@elab/catalog';
import type { ComponentCategory, ComponentDefinition } from '@elab/component-sdk';
import { Boxes, ChevronDown, FileUp, Layers, PanelLeftClose, PanelLeftOpen, Pencil, Pin, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { allTypes, catalog } from '../../app/catalog';
import { isUserType } from '@elab/catalog';
import type { LibraryPart } from '@elab/schema';
import { usePartsVersion, userPart } from '../../app/user-parts';
import { myParts } from '../../storage';
import { PartEditor, blankPart } from './parts/PartEditor';
import { SpiceImportDialog } from './parts/SpiceImportDialog';
import { BlockDialog } from './parts/BlockDialog';
import { extractFragment } from '../../stores/circuit/operations';
import type { Circuit } from '@elab/schema';
import { useEditorStore } from './editor-context';
import { closeFlyout, togglePanelLayout, useFlyout, usePanelLayout } from '../../app/panel-layout';
import { useViewMode } from '../../app/view-mode';
import { SymbolIcon } from '../../components/SymbolIcon';
import { LIBRARY_MIME } from './CircuitCanvas';
import { CollapsedRail, FloatingPanel, PanelButton, PanelResizer } from './PanelToggle';
import { usePanelSize } from '../../app/panel-sizes';
import { useEditor } from './editor-context';
import { ICON_PX, useRealisticIcons } from './realistic/palette-icons';
import { t } from '../../app/i18n';

const CATALOG_DEFS = catalog.list();

/** Biblioteca: clic para colocar con el ratón, o arrastrar al lienzo. Se contrae con Ctrl+B y entonces se abre sobre el lienzo. */
export function ComponentLibrary() {
  const collapsed = usePanelLayout().library;
  const open = useFlyout() === 'library';
  if (!collapsed) return <Library />;
  return (
    <>
      <CollapsedRail panel="library" name={t('Mostrar componentes')} title={t('Abrir los componentes sobre el lienzo (Ctrl+B los deja fijos)')} label={t('Componentes')} icon={<PanelLeftOpen size={16} />} />
      {open ? (
        <FloatingPanel side="left">
          <Library floating />
        </FloatingPanel>
      ) : null}
    </>
  );
}

function Library({ floating = false }: { /** Abierta sobre el lienzo: se cierra al elegir una pieza. */ readonly floating?: boolean }) {
  const width = usePanelSize('library');
  // Quitar del DOM el origen de un arrastre lo cancela: se esconde y se cierra al soltar.
  const [dragging, setDragging] = useState(false);
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const realistic = useViewMode() === 'realistic';
  const icons = useRealisticIcons(CATALOG_DEFS);
  const partsVersion = usePartsVersion();
  const store = useEditorStore();
  const [dialog, setDialog] = useState<{ kind: 'import' } | { kind: 'block'; fragment: Circuit } | { kind: 'edit'; part: LibraryPart; saved: boolean } | null>(null);
  const editPart = async (typeId: string) => {
    const part = userPart(typeId);
    if (part) setDialog({ kind: 'edit', part, saved: await myParts.has(typeId) });
  };
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<ComponentCategory>>(new Set());
  const toggle = (c: ComponentCategory) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(c)) next.add(c);
      return next;
    });

  const groups = useMemo(() => {
    const q = normalize(query);
    const byCategory = new Map<ComponentCategory, ComponentDefinition[]>();
    for (const def of allTypes()) {
      if (q && !normalize(`${def.name} ${def.typeId} ${def.refPrefix}`).includes(q)) continue;
      const list = byCategory.get(def.category) ?? [];
      list.push(def);
      byCategory.set(def.category, list);
    }
    // «Mis piezas» se muestra siempre (sin búsqueda): de ahí se crean e importan piezas.
    if (!q && !byCategory.has('custom')) byCategory.set('custom', []);
    return [...byCategory.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, partsVersion]);
  const found = groups.reduce((n, [, defs]) => n + defs.length, 0);

  return (
    <aside
      style={width === null ? undefined : { width }}
      className={`relative flex h-full w-52 shrink-0 flex-col border-r border-slate-200 bg-slate-50 2xl:w-60 ${dragging ? 'pointer-events-none opacity-0' : ''}`}
      aria-label={t('Biblioteca de componentes')}
    >
      <PanelResizer panel="library" label={t('Cambiar el ancho de la biblioteca')} />
      <div className="space-y-1.5 border-b border-slate-200 bg-surface p-2">
        <h2 className="panel-title justify-between px-1">
          <span className="flex items-center gap-1.5">
            <Layers size={13} /> {t('Componentes')}
          </span>
          <span className="flex items-center gap-1 font-normal normal-case tracking-normal">
            {found}
            {floating ? (
              <PanelButton label={t('Dejar fijo el panel (Ctrl+B)')} expanded onClick={() => togglePanelLayout('library')}>
                <Pin size={14} />
              </PanelButton>
            ) : (
              <PanelButton label={t('Ocultar componentes (Ctrl+B)')} expanded onClick={() => togglePanelLayout('library')}>
                <PanelLeftClose size={14} />
              </PanelButton>
            )}
          </span>
        </h2>
        <label className="relative block">
          <Search size={14} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Buscar componente…')}
            aria-label={t('Buscar componente')}
            className="w-full rounded-md border border-slate-300 py-1.5 pr-2 pl-7 text-sm placeholder:text-slate-400"
          />
        </label>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {groups.length === 0 ? <p className="p-2 text-sm text-slate-500">{t('Sin resultados.')}</p> : null}
        {groups.map(([category, defs]) => (
          <section key={category} className="mb-2">
            <h3>
              <button
                type="button"
                onClick={() => toggle(category)}
                aria-expanded={query !== '' || !collapsed.has(category)}
                className="panel-title mb-1 w-full justify-between rounded px-1 py-1 hover:bg-slate-100 hover:text-slate-700"
              >
                {t(CATEGORY_LABELS[category])}
                <span className="flex items-center gap-1 font-normal tracking-normal normal-case">
                  {defs.length}
                  <ChevronDown size={13} className={`transition-transform ${query === '' && collapsed.has(category) ? '-rotate-90' : ''}`} />
                </span>
              </button>
            </h3>
            {category === 'custom' && !(query === '' && collapsed.has(category)) ? (
              <div className="mb-1 grid grid-cols-1 gap-1">
                <button type="button" className="btn-secondary justify-center px-1 py-1 text-[11px]" onClick={() => setDialog({ kind: 'edit', part: blankPart(), saved: false })}>
                  <Plus size={13} /> {t('Nueva pieza')}
                </button>
                <button
                  type="button"
                  className="btn-secondary justify-center px-1 py-1 text-[11px]"
                  title={t('Selecciona un circuito con «Puertos de bloque» y guárdalo como una sola pieza')}
                  onClick={() => {
                    const st = store.getState();
                    setDialog({ kind: 'block', fragment: extractFragment(st.history.present, st.selection) });
                  }}
                >
                  <Boxes size={13} /> {t('Crear bloque con la selección')}
                </button>
                <button type="button" className="btn-secondary justify-center px-1 py-1 text-[11px]" onClick={() => setDialog({ kind: 'import' })} title={t('Importar modelos SPICE de fabricante (.lib, .mod)')}>
                  <FileUp size={13} /> {t('Importar modelo SPICE')}
                </button>
              </div>
            ) : null}
            {category === 'custom' && defs.length === 0 && !(query === '' && collapsed.has(category)) ? (
              <p className="px-1 text-[11px] text-slate-500">{t('Dibuja tus propias piezas o importa los modelos SPICE de un fabricante.')}</p>
            ) : null}
            {query === '' && collapsed.has(category) ? null : (
            <ul className="grid animate-fade-in grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1">
              {defs.map((def) => {
                const active = tool.kind === 'place' && tool.typeId === def.typeId;
                return (
                  <li key={def.typeId} className="relative">
                    {isUserType(def.typeId) ? (
                      <button
                        type="button"
                        aria-label={t('Editar pieza {0}', { 0: def.name })}
                        title={t('Editar la pieza')}
                        onClick={() => void editPart(def.typeId)}
                        className="absolute top-0.5 right-0.5 z-10 rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        <Pencil size={11} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(LIBRARY_MIME, def.typeId);
                        e.dataTransfer.effectAllowed = 'copy';
                        if (floating) requestAnimationFrame(() => setDragging(true));
                      }}
                      onDragEnd={floating ? closeFlyout : undefined}
                      onClick={() => {
                        setTool(active ? { kind: 'select' } : { kind: 'place', typeId: def.typeId });
                        if (floating) closeFlyout();
                      }}
                      title={`${def.name}: ${def.docs.description}\n${t('Clic y clic en el lienzo para colocar (Mayús para varios), o arrastra.')}`}
                      aria-pressed={active}
                      data-tour={def.typeId}
                      className={`flex w-full cursor-grab flex-col items-center gap-0.5 rounded-md border px-1 py-1.5 text-center text-[11px] leading-tight transition-[color,border-color,box-shadow,transform] active:cursor-grabbing ${
                        active ? 'border-blue-500 bg-blue-50 text-blue-800 shadow-panel' : 'border-slate-200 bg-surface text-slate-700 hover:-translate-y-px hover:border-slate-400 hover:shadow-panel'
                      }`}
                    >
                      <span className="flex h-11 items-center justify-center">
                        {realistic && icons.has(def.typeId) ? (
                          <img src={icons.get(def.typeId)} width={ICON_PX} height={ICON_PX} alt="" draggable={false} className="pointer-events-none drop-shadow-sm dark:drop-shadow-[0_0_3px_rgba(255,255,255,0.18)]" />
                        ) : (
                          <SymbolIcon def={def} size={36} />
                        )}
                      </span>
                      <span>{def.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            )}
          </section>
        ))}
      </div>
      {dialog?.kind === 'import' ? (
        <SpiceImportDialog
          onClose={() => setDialog(null)}
          onImported={(parts) => {
            const [first] = parts;
            if (parts.length === 1 && first) setTool({ kind: 'place', typeId: first.typeId });
          }}
        />
      ) : null}
      {dialog?.kind === 'block' ? <BlockDialog fragment={dialog.fragment} onClose={() => setDialog(null)} onCreated={(part) => setTool({ kind: 'place', typeId: part.typeId })} /> : null}
      {dialog?.kind === 'edit' ? <PartEditor initial={dialog.part} saved={dialog.saved} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
    </aside>
  );
}

const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
