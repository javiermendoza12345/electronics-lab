import { lowerToAnalog, settleHeat, type AnalogCircuit, type Analysis, type HeatOutcome } from '@elab/analog';
import { lowerToDigital } from '@elab/digital';
import { buildNetlist } from '@elab/netlist';
import { useCallback, useRef } from 'react';
import { resolveType } from '../../app/catalog';
import { expandCircuit } from '../../app/user-parts';
import type { Circuit } from '@elab/schema';
import { analogSimulator, digitalRunner, hasNativeSpice } from '../../app/engines';
import { SimulationFailure } from '../../simulation';
import type { AnalogRun } from '../../simulation/analog/simulator';
import type { EditorStore, SimEngine } from '../../stores/editor-store';
import { adviseCircuit } from '../../stores/advice';
import { damageEnabled, detectDamage } from '../../stores/damage';
import { DEFAULT_DIGITAL, MAX_NATIVE_TRAN_POINTS, MAX_TRAN_POINTS, analysisOf, checkAnalysis, signalsOf } from '../../stores/simulation';
import { DEFAULT_AMBIENT, heatEnabled, heatParts } from '../../stores/thermal';
import { planVariation, summarize, type VariationRun } from '../../stores/variation';
import { t } from '../../app/i18n';

/**
 * Simula el circuito presente: deriva la netlist, la traduce a elementos analógicos y
 * la ejecuta en el motor elegido. Los errores del circuito no llegan al motor.
 */
export function useSimulation(store: EditorStore): {
  readonly run: () => Promise<void>;
  /** Como `run`, pero sin repetirla para el barrido o Monte Carlo (al girar un mando). */
  readonly runOnce: () => Promise<void>;
  readonly stop: () => void;
} {
  /** Cambia con cada simulación nueva y al detenerla: un barrido en marcha sabe que ya no toca. */
  const token = useRef(0);
  const start = useCallback(async (vary: boolean) => {
    const s = store.getState();
    if (s.simulation.status === 'running') return;
    const mine = ++token.current;
    if (s.project.simulation.analysis === 'digital') {
      await runDigital(store);
      return;
    }
    // Si algo se rompe (fallas simuladas), se vuelve a simular una vez con la pieza abierta:
    // lo que se ve es el circuito después de la avería, como en el banco.
    for (let i = 0; i < MAX_DAMAGE_RERUNS && (await runAnalog(store, () => token.current === mine)) === 'damaged'; i++);
    if (vary && token.current === mine) await runVariation(store, () => token.current === mine);
  }, [store]);
  const run = useCallback(() => start(true), [start]);
  const runOnce = useCallback(() => start(false), [start]);

  const stop = useCallback(() => {
    token.current++;
    analogSimulator().stop();
    digitalRunner().stop();
  }, []);
  return { run, runOnce, stop };
}

/** Una avería puede provocar otra (se abre un LED y sube la tensión de otro): hasta 3 repeticiones. */
const MAX_DAMAGE_RERUNS = 3;

