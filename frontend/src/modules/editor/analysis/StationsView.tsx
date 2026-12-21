import { tuningReport, type TuningProblem } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { Radio } from 'lucide-react';
import { useMemo, useState } from 'react';
import { t } from '../../../app/i18n';
import type { SimulationOutput } from '../../../stores/editor-store';
import { signalValues, type Signal } from '../../../stores/simulation';

const PROBLEMS: Readonly<Record<TuningProblem, string>> = {
  'no-stations': t('El circuito no tiene antenas con emisoras.'),
  'too-short': t('El transitorio es demasiado corto para distinguir los tonos: aumenta el tiempo final.'),
  'same-tone': t('Dos emisoras transmiten el mismo tono y no se pueden distinguir: cambia el tono de una en las propiedades de la antena.'),
};
/** Diferencia (dB) a partir de la cual la segunda emisora casi no se oye. */
const CLEAN_SEPARATION = 20;
const POOR_SEPARATION = 6;

/** Qué emisora se oye en una señal: el nivel del tono de cada una. */
export function StationsView({ output, signals, initial }: { readonly output: SimulationOutput; readonly signals: readonly Signal[]; readonly initial: string | null }) {
  const [signal, setSignal] = useState(initial ?? signals[0]?.id ?? '');
  const report = useMemo(() => {
    const values = signalValues(output.circuit, output.result, signal);
    return values && output.result.axis ? tuningReport(output.circuit, output.result.axis, values) : null;
  }, [output, signal]);
  const unit = signals.find((s) => s.id === signal)?.unit ?? 'V';
  return (
    <section aria-label={t('Emisoras que se oyen')} className="space-y-2">
      <label className="flex items-center gap-1 text-xs">
        <span>{t('Se escucha en')}</span>
        <select value={signal} onChange={(e) => setSignal(e.target.value)} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
          {signals.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      {typeof report === 'string' ? <p className="text-sm text-slate-500">{PROBLEMS[report]}</p> : null}
      {report && typeof report !== 'string' ? (
        <>
          <p className="flex items-center gap-1.5 text-sm" data-tuned>
            <Radio size={15} className="text-blue-600" /> {verdict(report.stations[0]?.carrier ?? 0, report.separationDb, report.signalToNoiseDb)}
          </p>
          <table className="w-full max-w-2xl text-xs" aria-label={t('Nivel de cada emisora')}>
            <thead>
              <tr className="text-left text-slate-500">
                <th className="font-normal">{t('Emisora')}</th>
                <th className="font-normal">{t('Tono')}</th>
                <th className="w-1/2 font-normal">{t('Nivel')}</th>
                <th className="text-right font-normal">{t('Pico')}</th>
              </tr>
            </thead>
            <tbody>
              {report.stations.map((s) => (
                <tr key={`${s.componentId}:${s.carrier}:${s.audio}`} className="border-b border-slate-100" data-station={s.carrier}>
                  <td className="py-1 font-mono">
                    {s.band} {formatEngineering(s.carrier, 'Hz', 5)}
                  </td>
                  <td className="font-mono">{formatEngineering(s.audio, 'Hz', 4)}</td>
                  <td>
                    <span className="block h-2 rounded bg-slate-100">
                      <span className="block h-2 rounded bg-blue-600" style={{ width: `${(100 * s.level) / (report.stations[0]?.level || 1)}%` }} />
                    </span>
                  </td>
                  <td className="text-right font-mono">{formatEngineering(s.level, unit, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-500">
            {report.separationDb === null ? '' : `${t('Separación entre las dos más fuertes: {0} dB.', { 0: report.separationDb.toFixed(1) })} `}
            {t('Tonos frente al ruido y la distorsión: {0} dB.', { 0: report.signalToNoiseDb.toFixed(1) })} {t('Cada emisora se reconoce por su tono de audio.')}
          </p>
        </>
      ) : null}
    </section>
  );
}

function verdict(carrier: number, separation: number | null, signalToNoise: number): string {
  const station = formatEngineering(carrier, 'Hz', 5);
  if (signalToNoise < 0) return t('Casi todo es ruido: lo que más se oye es {0}.', { 0: station });
  if (separation === null || separation >= CLEAN_SEPARATION) return t('Se oye {0}, limpia.', { 0: station });
  if (separation >= POOR_SEPARATION) return t('Se oye {0}, con otra emisora de fondo.', { 0: station });
  return t('Se oyen varias mezcladas; la más fuerte es {0}.', { 0: station });
}
