import { LOGIC_TEXT, digitalSignals, type TruthTable } from '@elab/digital';
import type { SimulationConfig } from '@elab/schema';
import { Play, Square } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TimingDiagram } from '../../components/TimingDiagram';
import { digitalReadings } from '../../stores/digital';
import type { DigitalOutput } from '../../stores/editor-store';
import { DEFAULT_DIGITAL } from '../../stores/simulation';
import { useEditor } from './editor-context';
import { NumberField, SimulationError } from './fields';
import { t } from '../../app/i18n';

/** Tiempo final máximo que admite el esquema del proyecto, en segundos. */
const MAX_STOP = 10;

export function DigitalParams({ config, onChange }: { readonly config: SimulationConfig; readonly onChange: (c: SimulationConfig) => void }) {
  const digital = config.digital ?? DEFAULT_DIGITAL;
  return <NumberField label={t('Tiempo final')} value={digital.stop} unit="s" onCommit={(stop) => onChange({ ...config, digital: { stop: Math.min(MAX_STOP, stop) } })} />;
}

/** Botón Simular y estado de la simulación digital. */
export function DigitalBar({ onRun, onStop }: { readonly onRun: () => void; readonly onStop: () => void }) {
  const sim = useEditor((s) => s.simulation);
  const output = useEditor((s) => s.digitalOutput);
  const running = sim.status === 'running';
  let status: string | null = null;
  if (running) status = t('Simulando el circuito digital…');
  else if (sim.status === 'error') status = t('La simulación no se completó.');
  else if (output) status = t('{0} eventos · {1} ms', { 0: output.result.events.toLocaleString('es'), 1: Math.round(output.elapsedMs) });
  return (
    <>
      {running ? (
        <button type="button" onClick={onStop} className="btn bg-red-600 text-white shadow-sm hover:bg-red-700">
          <Square size={14} /> {t('Detener')}
        </button>
      ) : (
        <button type="button" onClick={onRun} className="btn bg-emerald-600 text-white shadow-sm hover:bg-emerald-700">
          <Play size={14} /> {t('Simular')}
        </button>
      )}
      <output className="pb-1.5 text-xs text-slate-500">{status}</output>
    </>
  );
}

type Tab = 'timing' | 'table';

/** Errores, avisos y resultados de la simulación digital. */
export function DigitalBody() {
  const sim = useEditor((s) => s.simulation);
  const output = useEditor((s) => s.digitalOutput);
  const stale = useEditor((s) => s.digitalOutput !== null && s.digitalOutput.circuitRevision !== s.circuitRevision);
  return (
    <>
      {sim.status === 'error' ? <SimulationError state={sim} /> : null}
      {stale ? <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('El circuito cambió desde la última simulación: los resultados están desactualizados.')}</p> : null}
      {output ? <DigitalResults output={output} dimmed={stale} /> : null}
      {!output && sim.status === 'idle' ? (
        <p className="text-sm text-slate-500">{t('Monta el circuito con compuertas, biestables, entradas lógicas, relojes y sondas, y pulsa Simular. En el lienzo, haz clic en una entrada lógica para cambiar su valor.')}</p>
      ) : null}
    </>
  );
}

function DigitalResults({ output, dimmed }: { readonly output: DigitalOutput; readonly dimmed: boolean }) {
  const [tab, setTab] = useState<Tab>(output.table ? 'table' : 'timing');
  const signals = useMemo(() => digitalSignals(output.circuit), [output.circuit]);
  const { result } = output;
  const tabClass = (t: Tab): string => `rounded px-2 py-0.5 text-xs font-medium ${tab === t ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`;
  return (
    <div className={dimmed ? 'opacity-50' : undefined}>
      {result.truncated ? <Warning text={t('Se alcanzó el límite de eventos: el cronograma llega solo hasta {0}. Reduce el tiempo final o la frecuencia de los relojes.', { 0: formatNs(result.stop) })} /> : null}
      {result.unsettled ? <Warning text={t('El circuito no se estabiliza: hay una realimentación que oscila (por ejemplo, un biestable SR con S y R cambiando a la vez).')} /> : null}
      <FinalValues output={output} />
      <div role="tablist" aria-label={t('Resultados digitales')} className="mb-2 flex gap-1">
        <button type="button" role="tab" aria-selected={tab === 'timing'} className={tabClass('timing')} onClick={() => setTab('timing')}>
          {t('Cronograma')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'table'} className={tabClass('table')} onClick={() => setTab('table')}>
          {t('Tabla de verdad')}
        </button>
      </div>
      {tab === 'timing' ? <Timing output={output} signals={signals} /> : <TruthTableView table={output.table} note={output.tableNote} />}
    </div>
  );
}

