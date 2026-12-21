import { spectrum } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { useMemo, useState } from 'react';
import { Plot } from '../../../components/Plot';
import type { SimulationOutput } from '../../../stores/editor-store';
import { signalValues, type Signal } from '../../../stores/simulation';
import { t } from '../../../app/i18n';

const EMPTY = new Float64Array();

/**
 * Análisis de Fourier (FFT) de una señal del transitorio: espectro de amplitud en dB,
 * fundamental, componente continua y distorsión armónica total (THD).
 */
export function SpectrumView({ output, signals, initial }: { readonly output: SimulationOutput; readonly signals: readonly Signal[]; readonly initial: string | null }) {
  const [signal, setSignal] = useState<string | null>(initial);
  const [whole, setWhole] = useState(false);
  const [logX, setLogX] = useState(true);
  const axis = output.result.axis ?? EMPTY;
  const values = signal ? signalValues(output.circuit, output.result, signal) : undefined;
  const unit = signals.find((s) => s.id === signal)?.unit ?? 'V';
  const end = axis[axis.length - 1] ?? 0;
  const spec = useMemo(() => (values && end > 0 ? spectrum(axis, values, whole ? (axis[0] ?? 0) : end / 2, end) : null), [axis, values, whole, end]);

  const plot = useMemo(() => {
    if (!spec) return null;
    // Se omite la continua (f = 0) para el eje logarítmico; el suelo se fija en −120 dB.
    const x = spec.frequency.subarray(1);
    const y = Float64Array.from(spec.amplitude.subarray(1), (a) => Math.max(-120, 20 * Math.log10(a || 1e-12)));
    return { x, y };
  }, [spec]);

  return (
    <div className="flex flex-col gap-2" data-testid="spectrum">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">
          <span>{t('Señal')}</span>
          <select aria-label={t('Señal del espectro')} value={signal ?? ''} onChange={(e) => setSignal(e.target.value || null)} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
            <option value="">—</option>
            {signals.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1" title={t('Por defecto se analiza la segunda mitad, cuando el circuito ya está en régimen permanente')}>
          <input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> {t('Todo el transitorio')}
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={logX} onChange={(e) => setLogX(e.target.checked)} /> {t('Frecuencia logarítmica')}
        </label>
        {spec ? (
          <span className="font-mono" data-fft-summary>
            {t('Fundamental')} {formatEngineering(spec.fundamental.frequency, 'Hz', 4)} · {formatEngineering(spec.fundamental.amplitude, unit, 3)} {t('pico · Continua')} {formatEngineering(spec.dc, unit, 3)} {t('· THD')}{' '}
            {Number.isFinite(spec.thd) ? `${(spec.thd * 100).toFixed(spec.thd < 0.01 ? 2 : 1)} %` : '—'} {t('· Resolución')} {formatEngineering(spec.resolution, 'Hz', 3)}
          </span>
        ) : null}
      </div>
      {plot ? (
        <Plot series={[{ name: 'Amplitud', color: '#7c3aed', x: plot.x, y: plot.y }]} xUnit="Hz" yUnit={`dB${unit}`} logX={logX} height={200} label={t('Espectro de amplitud (FFT)')} />
      ) : (
        <p className="text-sm text-slate-500">{t('Elige una señal para ver su espectro.')}</p>
      )}
      <p className="text-[11px] text-slate-500">
        {t('Amplitud de pico de cada frecuencia en dB respecto a 1')} {unit} {t('(ventana de Hann). Para ver bien los armónicos, el transitorio debe durar varios periodos y el paso ser al menos 10 veces más corto que el periodo del armónico más alto.')}
      </p>
    </div>
  );
}
