import { lowerToAnalog } from '@elab/analog';
import { lowerToDigital } from '@elab/digital';
import { buildNetlist } from '@elab/netlist';
import { useCallback } from 'react';
import { resolveType } from '../../app/catalog';
import { expandCircuit } from '../../app/user-parts';
import type { Circuit } from '@elab/schema';
import { analogSimulator, digitalRunner } from '../../app/engines';
import { SimulationFailure } from '../../simulation';
import type { EditorStore } from '../../stores/editor-store';
import { adviseCircuit } from '../../stores/advice';
import { damageEnabled, detectDamage } from '../../stores/damage';
import { DEFAULT_DIGITAL, analysisOf, checkAnalysis } from '../../stores/simulation';
import { t } from '../../app/i18n';

/**
 * Simula el circuito presente: deriva la netlist, la traduce a elementos analógicos y
 * la ejecuta en el motor elegido. Los errores del circuito no llegan al motor.
 */
export function useSimulation(store: EditorStore): { run: () => Promise<void>; stop: () => void } {
  const run = useCallback(async () => {
    const s = store.getState();
    if (s.simulation.status === 'running') return;
    if (s.project.simulation.analysis === 'digital') {
      await runDigital(store);
      return;
    }
    // Si algo se rompe (fallas simuladas), se vuelve a simular una vez con la pieza abierta:
    // lo que se ve es el circuito después de la avería, como en el banco.
    for (let i = 0; i < MAX_DAMAGE_RERUNS && (await runAnalog(store)) === 'damaged'; i++);
  }, [store]);

  const stop = useCallback(() => {
    analogSimulator().stop();
    digitalRunner().stop();
  }, []);
  return { run, stop };
}

/** Una avería puede provocar otra (se abre un LED y sube la tensión de otro): hasta 3 repeticiones. */
const MAX_DAMAGE_RERUNS = 3;

/** Simula el circuito analógico. Devuelve 'damaged' si alguna pieza se acaba de romper. */
async function runAnalog(store: EditorStore): Promise<'damaged' | null> {
  const s = store.getState();
  const circuitRevision = s.circuitRevision;
  const analysis = analysisOf(s.project.simulation);
  const problem = checkAnalysis(analysis);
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
  // AC y las piezas con modelo SPICE propio solo las resuelve ngspice.
  const engine = analysis.kind === 'ac' || circuit.elements.some((e) => e.kind === 'X') ? 'ngspice' : s.engine;
  s.setSimulation({ status: 'running', engine });
  try {
    const out = await analogSimulator().run(circuit, analysis, engine);
    const now = store.getState();
    now.setOutput({ engine, circuit, result: out.result, elapsedMs: out.elapsedMs, spice: out.spice, circuitRevision });
    if (!damageEnabled()) return null;
    const components = now.history.present.components;
    const fresh = detectDamage(components, circuit, out.result, adviseCircuit(components, circuit, out.result)).filter((d) => !damaged.has(d.componentId));
    if (fresh.length === 0) return null;
    now.addDamage(fresh);
    return 'damaged';
  } catch (e) {
    const f = e instanceof SimulationFailure ? e : new SimulationFailure(t('Error inesperado del simulador.'), String(e));
    store.getState().setSimulation({ status: 'error', message: f.message, detail: f.detail, diagnostics: f.diagnostics });
    return null;
  }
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
