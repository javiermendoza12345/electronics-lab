import { correlation, histogram, statistics } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { useMemo, useState } from 'react';
import { t } from '../../../app/i18n';
import { Plot, type Series } from '../../../components/Plot';
import { METRIC_LABELS, metricUnit, metricsOf, type MetricId, type VariationOutput, type VariationRun } from '../../../stores/variation';

const NOMINAL_COLOR = '#1e3a8a';
/** Un solo tono, de claro a oscuro: el valor barrido, de menor a mayor. */
const SWEEP_RAMP = ['#93c5fd', '#60a5fa', '#3b82f6', '#2563eb', '#1d4ed8', '#1e40af'];
/** Curvas de fondo de Monte Carlo: importa la mancha, no cada una. */
const CLOUD_COLOR = 'rgba(59, 130, 246, 0.25)';
const HISTOGRAM_BINS = 15;

const rampColor = (i: number, n: number): string => SWEEP_RAMP[Math.round((i / Math.max(1, n - 1)) * (SWEEP_RAMP.length - 1))] ?? '#2563eb';

/** Resultado de un barrido o de Monte Carlo: una medida de una señal en todos los circuitos. */
export function VariationView({ output }: { readonly output: VariationOutput }) {
  const [chosenSignal, setSignal] = useState<string | null>(null);
  const [chosenMetric, setMetric] = useState<MetricId | null>(null);
  // Tras otra simulación puede que la señal o la medida elegidas ya no existan.
  const signal = output.signals.find((s) => s.id === chosenSignal) ?? output.signals[0];
  const metrics = metricsOf(output.analysis);
  if (!signal) return <p className="text-sm text-slate-500">{t('No hay señales que medir.')}</p>;
  // En un filtro lo que interesa es el corte: la ganancia máxima apenas cambia.
  const cutoff = metrics.find((m) => (m === 'highCutoff' || m === 'lowCutoff') && Number.isFinite(output.nominal.metrics.get(signal.id)?.[m]));
  const metric = metrics.find((m) => m === chosenMetric) ?? cutoff ?? metrics[0] ?? 'value';
  const unit = metricUnit(metric, signal);
  const valueOf = (run: VariationRun): number => run.metrics.get(signal.id)?.[metric] ?? Number.NaN;
  const values = output.runs.map(valueOf);
  return (
    <section aria-label={t('Resultados de las variaciones')} className="space-y-3" data-variation={output.mode}>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1">
          <span>{t('Señal')}</span>
          <select aria-label={t('Señal medida')} value={signal.id} onChange={(e) => setSignal(e.target.value)} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
            {output.signals.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <span>{t('Medida')}</span>
          <select aria-label={t('Medida comparada')} value={metric} onChange={(e) => setMetric(e.target.value as MetricId)} className="rounded border border-slate-300 bg-surface px-1 py-0.5">
            {metrics.map((m) => (
              <option key={m} value={m}>
                {METRIC_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <span className="text-slate-500">
          {output.runs.length < output.requested ? t('{0} de {1} circuitos (se detuvo antes de terminar)', { 0: output.runs.length, 1: output.requested }) : t('{0} circuitos simulados', { 0: output.runs.length })}
        </span>
      </div>
      {output.sweep ? (
        <SweepChart output={output} sweep={output.sweep} values={values} metric={metric} unit={unit} />
      ) : (
        <MonteCarloSummary output={output} values={values} nominal={valueOf(output.nominal)} metric={metric} unit={unit} />
      )}
      {output.analysis === 'op' ? null : <Family output={output} signal={signal.id} unit={output.analysis === 'ac' ? 'dB' : signal.unit} />}
    </section>
  );
}

function SweepChart({ output, sweep, values, metric, unit }: { readonly output: VariationOutput; readonly sweep: NonNullable<VariationOutput['sweep']>; readonly values: readonly number[]; readonly metric: MetricId; readonly unit: string }) {
  // La gráfica necesita el eje creciente, también si el barrido va de mayor a menor.
  const points = output.runs.map((r, i) => [r.value ?? Number.NaN, values[i] ?? Number.NaN] as const).sort((a, b) => a[0] - b[0]);
  const series: Series[] = [{ name: METRIC_LABELS[metric], color: '#2563eb', x: Float64Array.from(points, (p) => p[0]), y: Float64Array.from(points, (p) => p[1]) }];
  return (
    <div>
      <h3 className="text-xs font-medium text-slate-600">{t('{0} según {1}', { 0: METRIC_LABELS[metric], 1: sweep.label })}</h3>
      <Plot series={series} xUnit={sweep.unit} yUnit={unit} logX={sweep.log} markers height={170} label={t('Gráfica del barrido')} />
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer text-slate-500">{t('Tabla de valores')}</summary>
        <table className="mt-1 w-full max-w-md font-mono" aria-label={t('Valores del barrido')}>
          <thead>
            <tr className="text-left text-slate-500">
              <th className="font-normal">{sweep.label}</th>
              <th className="text-right font-normal">{METRIC_LABELS[metric]}</th>
            </tr>
          </thead>
          <tbody>
            {points.map(([x, y]) => (
              <tr key={x} className="border-b border-slate-100">
                <td>{formatEngineering(x, sweep.unit, 4)}</td>
                <td className="text-right">{show(y, unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

const show = (v: number, unit: string): string => {
  if (!Number.isFinite(v)) return '—';
  return unit === 'dB' ? `${v.toFixed(2)} dB` : formatEngineering(v, unit, 4);
};

function MonteCarloSummary({ output, values, nominal, metric, unit }: { readonly output: VariationOutput; readonly values: readonly number[]; readonly nominal: number; readonly metric: MetricId; readonly unit: string }) {
  const [margin, setMargin] = useState(5);
  const s = useMemo(() => statistics(values), [values]);
  const influence = useMemo(
    () =>
      [...output.refs]
        .map(([id, ref]) => ({ id, ref, r: correlation(output.runs.map((run) => run.factors.get(id) ?? 1), values) }))
        .sort((a, b) => Math.abs(b.r) - Math.abs(a.r))
        .slice(0, 6),
    [output, values],
  );
  if (s.count === 0) return <p className="text-sm text-slate-500">{t('Esta medida no existe en ninguno de los circuitos (por ejemplo, la frecuencia de una señal que no oscila).')}</p>;
  // En dB, un porcentaje no tiene sentido: el margen es en dB.
  const db = unit === 'dB';
  const within = values.filter((v) => Math.abs(v - nominal) <= (db ? margin : (Math.abs(nominal) * margin) / 100)).length;
  const rows: [string, string][] = [
    [t('Sin tolerancias'), show(nominal, unit)],
    [t('Media'), show(s.mean, unit)],
    [t('Desviación típica'), show(s.deviation, unit)],
    [t('Mínimo'), show(s.min, unit)],
    [t('Máximo'), show(s.max, unit)],
    [t('90 % de los circuitos'), `${show(s.p5, unit)} … ${show(s.p95, unit)}`],
  ];
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{METRIC_LABELS[metric]}</h3>
        <table className="w-full font-mono text-xs" aria-label={t('Estadística de Monte Carlo')}>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-b border-slate-100">
                <td className="py-0.5 pr-2 text-slate-600">{k}</td>
                <td className="py-0.5 text-right text-slate-900" data-statistic={k}>
                  {v}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="mt-2 flex flex-wrap items-center gap-1 text-xs">
          <span>{t('Dentro de ±')}</span>
          <input type="number" min={0} step={1} value={margin} onChange={(e) => setMargin(Math.max(0, Number(e.target.value)))} className="w-14 rounded border border-slate-300 px-1 py-0.5 font-mono" />
          <span>{db ? 'dB:' : '%:'}</span>
          <strong data-yield>{Math.round((100 * within) / values.length)} %</strong>
          <span>{t('de los circuitos')}</span>
        </label>
      </div>
      <Bars values={values} unit={unit} />
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Piezas que más influyen')}</h3>
        <ul className="space-y-1 text-xs">
          {influence.map(({ id, ref, r }) => (
            <li key={id} className="flex items-center gap-2" title={t('Correlación entre el valor de {0} y la medida: {1}', { 0: ref, 1: r.toFixed(2) })}>
              <span className="w-12 shrink-0 font-mono">{ref}</span>
              <span className="h-2 flex-1 rounded bg-slate-100">
                <span className="block h-2 rounded bg-blue-600" style={{ width: `${Math.abs(r) * 100}%` }} />
              </span>
              <span className="w-20 shrink-0 text-right text-slate-500">{r >= 0 ? t('↑ la sube') : t('↓ la baja')}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Histograma: cuántos circuitos dieron cada valor. */
function Bars({ values, unit }: { readonly values: readonly number[]; readonly unit: string }) {
  const h = histogram(values, HISTOGRAM_BINS);
  const top = Math.max(1, ...h.counts);
  const bins = h.counts.map((count, i) => ({ count, from: h.from + i * h.width, to: h.from + (i + 1) * h.width }));
  const last = bins[bins.length - 1];
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('Reparto de los circuitos')}</h3>
      <div role="img" aria-label={t('Histograma: el valor más repetido lo dan {0} circuitos', { 0: top })} className="flex h-24 items-end gap-0.5 border-b border-slate-300">
        {bins.map((b) => (
          <div key={b.from} className="flex h-full flex-1 items-end" title={t('{0} circuitos entre {1} y {2}', { 0: b.count, 1: show(b.from, unit), 2: show(b.to, unit) })}>
            <div className="w-full rounded-t bg-blue-600" style={{ height: `${(b.count / top) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-slate-500">
        <span>{show(h.from, unit)}</span>
        <span>{show(last?.to ?? h.from, unit)}</span>
      </div>
    </div>
  );
}

/** Las curvas de todos los circuitos, superpuestas a la del circuito dibujado. */
function Family({ output, signal, unit }: { readonly output: VariationOutput; readonly signal: string; readonly unit: string }) {
  const { runs, sweep, nominal } = output;
  const series = useMemo(() => {
    const list = runs.flatMap((r, i): Series[] => {
      const c = r.curves.get(signal);
      if (!c) return [];
      return [{ name: r.value === null ? String(i + 1) : formatEngineering(r.value, sweep?.unit, 3), color: sweep ? rampColor(i, runs.length) : CLOUD_COLOR, ...c, quiet: true }];
    });
    const base = nominal.curves.get(signal);
    return base ? [...list, { name: t('Circuito dibujado'), color: NOMINAL_COLOR, ...base }] : list;
  }, [runs, sweep, nominal, signal]);
  const ac = output.analysis === 'ac';
  const [first, last] = [runs[0]?.value, runs[runs.length - 1]?.value];
  return (
    <div>
      <h3 className="text-xs font-medium text-slate-600">{t('Todas las curvas')}</h3>
      <Plot series={series} xUnit={ac ? 'Hz' : 's'} yUnit={unit} logX={ac} height={190} label={t('Curvas de todos los circuitos')} />
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span className="flex items-center gap-1">
          <span className="inline-block h-0.5 w-5" style={{ background: NOMINAL_COLOR }} /> {t('Circuito dibujado')}
        </span>
        {sweep && typeof first === 'number' && typeof last === 'number' ? (
          <span className="flex items-center gap-1">
            {formatEngineering(first, sweep.unit, 3)}
            <span className="inline-block h-1.5 w-20 rounded" style={{ background: `linear-gradient(90deg, ${SWEEP_RAMP.join(',')})` }} />
            {formatEngineering(last, sweep.unit, 3)}
          </span>
        ) : (
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-5" style={{ background: CLOUD_COLOR }} /> {t('Circuitos con las piezas dentro de su tolerancia')}
          </span>
        )}
      </p>
    </div>
  );
}
