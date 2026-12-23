import { bodeMetrics, measure, statistics, type BodeMetrics } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { LOGIC_TEXT, digitalSignals, type DigitalSignal, type Wave } from '@elab/digital';
import type { ComponentInstance } from '@elab/schema';
import { t } from '../../app/i18n';
import type { DigitalOutput, LiveFrame, SimulationOutput } from '../../stores/editor-store';
import { digitalReadings } from '../../stores/digital';
import { bode, instrumentReadings, meterText, opDiodeCurrents, opIndicators, signalImag, signalValues, signalsOf, type Signal } from '../../stores/simulation';
import { formatJunction, thermalReport } from '../../stores/thermal';
import { METRIC_LABELS, defaultMetric, metricText, metricUnit, type VariationOutput } from '../../stores/variation';
import { actuatorState, ledState } from '../editor/LivePanel';
import { stateLabel } from '../editor/analysis/ThermalView';
import { formatSimTime } from '../editor/sim-time';

/** Tablas y gráficas del informe, sacadas de los mismos resultados que enseña el editor. */

export interface ReportTable {
  readonly title: string;
  readonly head: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly note?: string;
}

export interface ReportSeries {
  readonly name: string;
  readonly x: Float64Array;
  readonly y: Float64Array;
}

export interface ReportChart {
  readonly title: string;
  readonly xUnit: string;
  readonly yUnit: string;
  readonly logX: boolean;
  readonly markers?: boolean;
  readonly series: readonly ReportSeries[];
}

export interface ReportTiming {
  readonly title: string;
  readonly signals: readonly DigitalSignal[];
  readonly waves: Readonly<Record<string, Wave>>;
  readonly stop: number;
}

export interface Measurements {
  /** Con qué análisis se midió. */
  readonly conditions: string;
  readonly tables: readonly ReportTable[];
  readonly charts: readonly ReportChart[];
  readonly timing: ReportTiming | null;
}

/** Filas de una tabla de mediciones: las de un circuito enorme no aportan nada en papel. */
const MAX_ROWS = 40;
/** Señales por gráfica: más curvas juntas no se distinguen, y menos en blanco y negro. */
export const SERIES_PER_CHART = 4;

function table(title: string, head: readonly string[], rows: readonly (readonly string[])[]): ReportTable[] {
  if (rows.length === 0) return [];
  const extra = rows.length - MAX_ROWS;
  return [{ title, head, rows: rows.slice(0, MAX_ROWS), ...(extra > 0 ? { note: t('Hay {0} filas más que no se muestran.', { 0: extra }) } : {}) }];
}

/** Una gráfica, o varias seguidas si hay demasiadas señales para una. */
function charts(base: Omit<ReportChart, 'series'>, series: readonly ReportSeries[]): ReportChart[] {
  const out: ReportChart[] = [];
  for (let i = 0; i < series.length; i += SERIES_PER_CHART) out.push({ ...base, series: series.slice(i, i + SERIES_PER_CHART) });
  return out;
}

const LED = 'semiconductor.led';

function ledRows(components: readonly ComponentInstance[], currentOf: (id: string) => number): string[][] {
  return components.filter((c) => c.typeId === LED).map((c) => [c.ref, formatEngineering(Math.max(0, currentOf(c.id)), 'A', 3), ledState(currentOf(c.id))]);
}

const ledTable = (rows: readonly (readonly string[])[]) => table(t('LED'), [t('Pieza'), t('Corriente'), t('Estado')], rows);
const actuatorTable = (rows: readonly (readonly string[])[]) => table(t('Actuadores'), [t('Pieza'), t('Estado')], rows);

export interface AnalogInput {
  readonly output: SimulationOutput;
  readonly variation: VariationOutput | null;
  readonly components: readonly ComponentInstance[];
  readonly ambient: number | undefined;
  /** Señales elegidas para el transitorio y la respuesta en frecuencia. */
  readonly signals: readonly string[];
}

export function analogMeasurements(input: AnalogInput): Measurements {
  const { output, variation, components, ambient } = input;
  const { circuit, result } = output;
  const chosen = signalsOf(circuit).filter((s) => input.signals.includes(s.id));
  const engine = output.engine === 'mna' ? 'MNA' : 'ngspice';
  let main: Measurements;
  if (result.analysis === 'op') main = operatingPoint(output, components, engine);
  else if (result.analysis === 'ac') main = frequencyResponse(output, chosen, engine);
  else main = transient(output, components, chosen, engine);
  const varied = variation ? variationResults(variation, input.signals) : { tables: [], charts: [] };
  const heat = thermalReport(components, circuit, result, ambient, output.heat).map((r) => [r.ref, r.part, formatEngineering(r.watts, 'W', 3), formatJunction(r.junction), `${r.package.maxJunction} °C`, stateLabel(r)]);
  return {
    ...main,
    tables: [...main.tables, ...varied.tables, ...table(t('Temperatura de las piezas'), [t('Pieza'), t('Modelo'), t('Potencia'), t('Unión'), t('Máximo'), t('Estado')], heat)],
    charts: [...main.charts, ...varied.charts],
  };
}

