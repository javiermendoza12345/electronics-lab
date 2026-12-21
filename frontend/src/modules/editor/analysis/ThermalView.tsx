import { formatEngineering } from '@elab/component-sdk';
import { CheckCircle2, Flame, ThermometerSun } from 'lucide-react';
import { t } from '../../../app/i18n';
import { coolingHint } from '../../../stores/advice';
import { key } from '../../../stores/circuit/selection';
import { DEFAULT_AMBIENT, type ThermalRow } from '../../../stores/thermal';
import { useEditor, useEditorStore } from '../editor-context';
import { NumberField } from '../fields';

const STATE = {
  ok: { label: t('Bien'), Icon: CheckCircle2, className: 'text-emerald-700' },
  hot: { label: t('Muy caliente'), Icon: ThermometerSun, className: 'text-amber-700' },
  over: { label: t('Se pasa del límite'), Icon: Flame, className: 'text-red-700' },
} as const;

/** Temperatura de la unión de cada transistor, diodo y regulador, y el disipador que necesita. */
export function ThermalView({ rows }: { readonly rows: readonly ThermalRow[] }) {
  const store = useEditorStore();
  const config = useEditor((s) => s.project.simulation);
  const setConfig = useEditor((s) => s.setSimulationConfig);
  return (
    <section aria-label={t('Temperatura de las piezas')} className="space-y-2">
      <table className="w-full text-xs" aria-label={t('Temperaturas')}>
        <thead>
          <tr className="text-left text-slate-500">
            <th className="font-normal">{t('Pieza')}</th>
            <th className="font-normal">{t('Encapsulado')}</th>
            <th className="text-right font-normal">{t('Potencia')}</th>
            <th className="text-right font-normal">{t('Unión')}</th>
            <th className="text-right font-normal">{t('Límite')}</th>
            <th className="pl-4 font-normal">{t('Estado')}</th>
            <th className="font-normal">{t('Disipador')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const { label, Icon, className } = STATE[r.state];
            return (
              <tr key={r.componentId} className="border-b border-slate-100" data-thermal={r.ref}>
                <td className="py-1">
                  <button type="button" className="font-semibold hover:underline" title={t('Seleccionar la pieza en el esquema')} onClick={() => store.getState().select(new Set([key('c', r.componentId)]))}>
                    {r.ref}
                  </button>{' '}
                  <span className="text-slate-500">{r.part}</span>
                </td>
                <td>{r.package.name}</td>
                <td className="text-right font-mono">{formatEngineering(r.watts, 'W', 3)}</td>
                <td className="text-right font-mono" data-junction>{Math.round(r.junction)} °C</td>
                <td className="text-right font-mono">{r.package.maxJunction} °C</td>
                <td className={`pl-4 ${className}`}>
                  <span className="inline-flex items-center gap-1">
                    <Icon size={13} /> {label}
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
        {t('Temperatura a la que se estabilizaría cada unión si el circuito siguiera así: aire + potencia media × resistencia térmica, con datos típicos de las hojas de datos. En un transitorio se promedia la segunda mitad. El disipador se pone en las propiedades de la pieza; se recomienda dejar 25 °C de margen. La simulación eléctrica sigue a 27 °C.')}
      </p>
    </section>
  );
}
