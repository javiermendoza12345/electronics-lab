import { formatEngineering } from '@elab/component-sdk';
import type { SimulationConfig } from '@elab/schema';
import { Activity, PanelBottomClose, PanelBottomOpen, Play, Square } from 'lucide-react';
import { bodeMetrics, stationsOf, type BodeMetrics } from '@elab/analog';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useIsActiveTab } from '../../app/active-tab';
import { revealPanels, togglePanelLayout, usePanelLayout } from '../../app/panel-layout';
import { Plot, SERIES_COLORS, type Series } from '../../components/Plot';
import type { SimulationOutput } from '../../stores/editor-store';
import { DEFAULT_AC, DEFAULT_DIGITAL, DEFAULT_TRAN, bode, opDiodeCurrents, opIndicators, defaultSignals, signalImag, signalValues, signalsOf, type Signal } from '../../stores/simulation';
import { circuitConsumption } from '../../stores/consumption';
import { thermalReport } from '../../stores/thermal';
import { AdvicePanel, useAdvice } from './AdvicePanel';
import { DamagePanel, DamageToggle } from './DamagePanel';
import { useEditor } from './editor-context';
import { DigitalBar, DigitalBody, DigitalParams } from './DigitalPanel';
import { Labeled, NumberField, SimulationError } from './fields';
import { PanelButton, PanelResizer } from './PanelToggle';
import { usePanelSize } from '../../app/panel-sizes';
import { ListenButton } from './analysis/ListenButton';
import { ScopeView } from './analysis/ScopeView';
import { SpectrumView } from './analysis/SpectrumView';
import { StationsView } from './analysis/StationsView';
import { ConsumptionView } from './analysis/ConsumptionView';
import { HeatToggle, ThermalView } from './analysis/ThermalView';
import { VariationSelect, VariationSettings } from './analysis/VariationSettings';
import { VariationView } from './analysis/VariationView';
import { ActuatorTable, LedTable, LiveBar, LiveBody } from './LivePanel';
import type { RealtimeControls } from './useRealtime';
import { t } from '../../app/i18n';

type AnalysisChoice = 'op' | 'tran' | 'ac' | 'interactive' | 'digital';

const ANALYSIS_LABELS: Record<AnalysisChoice, string> = {
  op: t('Punto de operación (DC)'),
  tran: t('Transitorio'),
  ac: t('Respuesta en frecuencia (AC)'),
  interactive: t('Tiempo real (Arduino y mandos)'),
  digital: t('Digital: cronograma y tabla de verdad'),
};