/** Simula el circuito analógico. Devuelve 'damaged' si alguna pieza se acaba de romper. */
async function runAnalog(store: EditorStore, active: () => boolean): Promise<'damaged' | null> {
  const s = store.getState();
  const circuitRevision = s.circuitRevision;
  const analysis = analysisOf(s.project.simulation);
  const nativeRun = s.engine === 'ngspice' && (await hasNativeSpice());
  const problem = checkAnalysis(analysis, nativeRun ? MAX_NATIVE_TRAN_POINTS : MAX_TRAN_POINTS);
  if (problem) {
    s.setSimulation({ status: 'error', message: problem, diagnostics: [] });
    return null;
  }
  const damaged = new Set(s.damaged.keys());
  const expanded = expandOrReport(store);
  if (!expanded) return null;
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(expanded, { resolve: resolveType }), resolveType, { damaged });
  if (diagnostics.length > 0) {
    s.setSimulation({ status: 'error', message: t('Corrige el circuito antes de simular.'), diagnostics });
    return null;
  }
  const engine = engineFor(circuit, analysis, s.engine);
  s.setSimulation({ status: 'running', engine });
  try {
    const { circuit: simulated, out, heat } = await simulateWithHeat(store, { circuit, components: expanded.components, analysis, engine, active });
    const now = store.getState();
    now.setOutput({ engine, circuit: simulated, result: out.result, elapsedMs: out.elapsedMs, spice: out.spice, native: out.native, heat, circuitRevision });
    if (!damageEnabled()) return null;
    const components = now.history.present.components;
    const fresh = detectDamage(components, simulated, out.result, adviseCircuit(components, simulated, out.result, now.project.simulation.ambient, heat)).filter((d) => !damaged.has(d.componentId));
    if (fresh.length === 0) return null;
    now.addDamage(fresh);
    return 'damaged';
  } catch (e) {
    const f = e instanceof SimulationFailure ? e : new SimulationFailure(t('Error inesperado del simulador.'), String(e));
    store.getState().setSimulation({ status: 'error', message: f.message, detail: f.detail, diagnostics: f.diagnostics });
    return null;
  }
}

interface HeatJob {
  readonly circuit: AnalogCircuit;
  /** Piezas del circuito con los bloques ya sustituidos. */
  readonly components: Circuit['components'];
  readonly analysis: Analysis;
  readonly engine: SimEngine;
  /** false si se detuvo o empezó otra simulación. */
  readonly active: () => boolean;
  readonly start?: HeatOutcome;
}

/**
 * Simula el circuito con cada pieza a la temperatura que de verdad alcanza (repitiéndolo
 * hasta el equilibrio) o, si el efecto del calor está desactivado, una sola vez a 27 °C. En AC
 * las temperaturas salen del punto de operación.
 */
async function simulateWithHeat(store: EditorStore, job: HeatJob): Promise<{ readonly circuit: AnalogCircuit; readonly out: AnalogRun; readonly heat: HeatOutcome | null }> {
  const { circuit, analysis, engine, active, start } = job;
  const simulate = (c: AnalogCircuit, a: Analysis) => analogSimulator().run(c, a, engine);
  if (!heatEnabled()) return { circuit, out: await simulate(circuit, analysis), heat: null };
  const options = { ambient: store.getState().project.simulation.ambient ?? DEFAULT_AMBIENT, parts: heatParts(job.components), ...(start ? { start } : {}) };
  const basis: Analysis = analysis.kind === 'ac' ? { kind: 'op' } : analysis;
  let elapsedMs = 0;
  const settled = await settleHeat(
    circuit,
    async (c) => {
      const out = await simulate(c, basis);
      elapsedMs += out.elapsedMs;
      return out;
    },
    options,
    () => !active(),
  );
  if (analysis.kind !== 'ac') return { circuit: settled.circuit, out: { ...settled.run, elapsedMs }, heat: settled.heat };
  const out = await simulate(settled.circuit, analysis);
  return { circuit: settled.circuit, out: { ...out, elapsedMs: elapsedMs + out.elapsedMs }, heat: settled.heat };
}

/** AC y las piezas con modelo SPICE propio solo las resuelve ngspice. */
const engineFor = (circuit: AnalogCircuit, analysis: Analysis, chosen: SimEngine): SimEngine => (analysis.kind === 'ac' || circuit.elements.some((e) => e.kind === 'X') ? 'ngspice' : chosen);

/**
 * Barrido o Monte Carlo, si el proyecto lo pide: parte del resultado recién obtenido (el
 * circuito tal como está dibujado) y simula cada variante. Si se detiene a medias, se
 * muestran las que dio tiempo a simular.
 */
