import { formatEngineering, parseEngineering } from '@elab/component-sdk';
import { Calculator } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { AppHeader } from '../../components/AppHeader';
import { Plot } from '../../components/Plot';
import {
  COLOR_INFO,
  astable555,
  astable555Design,
  bandOptions,
  bandsForResistance,
  dividerR1,
  monostable555,
  nearestStandard,
  rcBode,
  rcCutoff,
  rcResistorFor,
  rcResponse,
  resistorFromBands,
  voltageDivider,
  type BandColor,
  type BandCount,
  type ESeries,
  type FilterKind,
} from './calculators';

const fmt = (v: number, unit: string, digits = 4): string => (Number.isFinite(v) ? formatEngineering(v, unit, digits) : '—');
const pct = (v: number): string => `${(v * 100).toLocaleString('es', { maximumFractionDigits: 1 })} %`;

const SECTIONS = [
  { id: 'colores', title: 'Código de colores' },
  { id: 'divisor', title: 'Divisor de tensión' },
  { id: 'temporizador-555', title: 'Temporizador 555' },
  { id: 'filtro-rc', title: 'Filtro RC' },
] as const;

/** Página de calculadoras: código de colores, divisor, 555 y filtros RC. */
export function CalculatorsPage() {
  return (
    <div className="min-h-screen">
      <AppHeader section="tools" />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
        <header className="card animate-slide-up flex items-start gap-4 bg-gradient-to-br from-blue-50 to-transparent p-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Calculator size={26} />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Calculadoras</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Los cálculos de todos los días al montar un circuito. Escribe los valores con prefijos (<code>4k7</code>, <code>100n</code>, <code>2u2</code>) y el resultado se actualiza al momento.
            </p>
            <nav aria-label="Calculadoras" className="mt-3 flex flex-wrap gap-2 text-sm">
              {SECTIONS.map((s) => (
                <a key={s.id} href={`#/calculadoras`} onClick={(e) => (e.preventDefault(), document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' }))} className="rounded-full border border-slate-300 px-3 py-1 text-slate-700 hover:bg-slate-100">
                  {s.title}
                </a>
              ))}
            </nav>
          </div>
        </header>
        <div className="grid gap-6 lg:grid-cols-2">
          <ColorCode />
          <Divider />
          <Timer555 />
          <RcFilter />
        </div>
      </main>
    </div>
  );
}

// ───────────────────────── Piezas comunes ─────────────────────────

function Card({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="card scroll-mt-20 space-y-4 p-5">
      <h2 id={`${id}-titulo`} className="text-lg font-semibold text-slate-900">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Campo numérico que acepta prefijos SI; `value` es el texto y `parsed` su valor. */
function useValue(initial: string, unit: string): { readonly text: string; readonly set: (t: string) => void; readonly value: number; readonly unit: string } {
  const [text, set] = useState(initial);
  const v = parseEngineering(text, unit);
  return { text, set, value: v === null ? Number.NaN : v, unit };
}

function Field({ label, field, hint, optional = false }: { readonly label: string; readonly field: ReturnType<typeof useValue>; readonly hint?: string; readonly optional?: boolean }) {
  const id = useId();
  const invalid = !(optional && field.text.trim() === '') && (!Number.isFinite(field.value) || field.value <= 0);
  return (
    <div className="block text-sm">
      <label htmlFor={id} className="text-slate-700">
        {label}
      </label>
      <span className="mt-1 flex items-center gap-1">
        <input
          id={id}
          value={field.text}
          onChange={(e) => field.set(e.target.value)}
          inputMode="decimal"
          aria-invalid={invalid}
          className={`w-full rounded border bg-surface px-2 py-1 font-mono text-slate-900 ${invalid ? 'border-red-400' : 'border-slate-300'}`}
        />
        <span className="w-6 text-slate-500" aria-hidden="true">
          {field.unit}
        </span>
      </span>
      {hint ? <span className="mt-0.5 block text-xs text-slate-500">{hint}</span> : null}
    </div>
  );
}

function Results({ label, rows }: { readonly label: string; readonly rows: readonly (readonly [string, string])[] }) {
  return (
    <dl aria-label={label} className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded bg-slate-50 p-3 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-slate-600">{k}</dt>
          <dd className="font-mono font-medium text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { readonly label: string; readonly value: T; readonly options: readonly (readonly [T, string])[]; readonly onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-md border border-slate-300 p-0.5 text-sm">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`rounded px-2.5 py-1 ${value === v ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── Código de colores ─────────────────────────

const DEFAULT_BANDS: Readonly<Record<BandCount, BandColor[]>> = {
  4: ['amarillo', 'violeta', 'rojo', 'oro'],
  5: ['marron', 'negro', 'negro', 'rojo', 'marron'],
  6: ['marron', 'negro', 'negro', 'rojo', 'marron', 'marron'],
};

const BAND_NAMES = (count: BandCount): string[] =>
  count === 4 ? ['1.ª cifra', '2.ª cifra', 'Multiplicador', 'Tolerancia'] : ['1.ª cifra', '2.ª cifra', '3.ª cifra', 'Multiplicador', 'Tolerancia', 'Coef. temperatura'].slice(0, count);

function ColorCode() {
  const [count, setCount] = useState<BandCount>(4);
  const [bands, setBands] = useState<BandColor[]>(DEFAULT_BANDS[4]);
  const target = useValue('4k7', 'Ω');
  const [tolerance, setTolerance] = useState(5);
  const value = resistorFromBands(bands);
  const fromValue = Number.isFinite(target.value) ? bandsForResistance(target.value, count, tolerance) : null;
  const toleranceOptions = bandOptions(count, count === 4 ? 3 : 4).map((c) => COLOR_INFO[c].tolerance ?? 20);

  const changeCount = (c: BandCount) => {
    setCount(c);
    setBands(DEFAULT_BANDS[c]);
  };

  return (
    <Card id="colores" title="Código de colores">
      <Segmented<'4' | '5' | '6'> label="Número de bandas" value={String(count) as '4' | '5' | '6'} options={[['4', '4 bandas'], ['5', '5 bandas'], ['6', '6 bandas']]} onChange={(v) => changeCount(Number(v) as BandCount)} />
      <ResistorDrawing bands={bands} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {BAND_NAMES(count).map((name, i) => (
          <label key={name} className="block text-sm">
            <span className="text-slate-700">
              Banda {i + 1}: {name}
            </span>
            <select
              value={bands[i]}
              onChange={(e) => setBands(bands.map((b, j) => (j === i ? (e.target.value as BandColor) : b)))}
              className="mt-1 w-full rounded border border-slate-300 bg-surface px-1 py-1 text-slate-900"
            >
              {bandOptions(count, i).map((c) => (
                <option key={c} value={c}>
                  {COLOR_INFO[c].name}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <Results
        label="Valor de la resistencia"
        rows={
          value
            ? [
                ['Resistencia', fmt(value.ohms, 'Ω')],
                ['Tolerancia', `± ${value.tolerance.toLocaleString('es')} % (${fmt(value.ohms * (1 - value.tolerance / 100), 'Ω')} a ${fmt(value.ohms * (1 + value.tolerance / 100), 'Ω')})`],
                ...(value.tempco === undefined ? [] : [['Coef. de temperatura', `${value.tempco} ppm/K`] as const]),
                ['Serie E12 más cercana', fmt(nearestStandard(value.ohms, 'E12'), 'Ω')],
              ]
            : [['Resistencia', 'combinación no válida']]
        }
      />
      <div className="space-y-2 border-t border-slate-200 pt-3">
        <p className="text-sm font-medium text-slate-800">Del valor a los colores</p>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Valor" field={target} />
          <label className="block text-sm">
            <span className="text-slate-700">Tolerancia</span>
            <select value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="mt-1 w-full rounded border border-slate-300 bg-surface px-1 py-1 text-slate-900">
              {toleranceOptions.map((t) => (
                <option key={t} value={t}>
                  ± {t.toLocaleString('es')} %
                </option>
              ))}
            </select>
          </label>
        </div>
        {fromValue ? (
          <div className="flex flex-wrap items-center gap-3">
            <ResistorDrawing bands={fromValue} small />
            <span className="text-sm text-slate-700" aria-label="Colores del valor">
              {fromValue.map((c) => COLOR_INFO[c].name).join(' · ')}
            </span>
            <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setBands(fromValue)}>
              Ver arriba
            </button>
          </div>
        ) : (
          <p className="text-sm text-amber-800">
            {Number.isFinite(target.value) && target.value > 0
              ? `Ese valor no cabe en ${count} bandas. El valor comercial más cercano es ${fmt(nearestStandard(target.value, count === 4 ? 'E24' : 'E96'), 'Ω')}.`
              : 'Escribe un valor válido, por ejemplo 4k7.'}
          </p>
        )}
      </div>
    </Card>
  );
}

function ResistorDrawing({ bands, small = false }: { readonly bands: readonly BandColor[]; readonly small?: boolean }) {
  const width = small ? 140 : 280;
  const scale = width / 280;
  const n = bands.length;
  // La última banda (tolerancia o coeficiente) va algo separada, como en las resistencias reales.
  const xs = bands.map((_, i) => (i < n - 1 ? 80 + i * 26 : 80 + (n - 2) * 26 + 40));
  return (
    <svg viewBox="0 0 280 60" width={width} height={60 * scale} role="img" aria-label={`Resistencia con bandas ${bands.map((b) => COLOR_INFO[b].name).join(', ')}`}>
      <line x1="0" y1="30" x2="280" y2="30" stroke="#9ca3af" strokeWidth="4" />
      <rect x="55" y="10" width="170" height="40" rx="16" fill="#e8d3a6" stroke="#b49863" />
      {bands.map((b, i) => (b === 'ninguno' ? null : <rect key={i} x={xs[i]} y="10" width="12" height="40" fill={COLOR_INFO[b].hex} stroke={b === 'blanco' ? '#9ca3af' : 'none'} />))}
    </svg>
  );
}

// ───────────────────────── Divisor ─────────────────────────

function Divider() {
  const [mode, setMode] = useState<'vout' | 'r1'>('vout');
  const vin = useValue('12', 'V');
  const r1 = useValue('10k', 'Ω');
  const r2 = useValue('4k7', 'Ω');
  const vout = useValue('3,3', 'V');
  const load = useValue('', 'Ω');
  const [series, setSeries] = useState<ESeries>('E12');

  let rows: [string, string][];
  if (mode === 'vout') {
    const rl = Number.isFinite(load.value) && load.value > 0 ? load.value : undefined;
    const d = voltageDivider(vin.value, r1.value, r2.value, rl);
    rows = [
      ['Vout', fmt(d.vout, 'V')],
      ['Corriente', fmt(d.current, 'A')],
      ['Potencia en R1', fmt(d.p1, 'W')],
      ['Potencia en R2', fmt(d.p2, 'W')],
      ['Resistencia de salida', fmt(d.rth, 'Ω')],
    ];
  } else {
    const ideal = dividerR1(vin.value, vout.value, r2.value);
    const std = nearestStandard(ideal, series);
    const real = voltageDivider(vin.value, std, r2.value).vout;
    rows = [
      ['R1 exacta', fmt(ideal, 'Ω')],
      [`R1 comercial (${series})`, fmt(std, 'Ω')],
      ['Vout con la comercial', `${fmt(real, 'V')} (${Number.isFinite(real) ? ((100 * (real - vout.value)) / vout.value).toLocaleString('es', { maximumFractionDigits: 2, signDisplay: 'always' }) : '—'} %)`],
    ];
  }

  return (
    <Card id="divisor" title="Divisor de tensión">
      <Segmented label="Qué calcular" value={mode} options={[['vout', 'Calcular Vout'], ['r1', 'Calcular R1']]} onChange={setMode} />
      <svg viewBox="0 0 220 120" className="h-28 w-auto" role="img" aria-label="Esquema: Vin, R1 arriba, R2 abajo y Vout entre ambas">
        <g stroke="currentColor" fill="none" strokeWidth="2" className="text-slate-600">
          <path d="M30 10 V110 M30 10 H110 V25 M110 55 V65 M110 95 V110 H30 M110 60 H170" />
          <rect x="100" y="25" width="20" height="30" />
          <rect x="100" y="65" width="20" height="30" />
        </g>
        <g className="fill-slate-700 text-[11px]">
          <text x="4" y="64">Vin</text>
          <text x="126" y="44">R1</text>
          <text x="126" y="84">R2</text>
          <text x="174" y="64">Vout</text>
        </g>
      </svg>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Field label="Vin" field={vin} />
        {mode === 'vout' ? <Field label="R1" field={r1} /> : <Field label="Vout deseada" field={vout} />}
        <Field label="R2" field={r2} />
        {mode === 'vout' ? <Field label="Carga (opcional)" field={load} hint="En paralelo con R2" optional /> : null}
        {mode === 'r1' ? (
          <label className="block text-sm">
            <span className="text-slate-700">Serie comercial</span>
            <select value={series} onChange={(e) => setSeries(e.target.value as ESeries)} className="mt-1 w-full rounded border border-slate-300 bg-surface px-1 py-1 text-slate-900">
              <option value="E12">E12 (10 %)</option>
              <option value="E24">E24 (5 %)</option>
              <option value="E96">E96 (1 %)</option>
            </select>
          </label>
        ) : null}
      </div>
      <Results label="Resultado del divisor" rows={rows} />
      <p className="text-xs text-slate-500">Vout = Vin · R2 / (R1 + R2). Con carga, R2 se sustituye por R2 ∥ Rcarga: por eso la salida baja si la carga es pequeña.</p>
    </Card>
  );
}

// ───────────────────────── 555 ─────────────────────────

function Timer555() {
  const [mode, setMode] = useState<'astable' | 'design' | 'mono'>('astable');
  const r1 = useValue('1k', 'Ω');
  const r2 = useValue('10k', 'Ω');
  const c = useValue('10u', 'F');
  const f = useValue('1k', 'Hz');
  const duty = useValue('60', '%');
  const r = useValue('100k', 'Ω');

  let rows: [string, string][];
  if (mode === 'astable') {
    const a = astable555(r1.value, r2.value, c.value);
    rows = [
      ['Frecuencia', fmt(a.frequency, 'Hz')],
      ['Periodo', fmt(a.period, 's')],
      ['Tiempo en alto', fmt(a.high, 's')],
      ['Tiempo en bajo', fmt(a.low, 's')],
      ['Ciclo de trabajo', Number.isFinite(a.duty) ? pct(a.duty) : '—'],
    ];
  } else if (mode === 'design') {
    const d = astable555Design(f.value, duty.value / 100, c.value);
    rows = d
      ? [
          ['R1', `${fmt(d.r1, 'Ω')} → E24: ${fmt(nearestStandard(d.r1, 'E24'), 'Ω')}`],
          ['R2', `${fmt(d.r2, 'Ω')} → E24: ${fmt(nearestStandard(d.r2, 'E24'), 'Ω')}`],
          ['Frecuencia con las E24', fmt(astable555(nearestStandard(d.r1, 'E24'), nearestStandard(d.r2, 'E24'), c.value).frequency, 'Hz')],
        ]
      : [['Resultado', 'El ciclo de trabajo debe estar entre 50 % y 100 % (con este montaje el tiempo en alto siempre es mayor).']];
  } else {
    rows = [['Duración del pulso', fmt(monostable555(r.value, c.value), 's')]];
  }

  return (
    <Card id="temporizador-555" title="Temporizador 555">
      <Segmented
        label="Modo del 555"
        value={mode}
        options={[
          ['astable', 'Astable'],
          ['design', 'Diseñar astable'],
          ['mono', 'Monoestable'],
        ]}
        onChange={setMode}
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {mode === 'astable' ? (
          <>
            <Field label="R1" field={r1} />
            <Field label="R2" field={r2} />
          </>
        ) : null}
        {mode === 'design' ? (
          <>
            <Field label="Frecuencia" field={f} />
            <Field label="Ciclo de trabajo" field={duty} />
          </>
        ) : null}
        {mode === 'mono' ? <Field label="R" field={r} /> : null}
        <Field label="C" field={c} />
      </div>
      <Results label="Resultado del 555" rows={rows} />
      <p className="text-xs text-slate-500">
        {mode === 'mono'
          ? 'Monoestable: t = ln 3 · R · C ≈ 1,1 R C.'
          : 'Astable: el condensador se carga por R1 + R2 y se descarga por R2, entre 1/3 y 2/3 de Vcc. t alto = 0,693 (R1 + R2) C; t bajo = 0,693 R2 C.'}
      </p>
    </Card>
  );
}

// ───────────────────────── Filtro RC ─────────────────────────

function RcFilter() {
  const [kind, setKind] = useState<FilterKind>('low-pass');
  const [mode, setMode] = useState<'fc' | 'r'>('fc');
  const r = useValue('1k', 'Ω');
  const c = useValue('100n', 'F');
  const fcTarget = useValue('1k', 'Hz');
  const f = useValue('10k', 'Hz');

  const rValue = mode === 'fc' ? r.value : rcResistorFor(fcTarget.value, c.value);
  const fc = rcCutoff(rValue, c.value);
  const at = rcResponse(kind, fc, f.value);
  const bode = Number.isFinite(fc) && fc > 0 ? rcBode(kind, fc) : null;

  return (
    <Card id="filtro-rc" title="Filtro RC">
      <div className="flex flex-wrap gap-2">
        <Segmented
          label="Tipo de filtro"
          value={kind}
          options={[
            ['low-pass', 'Paso bajo'],
            ['high-pass', 'Paso alto'],
          ]}
          onChange={setKind}
        />
        <Segmented
          label="Qué calcular en el filtro"
          value={mode}
          options={[
            ['fc', 'Calcular fc'],
            ['r', 'Calcular R'],
          ]}
          onChange={setMode}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {mode === 'fc' ? <Field label="R" field={r} /> : <Field label="fc deseada" field={fcTarget} />}
        <Field label="C" field={c} />
        <Field label="Frecuencia de prueba" field={f} />
      </div>
      <Results
        label="Resultado del filtro"
        rows={[
          ...(mode === 'r' ? [['R', `${fmt(rValue, 'Ω')} → E24: ${fmt(nearestStandard(rValue, 'E24'), 'Ω')}`] as [string, string]] : []),
          ['Frecuencia de corte', fmt(fc, 'Hz')],
          ['Constante de tiempo τ', fmt(rValue * c.value, 's')],
          [`A ${fmt(f.value, 'Hz', 3)}`, Number.isFinite(at.db) ? `${at.db.toLocaleString('es', { maximumFractionDigits: 1 })} dB · ganancia ${at.gain.toLocaleString('es', { maximumFractionDigits: 3 })} · fase ${at.phase.toLocaleString('es', { maximumFractionDigits: 1 })}°` : '—'],
        ]}
      />
      {bode ? (
        <div className="paper rounded border border-slate-200">
          <Plot label="Diagrama de Bode del filtro (ganancia)" xUnit="Hz" yUnit="dB" logX height={180} series={[{ name: 'Ganancia', color: '#2563eb', x: bode.f, y: bode.db }]} />
        </div>
      ) : null}
      <p className="text-xs text-slate-500">fc = 1 / (2π R C). En la frecuencia de corte la salida cae 3 dB (70,7 %) y la pendiente es de 20 dB por década.</p>
    </Card>
  );
}
