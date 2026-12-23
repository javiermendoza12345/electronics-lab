import { BATTERY_TYPES } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { BatteryCharging, BatteryFull, BatteryLow, BatteryWarning } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { t } from '../../../app/i18n';
import { key } from '../../../stores/circuit/selection';
import { CONVERTER_EFFICIENCY, batteryOutlook, estimateRuntime, formatDuration, loadChoice, saveChoice, type BatteryChoice, type Consumption, type LoadRow, type SupplyRow } from '../../../stores/consumption';
import { useEditorStore } from '../editor-context';
import { Labeled, NumberField } from '../fields';

const MAX_LOADS = 8;
const eng = (v: number, unit: string): string => formatEngineering(v, unit, 3);

function PartButton({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const store = useEditorStore();
  return (
    <button type="button" className="font-semibold hover:underline" title={t('Seleccionar la pieza en el esquema')} onClick={() => store.getState().select(new Set([key('c', id)]))}>
      {children}
    </button>
  );
}

/** Lo que gasta el circuito y lo que duraría con una batería. */
export function ConsumptionView({ consumption }: { readonly consumption: Consumption }) {
  const { supplies, loads, watts } = consumption;
  const [choice, setChoice] = useState(loadChoice);
  const change = (next: Partial<BatteryChoice>) => {
    const merged = { ...choice, ...next };
    saveChoice(merged);
    setChoice(merged);
  };
  const daily = watts * choice.hoursPerDay;
  const batteries = supplies.filter((s) => s.battery);
  if (supplies.length === 0) return <p className="text-sm text-slate-500">{t('Ninguna fuente entrega corriente.')}</p>;
  return (
    <section aria-label={t('Consumo y autonomía')} className="space-y-2">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <Figure label={t('Gasta')} value={eng(watts, 'W')} name="watts" />
        <Figure label={t('Al día')} value={eng(daily, 'Wh')} name="day" />
        <Figure label={t('En 30 días')} value={eng(daily * 30, 'Wh')} name="month" />
        <NumberField label={t('Horas de uso al día')} value={choice.hoursPerDay} unit="h" onCommit={(v) => change({ hoursPerDay: Math.min(24, v) })} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <SupplyTable rows={supplies} />
        <div className="space-y-2">
          {batteries.map((b) => (
            <BatteryLine key={b.key} row={b} hoursPerDay={choice.hoursPerDay} />
          ))}
          {batteries.length === 0 ? <EstimatePanel consumption={consumption} choice={choice} onChange={change} /> : null}
        </div>
      </div>
      {loads.length > 0 ? <LoadTable rows={loads} watts={watts} /> : null}
      <p className="text-[11px] text-slate-500">
        {t('Medias de la simulación: en un transitorio, de su segunda mitad; en tiempo real, desde que se pulsó Ejecutar. La autonomía supone que el gasto no cambia, y usa capacidades típicas a temperatura ambiente: con frío o mucha corriente, una pila dura menos.')}
      </p>
    </section>
  );
}

function Figure({ label, value, name }: { readonly label: string; readonly value: string; readonly name: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium text-slate-500">{label}</p>
      <p className="font-mono text-base text-slate-900" data-consumption={name}>
        {value}
      </p>
    </div>
  );
}

/** En alterna, valores eficaces; en tiempo real no se miden. */
const measured = (r: SupplyRow, value: number, unit: string): string => (Number.isNaN(value) ? '—' : `${r.kind === 'ac' ? '~ ' : ''}${eng(value, unit)}`);

function SupplyTable({ rows }: { readonly rows: readonly SupplyRow[] }) {
  return (
    <table className="w-full self-start text-xs" aria-label={t('Lo que entrega cada fuente')}>
      <thead>
        <tr className="text-left text-slate-500">
          <th className="font-normal">{t('Fuente')}</th>
          <th className="pl-3 text-right font-normal">{t('Tensión')}</th>
          <th className="pl-3 text-right font-normal">{t('Corriente')}</th>
          <th className="pl-3 text-right font-normal">{t('Potencia')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-slate-100" data-supply={r.output ? `${r.ref} ${r.output}` : r.ref}>
            <td className="py-1">
              <PartButton id={r.componentId}>{r.ref}</PartButton> <span className="text-slate-500">{r.typical ? t('{0} (valor típico)', { 0: r.output }) : r.output}</span>
            </td>
            <td className="pl-3 text-right font-mono">{measured(r, r.volts, 'V')}</td>
            <td className="pl-3 text-right font-mono">{measured(r, r.amps, 'A')}</td>
            <td className="pl-3 text-right font-mono">{eng(r.watts, 'W')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LoadTable({ rows, watts }: { readonly rows: readonly LoadRow[]; readonly watts: number }) {
  const shown = rows.slice(0, MAX_LOADS);
  const share = (w: number): number => (watts > 0 ? Math.min(100, (100 * w) / watts) : 0);
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('En qué se va')}</h3>
      <ul className="grid grid-cols-1 gap-x-6 text-xs md:grid-cols-2">
        {shown.map((l) => (
          <li key={l.componentId} className="flex items-center gap-2 py-0.5" data-load={l.ref}>
            <span className="w-14 shrink-0 truncate">
              <PartButton id={l.componentId}>{l.ref}</PartButton>
            </span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <span className="block h-full rounded-full bg-blue-600" style={{ width: `${share(l.watts)}%` }} />
            </span>
            <span className="w-16 text-right font-mono">{eng(l.watts, 'W')}</span>
            <span className="w-10 text-right font-mono text-slate-500">{Math.round(share(l.watts))} %</span>
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? <p className="text-[11px] text-slate-500">{t('y {0} piezas más que gastan menos', { 0: rows.length - shown.length })}</p> : null}
    </div>
  );
}

const inDays = (hours: number, hoursPerDay: number): string => (hoursPerDay < 24 && Number.isFinite(hours) && hours > 0 ? ` ${t('Usándolo {0} h al día: {1}.', { 0: hoursPerDay, 1: formatDuration((hours / hoursPerDay) * 24) })}` : '');

/** Batería del circuito: carga que le queda y cuánto durará. */
function BatteryLine({ row, hoursPerDay }: { readonly row: SupplyRow; readonly hoursPerDay: number }) {
  const outlook = batteryOutlook(row);
  if (!outlook || !row.battery) return null;
  const percent = Math.round(row.battery.charge * 100);
  let text: string;
  let Icon = BatteryFull;
  switch (outlook.state) {
    case 'charging':
      Icon = BatteryCharging;
      text = t('Se está cargando: llena en {0}.', { 0: formatDuration(outlook.hours) });
      break;
    case 'full':
      Icon = BatteryCharging;
      text = t('Llena: ya no admite más carga.');
      break;
    case 'idle':
      text = t('No se gasta.');
      break;
    case 'empty':
      Icon = BatteryWarning;
      text = t('Agotada: no da la tensión mínima con este gasto.');
      break;
    default:
      if (percent < 20) Icon = BatteryLow;
      text = t('Con este gasto le quedan {0}.', { 0: formatDuration(outlook.hours) }) + inDays(outlook.hours, hoursPerDay);
  }
  return (
    <div className="rounded-md border border-slate-200 p-2 text-sm" data-battery={row.ref}>
      <p className="flex items-center gap-1.5">
        <Icon size={16} className={outlook.state === 'empty' ? 'text-red-700' : 'text-emerald-700'} />
        <PartButton id={row.componentId}>{row.ref}</PartButton> <span className="font-mono text-xs">{percent} %</span>
        <span className="text-xs text-slate-500">{t('de {0}', { 0: eng(row.battery.state.capacity, 'Ah') })}</span>
      </p>
      <p>{text}</p>
    </div>
  );
}

/** Sin batería en el circuito: cuánto duraría con la que se elija. */
function EstimatePanel({ consumption, choice, onChange }: { readonly consumption: Consumption; readonly choice: BatteryChoice; readonly onChange: (next: Partial<BatteryChoice>) => void }) {
  const estimate = estimateRuntime(consumption, choice);
  const type = BATTERY_TYPES[choice.type];
  return (
    <div className="rounded-md border border-slate-200 p-2 text-sm">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t('¿Y con una batería?')}</h3>
      <div className="my-1 flex flex-wrap items-end gap-2 [&_input]:w-20">
        <Labeled label={t('Batería')}>
          {(id) => (
            <select id={id} value={choice.type} onChange={(e) => onChange({ type: e.target.value, cells: 0, capacity: 0 })} className="rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm">
              {Object.keys(BATTERY_TYPES).map((name) => (
                <option key={name} value={name}>
                  {t(name)}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        <NumberField label={t('En serie')} value={choice.cells || (estimate?.cells ?? 1)} unit="" min={1} onCommit={(v) => onChange({ cells: Math.min(100, Math.round(v)) })} />
        <NumberField label={t('Capacidad de la batería')} value={(choice.capacity || (type?.capacity ?? 0) * 1000) / 1000} unit="Ah" onCommit={(v) => onChange({ capacity: Math.min(1e7, v * 1000) })} />
      </div>
      {estimate ? (
        <>
          <p data-consumption="runtime">
            {t('Duraría {0}.', { 0: formatDuration(estimate.hours) })}
            {inDays(estimate.hours, choice.hoursPerDay)}
          </p>
          <p className="text-xs text-slate-500">
            {t('{0} de media, dando {1}.', { 0: eng(estimate.volts, 'V'), 1: eng(estimate.amps, 'A') })}{' '}
            {estimate.converter ? t('Haría falta un convertidor (se cuenta un {0} % de rendimiento).', { 0: Math.round(CONVERTER_EFFICIENCY * 100) }) : t('Conectada directamente o con un regulador lineal.')}
          </p>
          {estimate.overloaded ? <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('Es más corriente de la que aguanta ({0}): duraría bastante menos y se calentaría.', { 0: eng(estimate.pack.maxCurrent, 'A') })}</p> : null}
        </>
      ) : (
        <p>{t('El circuito no gasta nada.')}</p>
      )}
    </div>
  );
}
