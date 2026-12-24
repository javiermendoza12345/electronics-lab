import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveType } from '../../app/catalog';
import { expandCircuit } from '../../app/user-parts';
import { realtimeSession } from '../../app/engines';
import { RealtimeLoadError, type RealtimeHandlers, type RealtimeSession } from '../../simulation';
import type { DebugCommand, DebugInfo } from '@elab/arduino';
import { boardOf } from '../../stores/boards';
import { appendLogic, resetLogic } from '../../stores/logic';
import { attachNetwork, receiveNetwork } from '../../stores/network';
import type { EditorState, EditorStore } from '../../stores/editor-store';
import type { Project } from '@elab/schema';
import { compileBoard, compileForDebug } from '../../stores/compile';
import { HEX_FILE, META_FILE, boardProgram, executable, needsCompile, type BoardProgram } from '../../stores/programs';
import { t } from '../../app/i18n';

/** Programas cargados en las placas: editar el sketch no cambia lo que se ejecuta. */
function hexSignature(project: Project): string {
  // En MicroPython no hay .hex: cuenta el ejemplo que se cargó.
  return (project.code ?? []).map((u) => `${u.boardComponentId}=${u.files[HEX_FILE] ?? (u.language === 'micropython' ? u.files[META_FILE] : '') ?? ''}`).join('\u0000');
}

const programOf = (s: EditorState, boardId: string): BoardProgram => boardProgram(s.project, boardId, boardOf(s, boardId)?.language);

function programsOf(state: EditorState, circuit: AnalogCircuit): Record<string, string> {
  const programs: Record<string, string> = {};
  for (const m of circuit.mcus ?? []) {
    const program = executable(programOf(state, m.componentId));
    if (program !== null) programs[m.componentId] = program;
  }
  return programs;
}

interface Prepared {
  /** Programas de esta ejecución que no son los guardados en la placa: el compilado para depurar. */
  readonly programs: Readonly<Record<string, string>>;
  readonly debug: Readonly<Record<string, DebugInfo | true>>;
}

/**
 * Como «Subir» en el IDE: antes de ejecutar se compila el código que ha cambiado; el de la
 * placa que se depura, siempre y con información para el depurador. Devuelve null si algo no
 * compila, con el motivo ya en pantalla.
 */
async function prepare(store: EditorStore, boards: readonly string[], debugBoard: string | null): Promise<Prepared | null> {
  const programs: Record<string, string> = {};
  const debug: Record<string, DebugInfo | true> = {};
  for (const id of boards) {
    const program = programOf(store.getState(), id);
    const debugging = id === debugBoard;
    if (debugging && program.language === 'micropython') debug[id] = true;
    if (program.language === 'micropython' || !(debugging || needsCompile(program))) continue;
    store.getState().setLive({ status: 'loading' });
    const result = await (debugging ? compileForDebug(store, id) : compileBoard(store, id));
    if (!result?.ok) {
      const ref = store.getState().history.present.components.find((c) => c.id === id)?.ref ?? id;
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
      return null;
    }
    if (!debugging) continue;
    programs[id] = result.hex;
    if (result.debug) debug[id] = result.debug;
  }
  return { programs, debug };
}

