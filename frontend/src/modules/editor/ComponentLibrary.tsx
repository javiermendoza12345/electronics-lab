import { CATEGORY_LABELS } from '@elab/catalog';
import type { ComponentCategory, ComponentDefinition } from '@elab/component-sdk';
import { ChevronDown, Layers, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { catalog } from '../../app/catalog';
import { togglePanelLayout, usePanelLayout } from '../../app/panel-layout';
import { useViewMode } from '../../app/view-mode';
import { SymbolIcon } from '../../components/SymbolIcon';
import { LIBRARY_MIME } from './CircuitCanvas';
import { CollapsedRail, PanelButton } from './PanelToggle';
import { useEditor } from './editor-context';
import { ICON_PX, useRealisticIcons } from './realistic/palette-icons';
import { t } from '../../app/i18n';

const ALL_DEFS = catalog.list();

/** Biblioteca: clic para colocar con el ratón, o arrastrar al lienzo. Se contrae con Ctrl+B. */
export function ComponentLibrary() {
  const collapsed = usePanelLayout().library;
  if (collapsed) {
    return (
      <CollapsedRail
        side="left"
        ariaLabel={t('Biblioteca de componentes')}
        title={t('Mostrar componentes (Ctrl+B)')}
        label={t('Componentes')}
        icon={<PanelLeftOpen size={16} />}
        onExpand={() => togglePanelLayout('library')}
      />
    );
  }
  return <Library />;
}

function Library() {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const realistic = useViewMode() === 'realistic';
  const icons = useRealisticIcons(ALL_DEFS);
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
    for (const def of ALL_DEFS) {
      if (q && !normalize(`${def.name} ${def.typeId} ${def.refPrefix}`).includes(q)) continue;
      const list = byCategory.get(def.category) ?? [];
      list.push(def);
      byCategory.set(def.category, list);
    }
    return [...byCategory.entries()];
  }, [query]);
  const found = groups.reduce((n, [, defs]) => n + defs.length, 0);

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-50" aria-label={t('Biblioteca de componentes')}>
      <div className="space-y-2 border-b border-slate-200 bg-surface p-2">
        <h2 className="panel-title justify-between px-1">
          <span className="flex items-center gap-1.5">
            <Layers size={13} /> {t('Componentes')}
          </span>
          <span className="flex items-center gap-1 font-normal normal-case tracking-normal">
            {found}
            <PanelButton label={t('Ocultar componentes (Ctrl+B)')} expanded onClick={() => togglePanelLayout('library')}>
              <PanelLeftClose size={14} />
            </PanelButton>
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
            {query === '' && collapsed.has(category) ? null : (
            <ul className="grid animate-fade-in grid-cols-2 gap-1">
              {defs.map((def) => {
                const active = tool.kind === 'place' && tool.typeId === def.typeId;
                return (
                  <li key={def.typeId}>
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(LIBRARY_MIME, def.typeId);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => setTool(active ? { kind: 'select' } : { kind: 'place', typeId: def.typeId })}
                      title={`${def.name}: ${def.docs.description}`}
                      aria-pressed={active}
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
      <p className="border-t border-slate-200 bg-surface p-2 text-[11px] text-slate-500">
        {t('Clic y clic en el lienzo para colocar (Mayús para varios), o arrastra.')}
      </p>
    </aside>
  );
}

const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
