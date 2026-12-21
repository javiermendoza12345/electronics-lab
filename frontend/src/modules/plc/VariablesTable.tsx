import type { PlcVariableDecl } from '@elab/schema';
import { Plus, Trash2 } from 'lucide-react';
import type { PlcWatch } from '../../simulation';
import { usePlc, usePlcStore } from './plc-context';
import { t } from '../../app/i18n';

const TYPES: readonly PlcVariableDecl['type'][] = ['BOOL', 'INT', 'DINT', 'REAL', 'TIME'];

/** Tabla de variables de Ladder y FBD: nombre, tipo, dirección de E/S y valor inicial. */
export function VariablesTable({ highlight }: { readonly highlight: ReadonlySet<string> }) {
  const variables = usePlc((s) => s.plc.variables);
  const store = usePlcStore();
  const update = (fn: (v: readonly PlcVariableDecl[]) => PlcVariableDecl[]) => store.getState().update((p) => ({ ...p, variables: fn(p.variables) }));
  const edit = (i: number, patch: Partial<PlcVariableDecl>) =>
    update((vs) =>
      vs.map((v, k) => {
        if (k !== i) return v;
        const next: PlcVariableDecl = { ...v, ...patch };
        // Los campos opcionales vacíos no se guardan.
        if (!next.address) delete (next as { address?: string }).address;
        if (!next.initial) delete (next as { initial?: string }).initial;
        if (!next.comment) delete (next as { comment?: string }).comment;
        return next;
      }),
    );
  const freeName = () => {
    const used = new Set(variables.map((v) => v.name.toLowerCase()));
    let n = 1;
    while (used.has(`var${n}`)) n++;
    return `var${n}`;
  };
  const cell = 'rounded border border-slate-200 px-1 py-0.5 font-mono text-xs focus:border-slate-400';
  return (
    <div>
      <table className="w-full text-xs" aria-label={t('Variables del programa')}>
        <thead>
          <tr className="text-left text-slate-500">
            <th className="px-1 font-medium">{t('Nombre')}</th>
            <th className="px-1 font-medium">{t('Tipo')}</th>
            <th className="px-1 font-medium">{t('Dirección')}</th>
            <th className="px-1 font-medium">{t('Inicial')}</th>
            <th className="px-1 font-medium">{t('Comentario')}</th>
            <th>
              <span className="sr-only">{t('Acciones')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {variables.map((v, i) => (
            <tr key={i} className={highlight.has(`var:${v.name}`) ? 'bg-red-50' : undefined}>
              <td className="px-1">
                <input value={v.name} onChange={(e) => edit(i, { name: e.target.value.replaceAll(/[^\w]/g, '').slice(0, 32) || v.name })} aria-label={t('Nombre de la variable {0}', { 0: i + 1 })} className={`${cell} w-24`} />
              </td>
              <td className="px-1">
                <select value={v.type} onChange={(e) => edit(i, { type: e.target.value as PlcVariableDecl['type'] })} aria-label={t('Tipo de {0}', { 0: v.name })} className={cell}>
                  {TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </td>
              <td className="px-1">
                <input value={v.address ?? ''} onChange={(e) => edit(i, { address: e.target.value.toUpperCase() })} placeholder={t('%IX0.0')} aria-label={t('Dirección de {0}', { 0: v.name })} maxLength={16} className={`${cell} w-16`} />
              </td>
              <td className="px-1">
                <input value={v.initial ?? ''} onChange={(e) => edit(i, { initial: e.target.value })} aria-label={t('Valor inicial de {0}', { 0: v.name })} maxLength={64} className={`${cell} w-14`} />
              </td>
              <td className="px-1">
                <input value={v.comment ?? ''} onChange={(e) => edit(i, { comment: e.target.value })} aria-label={t('Comentario de {0}', { 0: v.name })} maxLength={200} className={`${cell} w-full min-w-24 font-sans`} />
              </td>
              <td>
                <button type="button" aria-label={t('Borrar la variable {0}', { 0: v.name })} onClick={() => update((vs) => vs.filter((_, k) => k !== i))} className="rounded p-1 text-slate-500 hover:bg-red-50">
                  <Trash2 size={12} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => update((vs) => [...vs, { name: freeName(), type: 'BOOL' }])} className="mt-1 flex items-center gap-1 rounded border border-dashed border-slate-400 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-50">
        <Plus size={12} /> {t('Variable')}
      </button>
    </div>
  );
}

/** Valor legible de una variable según su tipo. */
export function formatValue(type: string, value: number): string {
  if (type === 'BOOL') return value ? 'TRUE' : 'FALSE';
  if (type === 'TIME') return value >= 1000 ? `${(value / 1000).toLocaleString('es', { maximumFractionDigits: 3 })} s` : `${value} ms`;
  if (type === 'REAL') return value.toLocaleString('es', { maximumSignificantDigits: 6 });
  return String(value);
}

/** Tabla de supervisión: valores en vivo de las variables y de las salidas de los bloques. */
export function WatchTable({ watch }: { readonly watch: readonly PlcWatch[] }) {
  if (watch.length === 0) return <p className="text-xs text-slate-500">{t('El programa no declara variables.')}</p>;
  return (
    <table className="w-full font-mono text-xs" aria-label={t('Valores en vivo')}>
      <tbody>
        {watch.map((w) => (
          <tr key={w.name} className="border-b border-slate-100">
            <td className="py-0.5 pr-2 text-slate-600">{w.name}</td>
            <td className={`py-0.5 text-right ${w.type === 'BOOL' && w.value ? 'font-semibold text-emerald-800' : 'text-slate-900'}`} data-watch={w.name}>
              {formatValue(w.type, w.value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