function operatingPoint(output: SimulationOutput, components: readonly ComponentInstance[], engine: string): Measurements {
  const { circuit, result } = output;
  const signals = signalsOf(circuit);
  const value = (s: Signal) => formatEngineering(signalValues(circuit, result, s.id)?.[0] ?? Number.NaN, s.unit, 5);
  const diodes = opDiodeCurrents(circuit, result);
  const indicators = opIndicators(circuit, result);
  return {
    conditions: t('Punto de operación en continua (DC), con el motor {0}.', { 0: engine }),
    tables: [
      ...table(t('Instrumentos'), [t('Medida'), t('Valor')], signals.filter((s) => s.fromInstrument).map((s) => [s.label, value(s)])),
      ...table(t('Tensiones de red'), [t('Red'), t('Tensión')], signals.filter((s) => !s.fromInstrument).map((s) => [s.label, value(s)])),
      ...table(t('Corrientes de rama'), [t('Rama'), t('Corriente')], Object.entries(result.currents).map(([name, v]) => [`I(${name.replace(/^[A-Z]_/, '')})`, formatEngineering(v[0] ?? Number.NaN, 'A', 5)])),
      ...ledTable(ledRows(components, (id) => diodes.get(id) ?? 0)),
      ...actuatorTable(components.filter((c) => indicators.has(c.id)).map((c) => [c.ref, actuatorState(c, indicators.get(c.id) ?? 0)])),
    ],
    charts: [],
    timing: null,
  };
}

const EMPTY = new Float64Array();

function transient(output: SimulationOutput, components: readonly ComponentInstance[], chosen: readonly Signal[], engine: string): Measurements {
  const x = output.result.axis ?? EMPTY;
  const end = x[x.length - 1] ?? 0;
  const read = chosen.flatMap((s) => {
    const y = signalValues(output.circuit, output.result, s.id);
    return y ? [{ signal: s, y }] : [];
  });
  const rows = read.map(({ signal: s, y }) => {
    const m = measure(x, y, end / 2);
    const show = (v: number, unit: string = s.unit) => metricText(v, unit);
    return [s.label, show(m.mean), show(m.rms), show(m.peakToPeak), show(m.min), show(m.max), show(m.frequency, 'Hz')];
  });
  // Lo que marca cada multímetro, aunque su señal no se haya elegido.
  const meters = instrumentReadings(output.circuit, output.result);
  const of = (unit: Signal['unit'], title: string) => charts({ title, xUnit: 's', yUnit: unit, logX: false }, read.filter((r) => r.signal.unit === unit).map((r) => ({ name: r.signal.label, x, y: r.y })));
  const [measures] = table(t('Medidas de las señales'), [t('Señal'), t('Media'), t('Eficaz'), t('Pico a pico'), t('Mínimo'), t('Máximo'), t('Frecuencia')], rows);
  return {
    conditions: t('Transitorio de {0} ({1} puntos), con el motor {2}.', { 0: formatEngineering(end, 's', 4), 1: x.length, 2: engine }),
    tables: [
      ...(measures ? [{ ...measures, note: [t('Medido en la segunda mitad del transitorio, pasado el arranque.'), measures.note ?? ''].join(' ').trim() }] : []),
      ...table(t('Instrumentos'), [t('Pieza'), t('Lectura')], components.flatMap((c) => (meters.has(c.id) ? [[c.ref, meters.get(c.id) ?? '']] : []))),
    ],
    charts: [...of('V', t('Tensión en el tiempo')), ...of('A', t('Corriente en el tiempo'))],
    timing: null,
  };
}

function frequencyResponse(output: SimulationOutput, chosen: readonly Signal[], engine: string): Measurements {
  const x = output.result.axis ?? EMPTY;
  const read = chosen.flatMap((s) => {
    const re = signalValues(output.circuit, output.result, s.id);
    const im = signalImag(output.circuit, output.result, s.id);
    if (!re || !im) return [];
    const b = bode(re, im);
    return [{ name: s.label, ...b, metrics: bodeMetrics(x, b.db, b.phase) }];
  });
  const hz = (v: number) => metricText(v, 'Hz');
  const row = (name: string, m: BodeMetrics) => [name, metricText(m.peakDb, 'dB'), hz(m.peakFrequency), hz(m.lowCutoff), hz(m.highCutoff), Number.isFinite(m.phaseAtCutoff) ? `${m.phaseAtCutoff.toFixed(1)}°` : '—'];
  return {
    conditions: t('Respuesta en frecuencia de {0} a {1}, con el motor {2}.', { 0: formatEngineering(x[0] ?? 0, 'Hz', 4), 1: formatEngineering(x[x.length - 1] ?? 0, 'Hz', 4), 2: engine }),
    tables: table(t('Lectura del diagrama de Bode'), [t('Señal'), t('Ganancia máx.'), t('Frecuencia'), t('Corte inferior (−3 dB)'), t('Corte superior (−3 dB)'), t('Fase en el corte')], read.map((r) => row(r.name, r.metrics))),
    charts: [
      ...charts({ title: t('Magnitud (dB)'), xUnit: 'Hz', yUnit: 'dB', logX: true }, read.map((r) => ({ name: r.name, x, y: r.db }))),
      ...charts({ title: t('Fase (°)'), xUnit: 'Hz', yUnit: '°', logX: true }, read.map((r) => ({ name: r.name, x, y: r.phase }))),
    ],
    timing: null,
  };
}

