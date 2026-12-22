import { formatEngineering, parseEngineering } from '@elab/component-sdk';
import { useState, type ReactNode } from 'react';
import type { SimulationState } from '../../stores/editor-store';

let labeledCounter = 0;

/** Campo con su etiqueta. Con `bare` la etiqueta queda como título y para lectores de pantalla: ahorra una línea en la barra. */
export function Labeled({ label, bare = false, children }: { readonly label: string; readonly bare?: boolean; readonly children: (id: string) => ReactNode }) {
  const [id] = useState(() => `sim-field-${++labeledCounter}`);
  return (
    <div className="labeled flex flex-col gap-0.5" title={bare ? label : undefined}>
      <label htmlFor={id} className={bare ? 'sr-only' : 'text-[11px] font-medium text-slate-500'}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** Campo numérico con prefijos SI; confirma con Intro o al salir. */
export function NumberField({ label, value, unit, min, onCommit }: { readonly label: string; readonly value: number; readonly unit: string; /** Mínimo admitido; sin él, el valor debe ser mayor que cero. */ readonly min?: number; readonly onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    if (draft === null) return;
    const v = parseEngineering(draft, unit);
    if (v === null || Number.isNaN(v) || (min === undefined ? v <= 0 : v < min)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(null);
    onCommit(v);
  };
  return (
    <Labeled label={label}>
      {(id) => (
        <input
          id={id}
          value={draft ?? formatEngineering(value, unit)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
          aria-invalid={invalid || undefined}
          className={`w-28 rounded border px-2 py-1 font-mono text-sm ${invalid ? 'border-red-500' : 'border-slate-300'}`}
        />
      )}
    </Labeled>
  );
}

export function SimulationError({ state }: { readonly state: Extract<SimulationState, { status: 'error' }> }) {
  return (
    <div role="alert" className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">
      <p className="font-medium">{state.message}</p>
      {state.diagnostics.length > 0 ? (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {state.diagnostics.map((d) => (
            <li key={`${d.code}:${d.message}:${JSON.stringify(d.targets)}`}>{d.message}</li>
          ))}
        </ul>
      ) : null}
      {state.detail ? <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-xs text-red-800">{state.detail}</pre> : null}
    </div>
  );
}
