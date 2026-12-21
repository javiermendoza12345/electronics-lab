import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveType } from '../../app/catalog';
import { expandCircuit } from '../../app/user-parts';
import { realtimeSession } from '../../app/engines';
import { RealtimeLoadError, type RealtimeHandlers, type RealtimeSession } from '../../simulation';
import type { EditorStore } from '../../stores/editor-store';
import type { Project } from '@elab/schema';
import { compileBoard } from '../../stores/compile';
import { HEX_FILE, boardProgram, needsCompile } from '../../stores/programs';
import { t } from '../../app/i18n';

/** Programas cargados en las placas: editar el sketch no cambia lo que se ejecuta. */
function hexSignature(project: Project): string {
  return (project.code ?? []).map((u) => `${u.boardComponentId}=${u.files[HEX_FILE] ?? ''}`).join('\u0000');
}

function programsOf(project: Project, circuit: AnalogCircuit): Record<string, string> {
  const programs: Record<string, string> = {};
  for (const m of circuit.mcus ?? []) {
    const hex = boardProgram(project, m.componentId).hex;
    if (hex !== null) programs[m.componentId] = hex;
  }
  return programs;
}

/** Lleva los fotogramas, el puerto serie y el final de una ejecución al estado del editor. */
function runHandlers(store: EditorStore, circuit: AnalogCircuit, run: { readonly current: () => boolean; readonly release: () => void }): RealtimeHandlers {
  const decoders = new Map<string, TextDecoder>();
  return {
    onFrame: (frame) => {
      if (run.current()) store.getState().setLive({ status: 'running', frame: { ...frame, circuit } });
    },
    onSerial: (componentId, bytes) => {
      let d = decoders.get(componentId);
      if (!d) {
        d = new TextDecoder('utf-8', { fatal: false });
        decoders.set(componentId, d);
      }
      const text = d.decode(bytes, { stream: true });
      if (text !== '') store.getState().appendSerial(componentId, text);
    },
    onEnd: (error) => {
      run.release();
      const now = store.getState();
      if (error) now.setLive({ status: 'error', message: error.message, detail: error.detail, diagnostics: [] });
      else if (now.live.status !== 'error') now.setLive({ status: 'idle' });
    },
  };
}

export interface RealtimeControls {
  readonly start: () => Promise<void>;
  readonly stop: () => void;
  readonly press: (componentId: string, down: boolean) => void;
  readonly setPot: (componentId: string, position: number) => void;
  readonly setSensor: (componentId: string, value: number) => void;
  readonly sendSerial: (componentId: string, text: string) => void;
  /** Velocidad elegida (1 = tiempo real); vale para la ejecución en curso y las siguientes. */
  readonly rate: number;
  readonly setRate: (rate: number) => void;
  /** Duración de un paso en pausa, en segundos. */
  readonly stepSize: number;
  readonly setStepSize: (seconds: number) => void;
  readonly pause: () => void;
  readonly resume: () => void;
  /** Avanza un paso; si estaba corriendo, se queda en pausa. */
  readonly step: () => void;
}

const RATE_KEY = 'elab.rate';
const STEP_KEY = 'elab.step';

function stored(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
}

function remember(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Sin almacenamiento (modo privado estricto): solo dura esta sesión.
  }
}

/**
 * Ejecución en tiempo real del circuito con sus placas Arduino y mandos. Cualquier cambio
 * del circuito o de un programa la detiene: lo simulado dejaría de corresponder al esquema.
 */