/** Panel inferior: configuración del análisis, ejecución y resultados. */
export function SimulationPanel({ onRun, onStop, realtime }: { readonly onRun: () => void; readonly onStop: () => void; readonly realtime: RealtimeControls }) {
  const config = useEditor((s) => s.project.simulation);
  const setConfig = useEditor((s) => s.setSimulationConfig);
  const running = useEditor((s) => s.simulation.status === 'running');
  const liveBusy = useEditor((s) => s.live.status === 'running' || s.live.status === 'loading');
  const choice = choiceOf(config);
  const interactive = choice === 'interactive';
  // Contraído (Ctrl+J) solo queda la barra de análisis: se puede seguir lanzando y parando.
  const { simulation: collapsed, resultsOnRun } = usePanelLayout();
  const size = usePanelSize('simulation');
  useResultsOnRun(collapsed && resultsOnRun);
  // Las gráficas del transitorio, del barrido y de Monte Carlo necesitan más sitio.
  const varied = !interactive && choice !== 'digital' && (config.variation?.mode ?? 'none') !== 'none';
  const height = collapsed ? '' : choice === 'tran' || varied ? 'h-[27rem]' : interactive || choice === 'digital' || choice === 'ac' ? 'h-80' : 'h-72';

  return (
    <section
      style={collapsed || size === null ? undefined : { height: size }}
      // En ventanas bajas los resultados nunca se quedan con más de la mitad del alto.
      className={`relative flex ${height} ${size === null ? 'max-h-[60%] [@media(max-height:760px)]:max-h-[48%]' : 'max-h-[80%]'} shrink-0 flex-col border-t border-slate-200 bg-surface`}
      aria-label={t('Simulación')}
    >
      {collapsed ? null : <PanelResizer panel="simulation" label={t('Cambiar el alto de los resultados')} />}
      <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 bg-slate-50 px-2 py-1 [&_.btn]:py-1 [&_.labeled]:flex-row [&_.labeled]:items-center [&_.labeled]:gap-1.5 [&_input:not([type=checkbox])]:w-20 [&_select]:max-w-68">
        <p className="panel-title pr-1">
          <Activity size={13} /> <span className="sr-only 2xl:not-sr-only">{t('Simulación')}</span>
        </p>
        <Labeled bare label={t('Análisis')}>
          {(id) => (
            <select
              id={id}
              value={choice}
              disabled={liveBusy || running}
              onChange={(e) => setConfig(withAnalysis(config, e.target.value as AnalysisChoice))}
              className="rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm disabled:opacity-60"
            >
              {(Object.keys(ANALYSIS_LABELS) as AnalysisChoice[]).map((k) => (
                <option key={k} value={k}>
                  {ANALYSIS_LABELS[k]}
                </option>
              ))}
            </select>
          )}
        </Labeled>
        {choice === 'tran' ? <TranParams config={config} onChange={setConfig} /> : null}
        {choice === 'ac' ? <AcParams config={config} onChange={setConfig} /> : null}
        {choice === 'digital' ? <DigitalParams config={config} onChange={setConfig} /> : null}
        <PanelBar choice={choice} realtime={realtime} onRun={onRun} onStop={onStop} />
        <span className="ml-auto">
          <PanelButton
            label={collapsed ? t('Mostrar resultados (Ctrl+J)') : t('Ocultar resultados (Ctrl+J)')}
            expanded={!collapsed}
            controls="simulation-results"
            onClick={() => togglePanelLayout('simulation')}
          >
            {collapsed ? (
              <>
                <PanelBottomOpen size={16} />
                <span className="pl-1 text-xs font-medium">{interactive ? t('Programa y lecturas') : t('Resultados')}</span>
              </>
            ) : (
              <PanelBottomClose size={16} />
            )}
          </PanelButton>
        </span>
      </div>
      <div id="simulation-results" hidden={collapsed} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
        <PanelBody choice={choice} realtime={realtime} />
      </div>
    </section>
  );
}

/**
 * Con los resultados ocultos por falta de alto, los despliega al terminar un análisis o al
 * fallar. En tiempo real, si todo va bien, no: lo que se mira entonces es el circuito.
 */
function useResultsOnRun(enabled: boolean): void {
  const active = useIsActiveTab();
  const hasNews = useEditor((s) => s.output !== null || s.digitalOutput !== null || s.simulation.status === 'error' || s.live.status === 'error');
  useEffect(() => {
    if (enabled && active && hasNews) revealPanels(['simulation'], false);
  }, [enabled, active, hasNews]);
}

interface PanelProps {
  readonly choice: AnalysisChoice;
  readonly realtime: RealtimeControls;
}

function PanelBar({ choice, realtime, onRun, onStop }: PanelProps & { readonly onRun: () => void; readonly onStop: () => void }) {
  if (choice === 'interactive') return <LiveBar controls={realtime} />;
  if (choice === 'digital') return <DigitalBar onRun={onRun} onStop={onStop} />;
  return <AnalogBar ac={choice === 'ac'} onRun={onRun} onStop={onStop} />;
}

function PanelBody({ choice, realtime }: PanelProps) {
  if (choice === 'interactive') return <LiveBody controls={realtime} />;
  if (choice === 'digital') return <DigitalBody />;
  return <AnalogBody />;
}

function choiceOf(config: SimulationConfig): AnalysisChoice {
  const a = config.analysis;
  return a === 'tran' || a === 'ac' || a === 'interactive' || a === 'digital' ? a : 'op';
}

const engineName = (engine: string): string => (engine === 'mna' ? 'MNA' : 'ngspice');

