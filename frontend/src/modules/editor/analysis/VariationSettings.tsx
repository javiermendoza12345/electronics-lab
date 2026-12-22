import type { Variation } from '@elab/schema';
import { Shuffle } from 'lucide-react';
import { useMemo } from 'react';
import { resolveType } from '../../../app/catalog';
import { t } from '../../../app/i18n';
import { DEFAULT_MONTE_CARLO, defaultSweep, sweepTargets, type MonteCarloConfig, type SweepConfig } from '../../../stores/variation';
import { useEditor } from '../editor-context';
import { Labeled, NumberField } from '../fields';

type Mode = Variation['mode'];

const MODE_LABELS: Readonly<Record<Mode, string>> = { none: t('Una vez'), sweep: t('Barrido de un valor'), montecarlo: t('Monte Carlo (tolerancias)') };

/** Cuántas veces se simula: el circuito tal cual, barriendo un valor o con tolerancias al azar. */
export function VariationSelect() {
  const config = useEditor((s) => s.project.simulation);
  const setConfig = useEditor((s) => s.setSimulationConfig);
  const running = useEditor((s) => s.simulation.status === 'running');
  const components = useEditor((s) => s.history.present.components);
  const choose = (mode: Mode) => {
    const targets = sweepTargets(components, resolveType);
    const first = targets[0];
    const variation: Variation = { ...config.variation, mode };
    if (mode === 'sweep' && first && !targets.some((x) => x.component.id === variation.sweep?.componentId && x.property.key === variation.sweep.property)) variation.sweep = defaultSweep(first);
    if (mode === 'montecarlo') variation.monteCarlo ??= { ...DEFAULT_MONTE_CARLO };
    setConfig({ ...config, variation });
  };
  return (
    <Labeled bare label={t('Simular')}>
      {(id) => (
        <select id={id} value={config.variation?.mode ?? 'none'} disabled={running} onChange={(e) => choose(e.target.value as Mode)} className="rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm disabled:opacity-60">
          {(Object.keys(MODE_LABELS) as Mode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </select>
      )}
    </Labeled>
  );
}

/** Ajustes del barrido o de Monte Carlo, encima de los resultados. */
export function VariationSettings() {
  const config = useEditor((s) => s.project.simulation);
  const setConfig = useEditor((s) => s.setSimulationConfig);
  const { variation } = config;
  if (!variation || variation.mode === 'none') return null;
  const save = (next: Variation) => setConfig({ ...config, variation: next });
  return (
    <fieldset className="mb-3 flex flex-wrap items-end gap-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
      <legend className="flex items-center gap-1 px-1 text-xs font-semibold text-slate-600">
        <Shuffle size={13} /> {MODE_LABELS[variation.mode]}
      </legend>
      {variation.mode === 'sweep' ? (
        <SweepFields sweep={variation.sweep} onChange={(sweep) => save({ ...variation, sweep })} />
      ) : (
        <MonteCarloFields value={variation.monteCarlo ?? DEFAULT_MONTE_CARLO} onChange={(monteCarlo) => save({ ...variation, monteCarlo })} />
      )}
    </fieldset>
  );
}

function SweepFields({ sweep, onChange }: { readonly sweep: SweepConfig | undefined; readonly onChange: (s: SweepConfig) => void }) {
  const components = useEditor((s) => s.history.present.components);
  const targets = useMemo(() => sweepTargets(components, resolveType), [components]);
  const keyOf = (componentId: string, property: string) => `${componentId}|${property}`;
  const current = targets.find((x) => x.component.id === sweep?.componentId && x.property.key === sweep.property);
  const unit = current?.property.unit ?? '';
  return (
    <>
      <Labeled label={t('Valor que cambia')}>
        {(id) => (
          <select
            id={id}
            value={current ? keyOf(current.component.id, current.property.key) : ''}
            onChange={(e) => {
              const next = targets.find((x) => keyOf(x.component.id, x.property.key) === e.target.value);
              if (next) onChange(defaultSweep(next));
            }}
            className="max-w-72 rounded-md border border-slate-300 bg-surface px-2 py-1 text-sm"
          >
            {current ? null : <option value="">{t('Elige una pieza…')}</option>}
            {targets.map((x) => (
              <option key={keyOf(x.component.id, x.property.key)} value={keyOf(x.component.id, x.property.key)}>
                {x.component.ref} · {x.property.label}
              </option>
            ))}
          </select>
        )}
      </Labeled>
      {sweep && current ? (
        <>
          <NumberField label={t('Desde')} value={sweep.from} unit={unit} min={Number.NEGATIVE_INFINITY} onCommit={(from) => onChange({ ...sweep, from })} />
          <NumberField label={t('Hasta')} value={sweep.to} unit={unit} min={Number.NEGATIVE_INFINITY} onCommit={(to) => onChange({ ...sweep, to })} />
          <NumberField label={t('Circuitos')} value={sweep.steps} unit="" onCommit={(n) => onChange({ ...sweep, steps: Math.min(100, Math.max(2, Math.round(n))) })} />
          <label className="flex items-center gap-1 pb-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={sweep.scale === 'log'} onChange={(e) => onChange({ ...sweep, scale: e.target.checked ? 'log' : 'lin' })} /> {t('Escala logarítmica')}
          </label>
        </>
      ) : null}
    </>
  );
}

function MonteCarloFields({ value, onChange }: { readonly value: MonteCarloConfig; readonly onChange: (m: MonteCarloConfig) => void }) {
  const percent = (key: 'resistor' | 'capacitor' | 'inductor' | 'gain', label: string) => (
    <NumberField key={key} label={label} value={value[key]} unit="%" min={0} onCommit={(v) => onChange({ ...value, [key]: Math.min(100, v) })} />
  );
  return (
    <>
      <NumberField label={t('Circuitos')} value={value.runs} unit="" onCommit={(n) => onChange({ ...value, runs: Math.min(500, Math.max(2, Math.round(n))) })} />
      {percent('resistor', t('Resistencias ±'))}
      {percent('capacitor', t('Condensadores ±'))}
      {percent('inductor', t('Bobinas ±'))}
      {percent('gain', t('Ganancia (hFE) ±'))}
      <button type="button" className="btn btn-secondary px-2 py-1 text-xs" title={t('La misma semilla repite los mismos circuitos: cámbiala para sortear otros')} onClick={() => onChange({ ...value, seed: (value.seed + 1) % 4_294_967_296 })}>
        {t('Otro sorteo (semilla {0})', { 0: value.seed })}
      </button>
    </>
  );
}
