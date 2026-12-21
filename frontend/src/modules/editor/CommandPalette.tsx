import { CATEGORY_LABELS } from '@elab/catalog';
import type { ComponentDefinition } from '@elab/component-sdk';
import { Command, CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { catalog, resolveType } from '../../app/catalog';
import { useIsActiveTab } from '../../app/active-tab';
import { componentBounds } from '../../stores/circuit/geometry';
import { key } from '../../stores/circuit/selection';
import { GRID_PX } from './CircuitCanvas';
import { useEditorStore } from './editor-context';
import { GROUP_LABELS, circuitItems, libraryItems, searchPalette, type PaletteItem } from './palette-search';
import { t } from '../../app/i18n';

const categoryLabel = (def: ComponentDefinition): string => CATEGORY_LABELS[def.category] ?? def.category;

/** Abre y cierra la paleta con Ctrl+K (⌘K en macOS), también desde un campo de texto. */
export function usePaletteShortcut(onOpen: () => void): void {
  const active = useIsActiveTab();
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        onOpen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onOpen]);
}

/**
 * Paleta de comandos: busca piezas del circuito por referencia, nombre o valor («R3»,
 * «10k», «LED rojo»), piezas de la biblioteca para colocar y comandos del editor.
 */
export function CommandPalette({ getCommands, onClose }: { readonly getCommands: () => readonly PaletteItem[]; readonly onClose: () => void }) {
  const store = useEditorStore();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const s = store.getState();
    const reveal = (target: { readonly componentId: string } | { readonly labelId: string }) => {
      const st = store.getState();
      const c = st.history.present;
      let center: { x: number; y: number } | undefined;
      if ('componentId' in target) {
        const inst = c.components.find((x) => x.id === target.componentId);
        const def = inst && resolveType(inst.typeId);
        const b = inst && def ? componentBounds(inst, def) : undefined;
        center = b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : inst?.position;
        st.setTool({ kind: 'select' });
        st.select(new Set([key('c', target.componentId)]));
      } else {
        center = c.labels.find((l) => l.id === target.labelId)?.position;
        st.setTool({ kind: 'select' });
        st.select(new Set([key('l', target.labelId)]));
      }
      if (center) {
        const scale = Math.max(st.viewport.scale, 1.5);
        st.setViewport({ scale, x: st.viewSize.width / 2 - center.x * GRID_PX * scale, y: st.viewSize.height / 2 - center.y * GRID_PX * scale });
      }
    };
    return [
      ...getCommands(),
      ...circuitItems(s.history.present, resolveType, reveal),
      ...libraryItems(catalog.list(), categoryLabel, (typeId) => store.getState().setTool({ kind: 'place', typeId })),
    ];
    // Se calcula al abrir: la paleta es modal y el circuito no cambia mientras está abierta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);
  const results = useMemo(() => searchPalette(items, query), [items, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const pick = (item: PaletteItem | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    item.run();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((current + 1) % Math.max(1, results.length));
    else if (e.key === 'ArrowUp') setActive((current - 1 + results.length) % Math.max(1, results.length));
    else if (e.key === 'Enter') pick(results[current]);
    else if (e.key === 'Escape') onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // Los resultados, agrupados (en el circuito, comandos, biblioteca) en el orden de la búsqueda.
  const groups: { group: PaletteItem['group']; items: { item: PaletteItem; index: number }[] }[] = [];
  results.forEach((item, index) => {
    const last = groups[groups.length - 1];
    if (last?.group === item.group) last.items.push({ item, index });
    else groups.push({ group: item.group, items: [{ item, index }] });
  });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]">
      <button type="button" tabIndex={-1} aria-label={t('Cerrar la paleta')} className="absolute inset-0 cursor-default bg-slate-900/30" onClick={onClose} />
      <dialog open aria-modal="true" aria-label={t('Paleta de comandos')} className="card relative m-0 w-[min(640px,92vw)] animate-pop-in overflow-hidden p-0 text-inherit shadow-pop">
        <label className="flex items-center gap-2 border-b border-slate-200 px-3">
          <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          <span className="sr-only">{t('Buscar piezas y comandos')}</span>
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-results"
            aria-activedescendant={results[current] ? `palette-${current}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder={t('Busca R3, 10k, LED rojo o un comando…')}
            className="min-w-0 flex-1 bg-transparent py-3 text-sm text-slate-800 outline-none placeholder:text-slate-400"
          />
          <kbd className="rounded border border-slate-200 px-1.5 text-[10px] text-slate-500">{t('Esc')}</kbd>
        </label>
        <div id="palette-results" ref={list} role="listbox" aria-label={t('Resultados')} className="max-h-[50vh] overflow-y-auto p-1">
          {results.length === 0 ? <p className="p-3 text-sm text-slate-500">{t('Sin resultados.')}</p> : null}
          {groups.map(({ group, items: entries }) => (
            <div key={`${group}-${entries[0]?.index ?? 0}`} role="group" aria-labelledby={`palette-group-${group}-${entries[0]?.index ?? 0}`}>
              <p id={`palette-group-${group}-${entries[0]?.index ?? 0}`} className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {GROUP_LABELS[group]}
              </p>
              {entries.map(({ item, index: i }) => (
                <div
                  key={item.id}
                  id={`palette-${i}`}
                  data-index={i}
                  role="option"
                  tabIndex={-1}
                  aria-selected={i === current}
                  aria-disabled={item.disabled === true}
                  onMouseMove={() => setActive(i)}
                  onClick={() => pick(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') pick(item);
                  }}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${i === current ? 'bg-blue-50 text-blue-800' : 'text-slate-700'} ${item.disabled ? 'opacity-50' : ''}`}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{item.title}</span>
                    {item.subtitle ? <span className="ml-2 text-xs text-slate-500">{item.subtitle}</span> : null}
                  </span>
                  {item.shortcut ? <kbd className="shrink-0 rounded border border-slate-200 px-1.5 text-[10px] text-slate-500">{item.shortcut}</kbd> : null}
                  {i === current ? <CornerDownLeft size={13} className="shrink-0 text-slate-400" aria-hidden="true" /> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="flex items-center gap-1 border-t border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500">
          <Command size={11} aria-hidden="true" /> {t('Ctrl+K abre esta paleta · ↑↓ para moverte · Intro para elegir')}
        </p>
      </dialog>
    </div>
  );
}