async function runVariation(store: EditorStore, active: () => boolean): Promise<void> {
  const s = store.getState();
  const { output } = s;
  const config = s.project.simulation;
  if (!output || s.simulation.status !== 'idle' || output.circuitRevision !== s.circuitRevision) return;
  const analysis = analysisOf(config);
  const plan = planVariation(config, analysis, s.history.present, resolveType);
  if (!plan) return;
  if ('problem' in plan) {
    s.setSimulation({ status: 'error', message: plan.problem, diagnostics: [] });
    return;
  }
  const damaged = new Set(s.damaged.keys());
  const runs: VariationRun[] = [];
  const total = plan.cases.length;
  try {
    for (const c of plan.cases) {
      store.getState().setSimulation({ status: 'running', engine: output.engine, progress: { done: runs.length, total } });
      const schematic = expandCircuit(c.schematic);
      const { circuit, diagnostics } = lowerToAnalog(buildNetlist(schematic, { resolve: resolveType }), resolveType, { damaged });
      const [first] = diagnostics;
      if (first) throw new SimulationFailure(first.message, undefined, diagnostics);
      const varied = c.transform(circuit);
      const engine = engineFor(varied, analysis, output.engine);
      const { circuit: simulated, out } = await simulateWithHeat(store, { circuit: varied, components: schematic.components, analysis, engine, active, ...(output.heat ? { start: output.heat } : {}) });
      if (!active()) break;
      runs.push(summarize(simulated, out.result, c));
    }
  } catch (e) {
    if (active()) {
      const f = e instanceof SimulationFailure ? e : new SimulationFailure(t('Error inesperado del simulador.'), String(e));
      const which = t('Falló el circuito {0} de {1}.', { 0: runs.length + 1, 1: total });
      store.getState().setSimulation({ status: 'error', message: `${which} ${f.message}`, detail: f.detail, diagnostics: f.diagnostics });
      return;
    }
  }
  if (runs.length === 0) {
    store.getState().setSimulation({ status: 'idle' });
    return;
  }
  store.getState().setVariationOutput({
    mode: plan.sweep ? 'sweep' : 'montecarlo',
    analysis: output.result.analysis,
    signals: signalsOf(output.circuit),
    nominal: summarize(output.circuit, output.result, { value: null, factors: new Map() }),
    runs,
    requested: total,
    sweep: plan.sweep,
    refs: plan.refs,
    circuitRevision: output.circuitRevision,
  });
}

/** Simulación digital por eventos: cronograma hasta el tiempo final y tabla de verdad. */
async function runDigital(store: EditorStore): Promise<void> {
  const s = store.getState();
  const circuitRevision = s.circuitRevision;
  const expanded = expandOrReport(store);
  if (!expanded) return;
  const { circuit, diagnostics } = lowerToDigital(buildNetlist(expanded, { resolve: resolveType }), resolveType);
  if (diagnostics.length > 0) {
    s.setSimulation({ status: 'error', message: t('Corrige el circuito antes de simular.'), diagnostics });
    return;
  }
  const stop = (s.project.simulation.digital ?? DEFAULT_DIGITAL).stop;
  s.setSimulation({ status: 'running', engine: 'digital' });
  try {
    const out = await digitalRunner().run(circuit, Math.round(stop * 1e9));
    store.getState().setDigitalOutput({ circuit, result: out.result, table: out.table, tableNote: out.tableNote, elapsedMs: out.elapsedMs, circuitRevision });
  } catch (e) {
    const f = e instanceof SimulationFailure ? e : new SimulationFailure(t('Error inesperado del simulador.'), String(e));
    store.getState().setSimulation({ status: 'error', message: f.message, detail: f.detail, diagnostics: f.diagnostics });
  }
}

/** El circuito con los bloques sustituidos; si un bloque es imposible (se contiene a sí mismo), lo dice. */
function expandOrReport(store: EditorStore): Circuit | null {
  const s = store.getState();
  try {
    return expandCircuit(s.history.present);
  } catch (e) {
    s.setSimulation({ status: 'error', message: e instanceof Error ? e.message : String(e), diagnostics: [] });
    return null;
  }
}
