import { lowerToAnalog } from '@elab/analog';
import { lowerToDigital } from '@elab/digital';
import { buildNetlist } from '@elab/netlist';
import { useCallback } from 'react';
import { resolveType } from '../../app/catalog';
import { analogSimulator, digitalRunner } from '../../app/engines';
import { SimulationFailure } from '../../simulation';
import type { EditorStore } from '../../stores/editor-store';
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
    const circuitRevision = s.circuitRevision;
    const analysis = analysisOf(s.project.simulation);
    const problem = checkAnalysis(analysis);
    if (problem) {
      s.setSimulation({ status: 'error', message: problem, diagnostics: [] });
      return;
    }
    const { circuit, diagnostics } = lowerToAnalog(buildNetlist(s.history.present, { resolve: resolveType }), resolveType);
    if (diagnostics.length > 0) {
      s.setSimulation({ status: 'error', message: t('Corrige el circuito antes de simular.'), diagnostics });
      return;
    }
    const engine = analysis.kind === 'ac' ? 'ngspice' : s.engine;
    s.setSimulation({ status: 'running', engine });
    try {
      const out = await analogSimulator().run(circuit, analysis, engine);
      store.getState().setOutput({ engine, circuit, result: out.result, elapsedMs: out.elapsedMs, spice: out.spice, circuitRevision });
    } catch (e) {
      const f = e instanceof SimulationFailure ? e : new SimulationFailure(t('Error inesperado del simulador.'), String(e));
      store.getState().setSimulation({ status: 'error', message: f.message, detail: f.detail, diagnostics: f.diagnostics });
    }
  }, [store]);

  const stop = useCallback(() => {
    analogSimulator().stop();
    digitalRunner().stop();
  }, []);
  return { run, stop };
}

/** Simulación digital por eventos: cronograma hasta el tiempo final y tabla de verdad. */
async function runDigital(store: EditorStore): Promise<void> {
  const s = store.getState();
  const circuitRevision = s.circuitRevision;
  const { circuit, diagnostics } = lowerToDigital(buildNetlist(s.history.present, { resolve: resolveType }), resolveType);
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
