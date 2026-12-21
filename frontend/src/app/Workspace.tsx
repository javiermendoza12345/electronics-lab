import { CircuitBoard, Cpu, FilePlus2, FolderOpen, LayoutGrid, Plus, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { projectEvents, projects, type ProjectSummary } from '../storage';
import { ActiveTabContext } from './active-tab';
import { dashboardHref, editorHref, navigate, replaceRoute } from './router';
import { closeTab, moveTab, retainTabs, updateTab, useTabs, type OpenTab } from './tabs';
import { ExamClock } from '../modules/teacher/ExamClock';
import { t } from './i18n';

const EditorPage = lazy(() => import('../modules/editor/EditorPage').then((m) => ({ default: m.EditorPage })));

/**
 * Área de trabajo con pestañas, como un IDE: cada proyecto abierto conserva su editor
 * montado (historial de cambios, encuadre, selección y simulación en marcha) mientras se
 * trabaja en otro. Solo se monta el editor de una pestaña cuando se visita por primera
 * vez; las restauradas tras recargar esperan a que se abran.
 */
export function Workspace({ activeId }: { readonly activeId: string | null }) {
  const tabs = useTabs();
  const [mounted, setMounted] = useState<ReadonlySet<string>>(() => new Set(activeId ? [activeId] : []));
  if (activeId && !mounted.has(activeId)) setMounted(new Set([...mounted, activeId]));
  const open = new Set(tabs.map((t) => t.id));
  if ([...mounted].some((id) => !open.has(id) && id !== activeId)) setMounted(new Set([...mounted].filter((id) => open.has(id) || id === activeId)));

  // Las pestañas restauradas pueden apuntar a proyectos eliminados en otra sesión.
  useEffect(() => {
    let cancelled = false;
    projects()
      .list()
      .then((list) => {
        if (cancelled) return;
        const byId = new Map(list.map((p) => [p.id, p]));
        retainTabs((id) => byId.has(id));
        for (const p of list) updateTab(p.id, { name: p.name, plc: p.kind === 'plc' });
      })
      .catch(() => undefined);
    // Nombres al día cuando otra pestaña del navegador renombra un proyecto abierto aquí.
    const unsubscribe = projectEvents().subscribe((c) => {
      if (c.type === 'saved') updateTab(c.id, { name: c.name });
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const close = (id: string) => {
    const next = closeTab(id);
    if (id !== activeId) return;
    replaceRoute(next ? editorHref(next) : dashboardHref);
  };

  return (
    <div className="flex h-screen flex-col bg-slate-50" hidden={activeId === null}>
      <TabBar tabs={tabs} activeId={activeId} onClose={close} />
      <div className="relative min-h-0 flex-1">
        {[...mounted].map((id) => (
          <div key={id} className="absolute inset-0" hidden={id !== activeId}>
            <ActiveTabContext.Provider value={id === activeId}>
              <Suspense fallback={<p className="p-8 text-slate-600">{t('Cargando editor…')}</p>}>
                <EditorPage projectId={id} onClose={() => close(id)} />
              </Suspense>
            </ActiveTabContext.Provider>
          </div>
        ))}
      </div>
    </div>
  );
}

function TabBar({ tabs, activeId, onClose }: { readonly tabs: readonly OpenTab[]; readonly activeId: string | null; readonly onClose: (id: string) => void }) {
  const [dragging, setDragging] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  // Flechas izquierda/derecha entre pestañas, Inicio/Fin a los extremos, Supr cierra.
  const onKeyDown = (e: ReactKeyboardEvent, index: number) => {
    let target: number | null = null;
    if (e.key === 'ArrowRight') target = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') target = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') target = 0;
    else if (e.key === 'End') target = tabs.length - 1;
    else if (e.key === 'Delete') {
      const tab = tabs[index];
      if (tab) onClose(tab.id);
      e.preventDefault();
      e.stopPropagation(); // que el editor no borre además la selección
      return;
    }
    if (target === null) return;
    e.preventDefault();
    e.stopPropagation();
    const tab = tabs[target];
    if (!tab) return;
    navigate(editorHref(tab.id));
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus());
  };

  const onDrop = (e: DragEvent, index: number) => {
    e.preventDefault();
    if (dragging) moveTab(dragging, index);
    setDragging(null);
  };

  return (
    <nav aria-label={t('Proyectos abiertos')} className="flex h-9 shrink-0 items-stretch gap-1 border-b border-slate-200 bg-slate-100 px-1 pt-1">
      <a href={dashboardHref} title={t('Mis proyectos')} aria-label={t('Mis proyectos')} className="flex items-center rounded-md px-2 text-slate-600 hover:bg-slate-200 hover:text-slate-900">
        <LayoutGrid size={15} />
      </a>
      <div ref={list} role="tablist" aria-label={t('Pestañas de proyectos')} className="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto [scrollbar-width:thin]">
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          const label = tab.name || t('Proyecto');
          return (
            <div
              key={tab.id}
              draggable
              onDragStart={(e) => {
                setDragging(tab.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', label);
              }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(e) => {
                if (dragging) e.preventDefault();
              }}
              onDrop={(e) => onDrop(e, index)}
              className={`group flex min-w-0 max-w-56 shrink-0 items-center rounded-t-md border border-b-0 text-xs ${
                active ? 'border-slate-200 bg-surface text-slate-900 shadow-panel' : 'border-transparent text-slate-600 hover:bg-slate-200/70'
              } ${dragging === tab.id ? 'opacity-50' : ''}`}
            >
              <a
                href={editorHref(tab.id)}
                role="tab"
                aria-selected={active}
                tabIndex={active || (activeId === null && index === 0) ? 0 : -1}
                title={label}
                onKeyDown={(e) => onKeyDown(e, index)}
                onAuxClick={(e) => {
                  // Clic con la rueda: cerrar, como en los navegadores.
                  if (e.button === 1) {
                    e.preventDefault();
                    onClose(tab.id);
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pl-2.5 pr-1"
              >
                {tab.plc ? <Cpu size={13} className="shrink-0 text-amber-700" /> : <CircuitBoard size={13} className="shrink-0 text-blue-700" />}
                <span className={`truncate ${active ? 'font-medium' : ''}`}>{label}</span>
              </a>
              <button
                type="button"
                aria-label={t('Cerrar pestaña')}
                title={t('Cerrar {0}', { 0: label })}
                tabIndex={-1}
                onClick={() => onClose(tab.id)}
                className={`mr-1 rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900 ${active ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <ExamClock />
      <OpenMenu tabs={tabs} />
    </nav>
  );
}

/** «+»: abrir en una pestaña nueva otro proyecto guardado, o uno nuevo. */
function OpenMenu({ tabs }: { readonly tabs: readonly OpenTab[] }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const open = list !== null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setList(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setList(null);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setList(null);
      return;
    }
    projects()
      .list()
      .then(setList)
      .catch(() => setList([]));
  };
  const openProject = (id: string) => {
    setList(null);
    navigate(editorHref(id));
  };
  const create = async (plc: boolean) => {
    const p = await projects().create(plc ? t('Nuevo programa PLC') : t('Nuevo circuito'), plc ? 'plc' : 'analog');
    openProject(p.id);
  };

  const opened = new Set(tabs.map((t) => t.id));
  const others = (list ?? []).filter((p) => !opened.has(p.id)).slice(0, 12);
  return (
    <div ref={root} className="relative flex items-center">
      <button type="button" title={t('Abrir otro proyecto en una pestaña')} aria-label={t('Abrir otro proyecto')} aria-haspopup="menu" aria-expanded={open} onClick={toggle} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900">
        <Plus size={15} />
      </button>
      {open ? (
        <div role="menu" aria-label={t('Abrir otro proyecto')} className="card animate-pop-in absolute right-0 top-full z-40 mt-1 w-72 p-1 text-sm shadow-lg">
          <MenuItem icon={<FilePlus2 size={15} />} label={t('Circuito nuevo')} onClick={() => void create(false)} />
          <MenuItem icon={<Cpu size={15} />} label={t('Programa de PLC nuevo')} onClick={() => void create(true)} />
          <p className="mt-1 border-t border-slate-100 px-2 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">{t('Guardados en este navegador')}</p>
          {others.length === 0 ? <p className="px-2 py-1 text-xs text-slate-500">{t('Todos tus proyectos ya están abiertos.')}</p> : null}
          {others.map((p) => (
            <MenuItem key={p.id} icon={p.kind === 'plc' ? <Cpu size={15} /> : <CircuitBoard size={15} />} label={p.name} onClick={() => openProject(p.id)} />
          ))}
          <a href={dashboardHref} role="menuitem" onClick={() => setList(null)} className="mt-1 flex items-center gap-2 border-t border-slate-100 px-2 pb-1 pt-1.5 text-slate-700 hover:bg-slate-100">
            <FolderOpen size={15} className="text-slate-500" /> {t('Ver todos mis proyectos')}
          </a>
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({ icon, label, onClick }: { readonly icon: ReactNode; readonly label: string; readonly onClick: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-slate-700 hover:bg-slate-100">
      <span className="text-slate-500">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}
