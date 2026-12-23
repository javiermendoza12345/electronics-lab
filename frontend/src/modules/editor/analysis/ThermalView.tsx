import type { HeatOutcome } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { CheckCircle2, Flame, ThermometerSun } from 'lucide-react';
import { useState } from 'react';
import { t } from '../../../app/i18n';
import { coolingHint } from '../../../stores/advice';
import { key } from '../../../stores/circuit/selection';
import { DEFAULT_AMBIENT, formatJunction, heatEnabled, setHeatEnabled, type ThermalRow } from '../../../stores/thermal';
import { useEditor, useEditorStore } from '../editor-context';
import { NumberField } from '../fields';

const STATE = {
  ok: { label: t('Bien'), Icon: CheckCircle2, className: 'text-emerald-700' },
  hot: { label: t('Muy caliente'), Icon: ThermometerSun, className: 'text-amber-700' },
  over: { label: t('Se pasa del límite'), Icon: Flame, className: 'text-red-700' },
} as const;

/** Interruptor del efecto del calor en el comportamiento de las piezas (se recuerda en este navegador). */
export function HeatToggle() {
  const [on, setOn] = useState(heatEnabled);
  return (
    <label className="flex items-center gap-1 self-center text-xs text-slate-600" title={t('Las piezas que se calientan cambian su comportamiento eléctrico. Sin marcar, todas se simulan a 27 °C')}>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          setHeatEnabled(e.target.checked);
          setOn(e.target.checked);
        }}
      />
      <span>{t('Efecto del calor')}</span>
    </label>
  );
}

export function stateLabel(r: ThermalRow): string {
  if (r.runaway) return t('Se embala');
  if (r.level !== null) return t('Se protege: da el {0} % de su tensión', { 0: Math.round(r.level * 100) });
  return STATE[r.state].label;
}

/** Temperatura de la unión de cada transistor, diodo y regulador, y el disipador que necesita. */
export function ThermalView({ rows, heat }: { readonly rows: readonly ThermalRow[]; readonly heat: HeatOutcome | null }) {
  const store = useEditorStore();
  const config = useEditor((s) => s.project.simulation);
  const setConfig = useEditor((s) => s.setSimulationConfig);
  return (
    <section aria-label={t('Temperatura de las piezas')} className="space-y-2">
      <table className="w-full text-xs" aria-label={t('Temperaturas')}>
        <thead>
          <tr className="text-left text-slate-500">
            <th className="font-normal">{t('Pieza')}</th>
            <th className="pr-3 font-normal">{t('Encapsulado')}</th>
            <th className="pl-3 text-right font-normal">{t('Potencia')}</th>
            <th className="pl-3 text-right font-normal">{t('Unión')}</th>
            {heat ? (
              <th className="pl-3 text-right font-normal" title={t('Temperatura que daría el cálculo si el calor no cambiara la pieza')}>
                {t('Sin el efecto')}
              </th>
            ) : null}
            <th className="pl-3 text-right font-normal">{t('Límite')}</th>
            <th className="pl-4 font-normal">{t('Estado')}</th>
            <th className="font-normal">{t('Disipador')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const { Icon, className } = STATE[r.state];
            return (
              <tr key={r.componentId} className="border-b border-slate-100" data-thermal={r.ref}>
                <td className="py-1">
                  <button type="button" className="font-semibold hover:underline" title={t('Seleccionar la pieza en el esquema')} onClick={() => store.getState().select(new Set([key('c', r.componentId)]))}>
                    {r.ref}
                  </button>{' '}
                  <span className="text-slate-500">{r.part}</span>
                </td>
                <td>{r.package.name}</td>
                <td className="text-right font-mono">{r.runaway ? '—' : formatEngineering(r.watts, 'W', 3)}</td>
                <td className="whitespace-nowrap pl-3 text-right font-mono" data-junction>{formatJunction(r.junction)}</td>
                {heat ? <td className="whitespace-nowrap pl-3 text-right font-mono text-slate-500" data-cold>{r.cold === null ? '—' : `${Math.round(r.cold)} °C`}</td> : null}
                <td className="whitespace-nowrap pl-3 text-right font-mono">{r.package.maxJunction} °C</td>
                <td className={`pl-4 ${className}`}>
                  <span className="inline-flex items-center gap-1">
                    <Icon size={13} /> {stateLabel(r)}
                  </span>
                </td>
                <td>
                  {r.heatsink > 0 && r.package.junctionToCase !== undefined ? `${t('Lleva uno de {0} °C/W.', { 0: r.heatsink })} ` : ''}
                  {r.heatsinkNeeded === null && r.heatsink > 0 ? '' : coolingHint(r)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <NumberField label={t('Temperatura del aire')} value={config.ambient ?? DEFAULT_AMBIENT} unit="°C" min={-55} onCommit={(v) => setConfig({ ...config, ambient: Math.min(150, v) })} />
      <p className="text-[11px] text-slate-500">
        {t('Temperatura a la que se estabilizaría cada unión si el circuito siguiera así: aire + potencia media × resistencia térmica, con datos típicos de las hojas de datos. En un transitorio se promedia la segunda mitad. El disipador se pone en las propiedades de la pieza; se recomienda dejar 25 °C de margen.')}{' '}
        {heat ? t('Cada pieza se ha simulado a su temperatura: caliente, un diodo cae menos, un transistor bipolar conduce más y un MOSFET menos. El punto de operación y el transitorio muestran el circuito ya caliente, no cómo se va calentando.') : t('La simulación eléctrica se hizo a 27 °C: marca «Efecto del calor» para que cada pieza trabaje a su temperatura.')}
      </p>
      {heat && !heat.settled ? <p className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('No se encontró el equilibrio térmico: los valores son los de la última simulación que se completó.')}</p> : null}
    </section>
  );
}