/** Valor final de cada sonda y visualizador: lo mismo que se ve sobre el esquema. */
function FinalValues({ output }: { readonly output: DigitalOutput }) {
  const values = useMemo(() => {
    const readings = digitalReadings(output.circuit, output.result);
    return output.circuit.devices.flatMap((d) => {
      const text = readings.get(d.componentId);
      return text === undefined ? [] : [{ ref: d.ref, text }];
    });
  }, [output]);
  if (values.length === 0) return null;
  return (
    <dl className="mb-2 flex flex-wrap gap-1.5 text-xs" aria-label={t('Valores al final de la simulación')}>
      {values.map((v) => (
        <div key={v.ref} className="flex gap-1 rounded border border-slate-200 px-1.5 py-0.5 font-mono">
          <dt className="text-slate-500">{v.ref}</dt>
          <dd data-digital-value={v.ref} className="font-semibold text-slate-900">
            {v.text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Timing({ output, signals }: { readonly output: DigitalOutput; readonly signals: ReturnType<typeof digitalSignals> }) {
  if (signals.length === 0) return <p className="text-sm text-slate-500">{t('Añade sondas lógicas, relojes, entradas o un visualizador hexadecimal para ver sus señales.')}</p>;
  return <TimingDiagram signals={signals} waves={output.result.waves} stop={output.result.stop} label={t('Cronograma de las señales digitales')} />;
}

function TruthTableView({ table, note }: { readonly table: TruthTable | null; readonly note: string | null }) {
  if (!table) return <p className="text-sm text-slate-600">{note ?? t('No hay tabla de verdad para este circuito.')}</p>;
  const unstable = new Set(table.unstable);
  return (
    <div className="overflow-x-auto">
      {unstable.size > 0 ? <Warning text={t('Algunas combinaciones no llegan a un valor estable (marcadas en rojo).')} /> : null}
      <table className="font-mono text-xs" data-truth-table="">
        <thead>
          <tr className="border-b border-slate-300">
            {table.inputs.map((name) => (
              <th key={`in-${name}`} scope="col" className="px-2 py-0.5 text-slate-600">
                {name}
              </th>
            ))}
            {table.outputs.map((name, i) => (
              <th key={`out-${name}`} scope="col" className={`px-2 py-0.5 text-slate-900 ${i === 0 ? 'border-l border-slate-300' : ''}`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => {
            const key = row.in.join('');
            return (
              <tr key={key} data-row={key} className={`border-b border-slate-100 ${unstable.has(r) ? 'bg-red-50' : ''}`}>
                {row.in.map((v, i) => (
                  <td key={table.inputs[i]} className="px-2 py-0.5 text-center text-slate-600">
                    {v}
                  </td>
                ))}
                {row.out.map((v, i) => (
                  <td key={table.outputs[i]} data-output={table.outputs[i]} className={`px-2 py-0.5 text-center font-semibold ${i === 0 ? 'border-l border-slate-300' : ''}`}>
                    {LOGIC_TEXT[v]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Warning({ text }: { readonly text: string }) {
  return <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{text}</p>;
}

function formatNs(ns: number): string {
  if (ns >= 1e9) return `${(ns / 1e9).toLocaleString('es')} s`;
  if (ns >= 1e6) return t('{0} ms', { 0: (ns / 1e6).toLocaleString('es') });
  if (ns >= 1e3) return `${(ns / 1e3).toLocaleString('es')} µs`;
  return t('{0} ns', { 0: ns });
}