/** Barrido o Monte Carlo de la primera señal elegida, con la medida que el editor enseña primero. */
function variationResults(v: VariationOutput, chosen: readonly string[]): Pick<Measurements, 'tables' | 'charts'> {
  const signal = v.signals.find((s) => chosen.includes(s.id)) ?? v.signals[0];
  if (!signal) return { tables: [], charts: [] };
  const metric = defaultMetric(v, signal.id);
  const unit = metricUnit(metric, signal);
  const valueOf = (run: VariationOutput['nominal']) => run.metrics.get(signal.id)?.[metric] ?? Number.NaN;
  const name = `${signal.label}: ${METRIC_LABELS[metric]}`;
  if (v.sweep) {
    const { label, unit: xUnit, log } = v.sweep;
    const points = v.runs.map((r) => [r.value ?? Number.NaN, valueOf(r)] as const).sort((a, b) => a[0] - b[0]);
    return {
      tables: table(t('Valores del barrido'), [label, name], points.map(([x, y]) => [formatEngineering(x, xUnit, 4), metricText(y, unit)])),
      charts: [{ title: t('{0} según {1}', { 0: name, 1: label }), xUnit, yUnit: unit, logX: log, markers: true, series: [{ name, x: Float64Array.from(points, (p) => p[0]), y: Float64Array.from(points, (p) => p[1]) }] }],
    };
  }
  const s = statistics(v.runs.map(valueOf));
  if (s.count === 0) return { tables: [], charts: [] };
  const rows: [string, number][] = [
    [t('Sin tolerancias'), valueOf(v.nominal)],
    [t('Media'), s.mean],
    [t('Desviación típica'), s.deviation],
    [t('Mínimo'), s.min],
    [t('Máximo'), s.max],
  ];
  return { tables: table(t('Monte Carlo con {0} circuitos', { 0: v.runs.length }), [name, t('Valor')], rows.map(([k, x]) => [k, metricText(x, unit)])), charts: [] };
}

export function digitalMeasurements(output: DigitalOutput): Measurements {
  const readings = digitalReadings(output.circuit, output.result);
  const finals = output.circuit.devices.flatMap((d) => (readings.has(d.componentId) ? [[d.ref, readings.get(d.componentId) ?? '']] : []));
  const { table: truth, result } = output;
  const signals = digitalSignals(output.circuit);
  return {
    conditions: t('Simulación digital de {0}.', { 0: formatEngineering(result.stop / 1e9, 's', 4) }),
    tables: [
      // Todas las combinaciones: una tabla de verdad a medias no demuestra nada.
      ...(truth ? [{ title: t('Tabla de verdad'), head: [...truth.inputs, ...truth.outputs], rows: truth.rows.map((r) => [...r.in.map(String), ...r.out.map((v) => LOGIC_TEXT[v])]) }] : []),
      ...table(t('Valores al final de la simulación'), [t('Pieza'), t('Valor')], finals),
    ],
    charts: [],
    timing: signals.length > 0 ? { title: t('Cronograma de las señales digitales'), signals, waves: result.waves, stop: result.stop } : null,
  };
}

/** Lecturas de un instante de la simulación en tiempo real. */
export function liveMeasurements(frame: LiveFrame, components: readonly ComponentInstance[]): Measurements {
  const probes = frame.circuit.probes.map((p, i) => [p.label, meterText(frame.probes[i] ?? Number.NaN, p.kind === 'current' ? 'A' : 'V', p.meter)]);
  return {
    conditions: t('Lecturas en tiempo real en el instante t = {0}.', { 0: formatSimTime(frame.time) }),
    tables: [
      ...table(t('Instrumentos'), [t('Medida'), t('Valor')], probes),
      ...ledTable(ledRows(components, (id) => frame.diodeCurrents[id] ?? 0)),
      ...actuatorTable(components.filter((c) => frame.indicators[c.id] !== undefined).map((c) => [c.ref, actuatorState(c, frame.indicators[c.id] ?? 0)])),
    ],
    charts: [],
    timing: null,
  };
}
