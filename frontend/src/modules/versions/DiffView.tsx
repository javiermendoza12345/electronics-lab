import type { Circuit, Project } from '@elab/schema';
import { useState } from 'react';
import { resolveType } from '../../app/catalog';
import { t } from '../../app/i18n';
import { CircuitLayers, type ItemPaint } from '../../components/CircuitLayers';
import { circuitBounds, type Rect } from '../../stores/circuit/geometry';
import type { ItemKey } from '../../stores/circuit/selection';
import { changedLines } from '../../stores/diff/line-diff';
import type { ChangeKind, CodeChange, ProjectDiff } from '../../stores/diff/project-diff';

const COLORS: Readonly<Record<ChangeKind, string>> = { added: '#16a34a', removed: '#dc2626', changed: '#d97706', moved: '#7c3aed' };
/** Los elementos que no cambian quedan en gris para que destaquen los que sí. */
const UNCHANGED: ItemPaint = { color: '#94a3b8' };

const KIND_LABEL: Readonly<Record<ChangeKind, string>> = { added: t('Añadido'), removed: t('Borrado'), changed: t('Modificado'), moved: t('Movido') };
const KIND_ORDER: readonly ChangeKind[] = ['added', 'removed', 'changed', 'moved'];

function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

type Mode = 'overlay' | 'side';

/** Comparación de dos versiones: dibujo coloreado, lista de cambios y código. */
export function DiffView({ before, after, diff, beforeName, afterName }: { readonly before: Project; readonly after: Project; readonly diff: ProjectDiff; readonly beforeName: string; readonly afterName: string }) {
  const [mode, setMode] = useState<Mode>('overlay');
  const bounds = union(circuitBounds(before.circuit, resolveType), circuitBounds(after.circuit, resolveType));
  if (diff.empty) return <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-slate-600">{t('No hay diferencias entre estas dos versiones.')}</p>;
  return (
    <div className="space-y-3">
      {bounds && diff.items.size > 0 ? (
        <>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <fieldset className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5" aria-label={t('Tipo de comparación')}>
              <ModeButton active={mode === 'overlay'} onClick={() => setMode('overlay')} label={t('Superpuesto')} />
              <ModeButton active={mode === 'side'} onClick={() => setMode('side')} label={t('Lado a lado')} />
            </fieldset>
            <ul className="flex flex-wrap gap-3 text-slate-600">
              {KIND_ORDER.map((k) => (
                <li key={k} className="flex items-center gap-1">
                  <svg width="10" height="10" aria-hidden="true">
                    <circle cx="5" cy="5" r="5" fill={COLORS[k]} />
                  </svg>
                  {KIND_LABEL[k]}
                </li>
              ))}
            </ul>
          </div>
          {mode === 'overlay' ? (
            <Drawing bounds={bounds} title={t('Diferencias entre las dos versiones')} tall>
              <OldLayer circuit={before.circuit} items={diff.items} />
              <CircuitLayers circuit={after.circuit} nets paint={(k) => paintOf(diff.items.get(k))} />
            </Drawing>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <figure>
                <figcaption className="mb-1 truncate text-xs font-medium text-slate-600">{beforeName}</figcaption>
                <Drawing bounds={bounds} title={beforeName}>
                  <CircuitLayers circuit={before.circuit} nets paint={(k) => paintOf(diff.items.get(k))} />
                </Drawing>
              </figure>
              <figure>
                <figcaption className="mb-1 truncate text-xs font-medium text-slate-600">{afterName}</figcaption>
                <Drawing bounds={bounds} title={afterName}>
                  <CircuitLayers circuit={after.circuit} nets paint={(k) => paintOf(diff.items.get(k))} />
                </Drawing>
              </figure>
            </div>
          )}
        </>
      ) : null}
      {diff.changes.length + diff.other.length > 0 ? (
        <ul aria-label={t('Lista de cambios')} className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-slate-200 p-2 text-xs text-slate-700">
          {diff.changes.map((c) => (
            <li key={c.item} className="flex gap-2">
              <span className={`w-20 shrink-0 font-medium ${{ added: 'text-emerald-800', removed: 'text-red-800', changed: 'text-amber-800', moved: 'text-slate-600' }[c.kind]}`}>{KIND_LABEL[c.kind]}</span>
              <span className="min-w-0 break-words">{c.text}</span>
            </li>
          ))}
          {diff.other.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      ) : null}
      {diff.code.map((c) => (
        <CodeDiff key={c.title} change={c} />
      ))}
    </div>
  );
}

const paintOf = (kind: ChangeKind | undefined): ItemPaint => (kind ? { color: COLORS[kind] } : UNCHANGED);

/** De la versión antigua solo se dibuja lo borrado y, en discontinuo, el sitio anterior de lo movido. */
function OldLayer({ circuit, items }: { readonly circuit: Circuit; readonly items: ReadonlyMap<ItemKey, ChangeKind> }) {
  return (
    <CircuitLayers
      circuit={circuit}
      nets
      paint={(k) => {
        const kind = items.get(k);
        if (kind === 'removed') return { color: COLORS.removed };
        return kind === 'moved' ? { color: COLORS.moved, dashed: true, opacity: 0.4 } : null;
      }}
    />
  );
}

function Drawing({ bounds, title, tall = false, children }: { readonly bounds: Rect; readonly title: string; readonly tall?: boolean; readonly children: React.ReactNode }) {
  const pad = 2.5;
  return (
    <svg
      viewBox={`${bounds.x - pad} ${bounds.y - pad} ${bounds.width + 2 * pad} ${bounds.height + 2 * pad}`}
      role="img"
      aria-label={title}
      className={`w-full rounded border border-slate-200 bg-surface text-slate-800 ${tall ? 'h-80' : 'h-64'}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={0.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

function ModeButton({ active, onClick, label }: { readonly active: boolean; readonly onClick: () => void; readonly label: string }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`rounded-md px-2 py-1 font-medium ${active ? 'bg-surface text-slate-900 shadow-panel' : 'text-slate-600 hover:text-slate-900'}`}>
      {label}
    </button>
  );
}

const LINE_STYLE = { same: 'text-slate-600', added: 'bg-emerald-50 text-emerald-900', removed: 'bg-red-50 text-red-900' } as const;
const LINE_MARK = { same: ' ', added: '+', removed: '−' } as const;

function CodeDiff({ change }: { readonly change: CodeChange }) {
  return (
    <section aria-label={change.title} className="overflow-hidden rounded-md border border-slate-200">
      <h3 className="border-b border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700">{change.title}</h3>
      <div className="max-h-64 overflow-auto font-mono text-xs">
        {changedLines(change.lines).map((l, i) => (
          // Las líneas no tienen identidad propia y la lista no se reordena.
          <div key={i}>
            {l.skipped > 0 ? <p className="bg-slate-50 px-2 text-slate-500">{t('… {0} líneas iguales', { 0: l.skipped })}</p> : null}
            <pre className={`px-2 ${LINE_STYLE[l.kind]}`}>
              {LINE_MARK[l.kind]} {l.text}
            </pre>
          </div>
        ))}
      </div>
    </section>
  );
}