/** Lleva los fotogramas, el puerto serie y el final de una ejecución al estado del editor. */
function runHandlers(store: EditorStore, circuit: AnalogCircuit, run: { readonly current: () => boolean; readonly release: () => void }): RealtimeHandlers {
  const decoders = new Map<string, TextDecoder>();
  return {
    onFrame: ({ logic, network, ...frame }) => {
      if (!run.current()) return;
      if (logic) appendLogic(logic, frame.time);
      if (network) receiveNetwork(network);
      store.getState().setLive({ status: 'running', frame: { ...frame, circuit } });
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
  /** Ejecuta; con el identificador de una placa, su programa va con el depurador. */
  readonly start: (debugBoard?: string) => Promise<void>;
  readonly stop: () => void;
  readonly press: (componentId: string, down: boolean) => void;
  readonly setPot: (componentId: string, position: number) => void;
  readonly setSensor: (componentId: string, value: number) => void;
  readonly sendSerial: (componentId: string, text: string) => void;
  /** Orden del depurador para la placa que se depura. */
  readonly debug: (componentId: string, command: DebugCommand) => void;
  readonly setBreakpoints: (componentId: string, lines: readonly number[]) => void;
  /** Placa cuyos pines registra el analizador lógico, o null para dejar de hacerlo. */
  readonly captureLogic: (componentId: string | null) => void;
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
 * Ejecución en tiempo real del circuito con sus placas y mandos. Cualquier cambio
 * del circuito o de un programa la detiene: lo simulado dejaría de corresponder al esquema.
 */
export function useRealtime(store: EditorStore): RealtimeControls {
  const session = useRef<RealtimeSession | null>(null);
  const [rate, setRateState] = useState(() => stored(RATE_KEY, 1));
  const [stepSize, setStepState] = useState(() => stored(STEP_KEY, 0.01));
  const rateRef = useRef(rate);
  const logicRef = useRef<string | null>(null);

  const stop = useCallback(() => {
    session.current?.stop();
  }, []);

  const start = useCallback(async (debugBoard?: string) => {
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
    // Al ejecutar, las protecciones que se dispararon en un transitorio empiezan rearmadas.
    for (const d of s.damaged.values()) if (d.kind === 'tripped') s.repair(d.componentId);
    const { circuit, diagnostics } = lowerToAnalog(netlist, resolveType, {
      realtime: true,
      damaged: new Set(store.getState().damaged.keys()),
    });
    if (diagnostics.length > 0) {
      s.setLive({
        status: 'error',
        message: t('Corrige el circuito antes de ejecutarlo.'),
        diagnostics,
      });
      return;
    }
    const prepared = await prepare(store, (circuit.mcus ?? []).map((m) => m.componentId), debugBoard ?? null);
    if (!prepared) return;
    const now = store.getState();
    const programs = { ...programsOf(now, circuit), ...prepared.programs };
    const revision = s.circuitRevision;
    const programs0 = hexSignature(now.project);
    const run = realtimeSession();
    session.current = run;
    s.setLive({ status: 'loading' });
    try {
      await run.load(circuit, programs, prepared.debug);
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
    attachNetwork(run);
    if (debugBoard !== undefined) {
      st.setDebugging(debugBoard);
      run.setBreakpoints(debugBoard, st.breakpoints[debugBoard] ?? []);
    }
    if (logicRef.current !== null) {
      resetLogic(logicRef.current);
      run.captureLogic(logicRef.current, true);
    }
    if (rateRef.current !== 1) run.setRate(rateRef.current);
    run.start(
      runHandlers(store, circuit, {
        current: () => session.current === run,
        release: () => {
          if (session.current === run) session.current = null;
          attachNetwork(null);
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
  const debug = useCallback((componentId: string, command: DebugCommand) => session.current?.debug(componentId, command), []);
  const setBreakpoints = useCallback(
    (componentId: string, lines: readonly number[]) => {
      store.getState().setBreakpoints(componentId, lines);
      if (store.getState().debugging === componentId) session.current?.setBreakpoints(componentId, lines);
    },
    [store],
  );
  const captureLogic = useCallback((componentId: string | null) => {
    const previous = logicRef.current;
    logicRef.current = componentId;
    if (componentId !== null) resetLogic(componentId);
    if (componentId !== null) session.current?.captureLogic(componentId, true);
    else if (previous !== null) session.current?.captureLogic(previous, false);
  }, []);
  const pause = useCallback(() => session.current?.pause(), []);
  const resume = useCallback(() => session.current?.resume(), []);
  const step = useCallback(() => session.current?.step(stepSize), [stepSize]);
  return { start, stop, debug, setBreakpoints, captureLogic, press, setPot, setSensor, sendSerial, rate, setRate, stepSize, setStepSize, pause, resume, step };
}
