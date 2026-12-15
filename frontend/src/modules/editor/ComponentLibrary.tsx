import { CATEGORY_LABELS } from '@elab/catalog';
import type { ComponentCategory, ComponentDefinition } from '@elab/component-sdk';
import { useMemo, useState } from 'react';
import { catalog } from '../../app/catalog';
import { SymbolIcon } from '../../components/SymbolIcon';
import { LIBRARY_MIME } from './CircuitCanvas';
import { useEditor } from './editor-context';

/** Biblioteca: clic para colocar con el ratón, o arrastrar al lienzo. */
export function ComponentLibrary() {
  const tool = useEditor((s) => s.tool);
  const setTool = useEditor((s) => s.setTool);
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const q = normalize(query);
    const byCategory = new Map<ComponentCategory, ComponentDefinition[]>();
    for (const def of catalog.list()) {
      if (q && !normalize(`${def.name} ${def.typeId} ${def.refPrefix}`).includes(q)) continue;
      const list = byCategory.get(def.category) ?? [];
      list.push(def);
      byCategory.set(def.category, list);
    }
    return [...byCategory.entries()];
  }, [query]);

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50" aria-label="Biblioteca de componentes">
      <div className="border-b border-slate-200 p-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar componente…"
          aria-label="Buscar componente"
          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm"
        />
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {groups.length === 0 ? <p className="p-2 text-sm text-slate-500">Sin resultados.</p> : null}
        {groups.map(([category, defs]) => (
          <section key={category} className="mb-3">
            <h3 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{CATEGORY_LABELS[category]}</h3>
            <ul className="grid grid-cols-2 gap-1">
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
                      className={`flex w-full flex-col items-center gap-0.5 rounded border px-1 py-1.5 text-center text-[11px] leading-tight ${
                        active ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      <SymbolIcon def={def} size={36} />
                      <span>{def.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <p className="border-t border-slate-200 p-2 text-[11px] text-slate-500">
        Clic y clic en el lienzo para colocar (Mayús para varios), o arrastra.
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
