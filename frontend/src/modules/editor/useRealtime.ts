import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import { useCallback, useEffect, useRef } from 'react';
import { resolveType } from '../../app/catalog';
import { realtimeSession } from '../../app/engines';
import { RealtimeLoadError, type RealtimeHandlers, type RealtimeSession } from '../../simulation';
import type { EditorStore } from '../../stores/editor-store';
import type { Project } from '@elab/schema';
import { compileBoard } from '../../stores/compile';
import { HEX_FILE, boardProgram, needsCompile } from '../../stores/programs';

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
}

/**
 * Ejecución en tiempo real del circuito con sus placas Arduino y mandos. Cualquier cambio
 * del circuito o de un programa la detiene: lo simulado dejaría de corresponder al esquema.
 */
export function useRealtime(store: EditorStore): RealtimeControls {
  const session = useRef<RealtimeSession | null>(null);

  const stop = useCallback(() => {
    session.current?.stop();
  }, []);

  const start = useCallback(async () => {
    const s = store.getState();
    if (s.live.status === 'loading' || s.live.status === 'running') return;
    const netlist = buildNetlist(s.history.present, { resolve: resolveType });
    const { circuit, diagnostics } = lowerToAnalog(netlist, resolveType, {
      realtime: true,
    });
    if (diagnostics.length > 0) {
      s.setLive({
        status: 'error',
        message: 'Corrige el circuito antes de ejecutarlo.',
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
          message: result ? `El programa de ${ref} no compila: revisa la pestaña de su código.` : `No se pudo compilar el programa de ${ref}.`,
          detail: result
            ? errors
                .slice(0, 5)
                .map((d) => `${d.line > 0 ? `Línea ${d.line}: ` : ''}${d.hint ?? d.message}`)
                .join('\n')
            : 'El compilador no está disponible: hace falta conexión la primera vez que se usa.',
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
        message: 'No se pudo iniciar la ejecución.',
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
  return { start, stop, press, setPot, setSensor, sendSerial };
}