export function useRealtime(store: EditorStore): RealtimeControls {
  const session = useRef<RealtimeSession | null>(null);
  const [rate, setRateState] = useState(() => stored(RATE_KEY, 1));
  const [stepSize, setStepState] = useState(() => stored(STEP_KEY, 0.01));
  const rateRef = useRef(rate);

  const stop = useCallback(() => {
    session.current?.stop();
  }, []);

  const start = useCallback(async () => {
    const s = store.getState();
    if (s.live.status === 'loading' || s.live.status === 'running') return;
    let expanded;
    try {
      expanded = expandCircuit(s.history.present);
    } catch (e) {
      s.setLive({ status: 'error', message: e instanceof Error ? e.message : String(e), diagnostics: [] });
      return;
    }
    const netlist = buildNetlist(expanded, { resolve: resolveType });
    const { circuit, diagnostics } = lowerToAnalog(netlist, resolveType, {
      realtime: true,
      damaged: new Set(s.damaged.keys()),
    });
    if (diagnostics.length > 0) {
      s.setLive({
        status: 'error',
        message: t('Corrige el circuito antes de ejecutarlo.'),
        diagnostics,
      });
      return;
    }
    // Como «Subir» en el IDE: antes de ejecutar se compila el código que ha cambiado.
    const stale = (circuit.mcus ?? []).map((m) => m.componentId).filter((id) => needsCompile(boardProgram(s.project, id)));
    if (stale.length > 0) {
      s.setLive({ status: 'loading' });
      for (const id of stale) {
        const result = await compileBoard(store, id);
        if (result?.ok) continue;
        const ref = s.history.present.components.find((c) => c.id === id)?.ref ?? id;
        const errors = result ? result.diagnostics.filter((d) => d.severity === 'error') : [];
        store.getState().setLive({
          status: 'error',
          message: result ? t('El programa de {0} no compila: revisa la pestaña de su código.', { 0: ref }) : t('No se pudo compilar el programa de {0}.', { 0: ref }),
          detail: result
            ? errors
                .slice(0, 5)
                .map((d) => `${d.line > 0 ? t('Línea {0}: ', { 0: d.line }) : ''}${d.hint ?? d.message}`)
                .join('\n')
            : t('El compilador no está disponible: hace falta conexión la primera vez que se usa.'),
          diagnostics: [],
        });
        return;
      }
    }
    const now = store.getState();
    const programs = programsOf(now.project, circuit);
    const revision = s.circuitRevision;
    const programs0 = hexSignature(now.project);
    const run = realtimeSession();
    session.current = run;
    s.setLive({ status: 'loading' });
    try {
      await run.load(circuit, programs);
    } catch (e) {
      if (session.current === run) session.current = null;
      const diagnostics = e instanceof RealtimeLoadError ? e.diagnostics : [];
      store.getState().setLive({
        status: 'error',
        message: t('No se pudo iniciar la ejecución.'),
        detail: e instanceof RealtimeLoadError ? undefined : String(e),
        diagnostics,
      });
      return;
    }
    const st = store.getState();
    if (session.current !== run || st.circuitRevision !== revision || hexSignature(st.project) !== programs0) {
      // Se pidió parar, o el circuito cambió, mientras se preparaba.
      run.dispose();
      if (session.current === run) session.current = null;
      st.setLive({ status: 'idle' });
      return;
    }
    for (const m of circuit.mcus ?? []) st.clearSerial(m.componentId);
    st.setLive({ status: 'running', frame: null });
    if (rateRef.current !== 1) run.setRate(rateRef.current);
    run.start(
      runHandlers(store, circuit, {
        current: () => session.current === run,
        release: () => {
          if (session.current === run) session.current = null;
        },
      }),
    );
  }, [store]);

  // Parar al cambiar el circuito o los programas, y al salir del editor.
  useEffect(() => {
    const unsubscribe = store.subscribe((s, prev) => {
      if (!session.current) return;
      const programChanged = s.project.code !== prev.project.code && hexSignature(s.project) !== hexSignature(prev.project);
      if (s.circuitRevision !== prev.circuitRevision || programChanged) session.current.stop();
    });
    return () => {
      unsubscribe();
      session.current?.dispose();
      session.current = null;
    };
  }, [store]);

  const press = useCallback(
    (componentId: string, down: boolean) => {
      store.getState().setPressed(componentId, down);
      session.current?.press(componentId, down);
    },
    [store],
  );
  const setPot = useCallback((componentId: string, position: number) => session.current?.setPot(componentId, position), []);
  const sendSerial = useCallback((componentId: string, text: string) => session.current?.sendSerial(componentId, text), []);

  const setSensor = useCallback((componentId: string, value: number) => session.current?.setSensor(componentId, value), []);
  const setRate = useCallback((r: number) => {
    rateRef.current = r;
    setRateState(r);
    remember(RATE_KEY, r);
    session.current?.setRate(r);
  }, []);
  const setStepSize = useCallback((seconds: number) => {
    setStepState(seconds);
    remember(STEP_KEY, seconds);
  }, []);
  const pause = useCallback(() => session.current?.pause(), []);
  const resume = useCallback(() => session.current?.resume(), []);
  const step = useCallback(() => session.current?.step(stepSize), [stepSize]);
  return { start, stop, press, setPot, setSensor, sendSerial, rate, setRate, stepSize, setStepSize, pause, resume, step };
}