/** Motor, botón Simular y estado de los análisis analógicos. */
function AnalogBar({ ac, onRun, onStop }: { readonly ac: boolean; readonly onRun: () => void; readonly onStop: () => void }) {
  const engine = useEditor((s) => s.engine);
  const setEngine = useEditor((s) => s.setEngine);
  const sim = useEditor((s) => s.simulation);
  const output = useEditor((s) => s.output);
  const running = sim.status === 'running';
  let status: string | null = null;
  if (running && sim.progress) status = t('Circuito {0} de {1}…', { 0: sim.progress.done + 1, 1: sim.progress.total });
  else if (running) status = t('Simulando con {0}…', { 0: engineName(sim.engine) });
  else if (sim.status === 'error') status = t('La simulación no se completó.');
  else if (output) status = t('{0} · {1} ms', { 0: output.native ? t('ngspice nativo') : engineName(output.engine), 1: Math.round(output.elapsedMs) });
  return (
    <>
      <Labeled bare label={t('Motor')}>
        {(id) => (
          <select
            id={id}
            value={ac ? 'ngspice' : engine}
            disabled={ac}
            onChange={(e) => setEngine(e.target.value === 'mna' ? 'mna' : 'ngspice')}
            className="rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm disabled:opacity-60"
            title={ac ? t('El análisis AC solo está disponible con ngspice.') : undefined}
          >
            <option value="ngspice">{t('ngspice')}</option>
            <option value="mna">{t('MNA propio (rápido)')}</option>
          </select>
        )}
      </Labeled>
      <VariationSelect />
      {running ? (
        <button type="button" onClick={onStop} className="btn bg-red-600 text-white shadow-sm hover:bg-red-700">
          <Square size={14} /> {t('Detener')}
        </button>
      ) : (
        <button type="button" onClick={onRun} data-tour="run" className="btn bg-emerald-600 text-white shadow-sm hover:bg-emerald-700">
          <Play size={14} /> {t('Simular')}
        </button>
      )}
      {ac ? null : <DamageToggle />}
      <HeatToggle />
      <span role="status" className="text-xs text-slate-500">
        {status}
      </span>
    </>
  );
}

/** Errores y resultados del último análisis analógico. */
function AnalogBody() {
  const sim = useEditor((s) => s.simulation);
  const output = useEditor((s) => s.output);
  const stale = useEditor((s) => s.output !== null && s.output.circuitRevision !== s.circuitRevision);
  const advice = useAdvice();
  return (
    <>
      {sim.status === 'error' ? <SimulationError state={sim} /> : null}
      <DamagePanel />
      <AdvicePanel advice={advice} />
      {stale ? <p className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('El circuito cambió desde la última simulación: los resultados están desactualizados.')}</p> : null}
      <VariationSettings />
      {output ? <ResultSections output={output} dimmed={stale} /> : null}
      {!output && sim.status === 'idle' ? <p className="text-sm text-slate-500">{t('Elige el análisis y pulsa Simular.')}</p> : null}
    </>
  );
}

function withAnalysis(config: SimulationConfig, analysis: AnalysisChoice): SimulationConfig {
  if (analysis === 'tran') return { ...config, analysis, tran: config.tran ?? { ...DEFAULT_TRAN } };
  if (analysis === 'ac') return { ...config, analysis, ac: config.ac ?? { ...DEFAULT_AC } };
  if (analysis === 'digital') return { ...config, analysis, digital: config.digital ?? { ...DEFAULT_DIGITAL } };
  return { ...config, analysis };
}

function TranParams({ config, onChange }: { readonly config: SimulationConfig; readonly onChange: (c: SimulationConfig) => void }) {
  const tran = config.tran ?? DEFAULT_TRAN;
  return (
    <>
      <NumberField label={t('Paso')} value={tran.step} unit="s" onCommit={(step) => onChange({ ...config, tran: { ...tran, step } })} />
      <NumberField label={t('Tiempo final')} value={tran.stop} unit="s" onCommit={(stop) => onChange({ ...config, tran: { ...tran, stop } })} />
    </>
  );
}

function AcParams({ config, onChange }: { readonly config: SimulationConfig; readonly onChange: (c: SimulationConfig) => void }) {
  const ac = config.ac ?? DEFAULT_AC;
  return (
    <>
      <NumberField label={t('Frecuencia inicial')} value={ac.fStart} unit="Hz" onCommit={(fStart) => onChange({ ...config, ac: { ...ac, fStart } })} />
      <NumberField label={t('Frecuencia final')} value={ac.fStop} unit="Hz" onCommit={(fStop) => onChange({ ...config, ac: { ...ac, fStop } })} />
      <NumberField label={t('Puntos por década')} value={ac.points} unit="" onCommit={(points) => onChange({ ...config, ac: { ...ac, sweep: 'dec', points: Math.min(1000, Math.round(points)) } })} />
    </>
  );
}

type Section = 'results' | 'variation' | 'consumption' | 'thermal';

/** Resultados del circuito y, si los hay, los del barrido o Monte Carlo y las temperaturas. */
function ResultSections({ output, dimmed }: { readonly output: SimulationOutput; readonly dimmed: boolean }) {
  const variation = useEditor((s) => s.variationOutput);
  const components = useEditor((s) => s.history.present.components);
  const ambient = useEditor((s) => s.project.simulation.ambient);
  const thermal = useMemo(() => thermalReport(components, output.circuit, output.result, ambient, output.heat), [components, output, ambient]);
  const consumption = useMemo(() => circuitConsumption(components, output.circuit, output.result), [components, output]);
  const [chosen, setChosen] = useState<Section | null>(null);
  // Un barrido nuevo se enseña nada más terminar, salvo que se elija otra vista después.
  const [seen, setSeen] = useState(variation);
  if (seen !== variation) {
    setSeen(variation);
    setChosen(variation ? 'variation' : chosen === 'variation' ? null : chosen);
  }
  const sections: [Section, string][] = [['results', t('Resultados')]];
  if (variation) sections.push(['variation', variation.mode === 'sweep' ? t('Barrido') : t('Monte Carlo')]);
  if (consumption.supplies.length > 0) sections.push(['consumption', t('Consumo')]);
  if (thermal.length > 0) sections.push(['thermal', t('Temperatura')]);
  const section = sections.some(([id]) => id === chosen) ? chosen : variation ? 'variation' : 'results';
  let body: ReactNode;
  if (section === 'variation' && variation) body = <VariationView output={variation} />;
  else if (section === 'consumption') body = <ConsumptionView consumption={consumption} />;
  else if (section === 'thermal') body = <ThermalView rows={thermal} heat={output.heat} />;
  else body = <Results output={output} />;
  return (
    <div className={dimmed ? 'opacity-50' : undefined}>
      {sections.length > 1 ? (
        <div role="tablist" aria-label={t('Resultados de la simulación')} className="mb-2 flex gap-4 border-b border-slate-200 text-xs">
          {sections.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={section === id} onClick={() => setChosen(id)} className={`-mb-px border-b-2 px-0.5 pb-1 font-medium ${section === id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
              {label}
            </button>
          ))}
        </div>
      ) : null}
      {body}
    </div>
  );
}

function Results({ output }: { readonly output: SimulationOutput }) {
  return (
    <div>
      {output.result.analysis === 'op' ? <OperatingPoint output={output} /> : <Waveforms output={output} />}
      {output.spice ? (
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-slate-500">{t('Netlist SPICE enviada a ngspice')}</summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded bg-slate-100 p-2 text-[11px]">{output.spice}</pre>
        </details>
      ) : null}
    </div>
  );
}

function OperatingPoint({ output }: { readonly output: SimulationOutput }) {
  const signals = signalsOf(output.circuit);
  const currents = Object.entries(output.result.currents);
  const components = useEditor((s) => s.history.present.components);
  const leds = components.filter((c) => c.typeId === 'semiconductor.led');
  const diodes = opDiodeCurrents(output.circuit, output.result);
  const indicators = opIndicators(output.circuit, output.result);
  const actuators = components.filter((c) => indicators.has(c.id));
  const columns = 3 + (leds.length > 0 ? 1 : 0) + (actuators.length > 0 ? 1 : 0);
  return (
    <div className={`grid grid-cols-1 gap-4 ${columns === 5 ? 'md:grid-cols-5' : columns === 4 ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
      {leds.length > 0 ? <LedTable leds={leds} currentOf={(id) => diodes.get(id) ?? 0} /> : null}
      {actuators.length > 0 ? <ActuatorTable actuators={actuators} valueOf={(id) => indicators.get(id) ?? 0} /> : null}
      <ValueTable title={t('Instrumentos')} rows={signals.filter((s) => s.fromInstrument).map((s) => [s.label, formatEngineering(signalValues(output.circuit, output.result, s.id)?.[0] ?? Number.NaN, s.unit, 5)])} empty={t('Sin instrumentos: añade un voltímetro o un amperímetro.')} />
      <ValueTable title={t('Tensiones de red')} rows={signals.filter((s) => !s.fromInstrument).map((s) => [s.label, formatEngineering(signalValues(output.circuit, output.result, s.id)?.[0] ?? Number.NaN, 'V', 5)])} empty="—" />
      <ValueTable title={t('Corrientes de rama')} rows={currents.map(([name, v]) => [`I(${name.replace(/^[A-Z]_/, '')})`, formatEngineering(v[0] ?? Number.NaN, 'A', 5)])} empty="—" />
    </div>
  );
}

function ValueTable({ title, rows, empty }: { readonly title: string; readonly rows: readonly (readonly [string, string])[]; readonly empty: string }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-500">{empty}</p>
      ) : (
        <table className="w-full font-mono text-xs">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k} className="border-b border-slate-100">
                <td className="py-0.5 pr-2 text-slate-600">{k}</td>
                <td className="py-0.5 text-right text-slate-900" data-reading={k}>
                  {v}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

type WaveView = 'plots' | 'scope' | 'fft' | 'stations';
const WAVE_VIEWS: readonly (readonly [WaveView, string])[] = [
  ['plots', t('Gráficas')],
  ['scope', t('Osciloscopio')],
  ['fft', t('Espectro (FFT)')],
];
/** Solo si el circuito tiene antenas con emisoras. */
const STATIONS_VIEW: (typeof WAVE_VIEWS)[number] = ['stations', t('Emisoras')];

function Waveforms({ output }: { readonly output: SimulationOutput }) {
  const all = useMemo(() => signalsOf(output.circuit), [output.circuit]);
  const [selected, setSelected] = useState<readonly string[]>(() => defaultSignals(output.circuit));
  const [view, setView] = useState<WaveView>('plots');
  const axis = output.result.axis ?? new Float64Array();
  const isAc = output.result.analysis === 'ac';
  const views = stationsOf(output.circuit).length > 0 ? [...WAVE_VIEWS, STATIONS_VIEW] : WAVE_VIEWS;
  const chosen = all.filter((s) => selected.includes(s.id));
  const color = (s: Signal): string => SERIES_COLORS[all.indexOf(s) % SERIES_COLORS.length] ?? '#000';
  const first = chosen[0] ?? null;
  const firstValues = first ? signalValues(output.circuit, output.result, first.id) : undefined;

  const plots: { label: string; unit: string; series: Series[] }[] = [];
  const bodes: { signal: Signal; metrics: BodeMetrics }[] = [];
  if (isAc) {
    const mags: Series[] = [];
    const phases: Series[] = [];
    for (const s of chosen) {
      const re = signalValues(output.circuit, output.result, s.id);
      const im = signalImag(output.circuit, output.result, s.id);
      if (!re || !im) continue;
      const b = bode(re, im);
      mags.push({ name: s.label, color: color(s), x: axis, y: b.db });
      phases.push({ name: s.label, color: color(s), x: axis, y: b.phase });
      bodes.push({ signal: s, metrics: bodeMetrics(axis, b.db, b.phase) });
    }
    plots.push({ label: t('Magnitud (dB)'), unit: 'dB', series: mags }, { label: t('Fase (°)'), unit: '°', series: phases });
  } else {
    for (const unit of ['V', 'A'] as const) {
      const series = chosen
        .filter((s) => s.unit === unit)
        .flatMap((s) => {
          const y = signalValues(output.circuit, output.result, s.id);
          return y ? [{ name: s.label, color: color(s), x: axis, y }] : [];
        });
      if (series.length > 0) plots.push({ label: unit === 'V' ? t('Tensión') : t('Corriente'), unit, series });
    }
  }

  const scopeInitial = useMemo((): readonly [string | null, string | null] => {
    const ids = defaultSignals(output.circuit).filter((id) => all.find((s) => s.id === id)?.unit === 'V');
    return [ids[0] ?? null, ids[1] ?? null];
  }, [output.circuit, all]);

  return (
    <div className="space-y-2">
      {isAc ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label={t('Vista de las formas de onda')} className="inline-flex rounded-md border border-slate-300 p-0.5 text-xs">
            {views.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`rounded px-2 py-0.5 ${view === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {label}
              </button>
            ))}
          </div>
          {view === 'plots' && first && firstValues ? <ListenButton id={`plot:${first.id}`} axis={axis} values={firstValues} label={first.label} /> : null}
        </div>
      )}
      {view === 'scope' && !isAc ? <ScopeView output={output} signals={all} initial={scopeInitial} /> : null}
      {view === 'fft' && !isAc ? <SpectrumView output={output} signals={all} initial={first?.id ?? scopeInitial[0]} /> : null}
      {view === 'stations' && !isAc ? <StationsView output={output} signals={all} initial={listeningPoint(output) ?? first?.id ?? null} /> : null}
      {view === 'plots' || isAc ? (
        <div className="flex gap-3">
          <fieldset className="w-44 shrink-0 space-y-0.5 text-xs">
            <legend className="mb-1 font-semibold uppercase tracking-wide text-slate-500">{t('Señales')}</legend>
            {all.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={selected.includes(s.id)}
                  onChange={(e) => setSelected(e.target.checked ? [...selected, s.id] : selected.filter((x) => x !== s.id))}
                />
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: color(s) }} />
                <span className={s.fromInstrument ? 'font-medium' : ''}>{s.label}</span>
              </label>
            ))}
          </fieldset>
          <div className="min-w-0 flex-1 space-y-2">
            {plots.length === 0 ? <p className="text-sm text-slate-500">{t('Marca alguna señal para verla.')}</p> : null}
            {isAc && bodes.length > 0 ? <BodeTable rows={bodes} /> : null}
            {plots.map((p) => (
              <div key={p.label}>
                <h3 className="text-xs font-medium text-slate-600">{p.label}</h3>
                <Plot series={p.series} xUnit={isAc ? 'Hz' : 's'} yUnit={p.unit} logX={isAc && output.result.analysis === 'ac'} height={plots.length > 1 ? 150 : 190} label={t('Gráfica de {0}', { 0: p.label.toLowerCase() })} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Donde se escucha la radio: el primer auricular del circuito. */
function listeningPoint(output: SimulationOutput): string | null {
  const i = output.circuit.probes.findIndex((p) => p.kind === 'voltage' && output.circuit.elements.some((e) => e.componentId === p.componentId && e.kind === 'R'));
  return i >= 0 ? `probe:${i}` : null;
}

/** Lectura del diagrama de Bode de cada señal: ganancia máxima y frecuencias de corte a −3 dB. */
function BodeTable({ rows }: { readonly rows: readonly { signal: Signal; metrics: BodeMetrics }[] }) {
  const hz = (v: number) => (Number.isFinite(v) ? formatEngineering(v, 'Hz', 4) : '—');
  return (
    <table className="w-full font-mono text-xs" aria-label={t('Lectura del diagrama de Bode')}>
      <thead>
        <tr className="text-left text-slate-500">
          <th className="font-normal">{t('Señal')}</th>
          <th className="font-normal">{t('Ganancia máx.')}</th>
          <th className="font-normal">{t('en')}</th>
          <th className="font-normal">{t('Corte inferior (−3 dB)')}</th>
          <th className="font-normal">{t('Corte superior (−3 dB)')}</th>
          <th className="font-normal">{t('Fase en el corte')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ signal, metrics: m }) => (
          <tr key={signal.id} className="border-b border-slate-100" data-bode={signal.label}>
            <td>{signal.label}</td>
            <td>{m.peakDb.toFixed(2)} {t('dB')}</td>
            <td>{hz(m.peakFrequency)}</td>
            <td>{hz(m.lowCutoff)}</td>
            <td data-bode-high>{hz(m.highCutoff)}</td>
            <td>{Number.isFinite(m.phaseAtCutoff) ? `${m.phaseAtCutoff.toFixed(1)}°` : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
