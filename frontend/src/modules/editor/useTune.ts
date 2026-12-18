import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorStore } from '../../stores/editor-store';
import type { TuneSpec } from './TuneControls';
import type { RealtimeControls } from './useRealtime';

/** Espera tras mover un mando antes de volver a simular (se agrupan los giros seguidos). */
export const RERUN_DELAY_MS = 350;

/**
 * Mandos del lienzo. Con la simulación en tiempo real en marcha, el cambio va al motor
 * (sin tocar el proyecto). Si no, se guarda en la pieza y, si ya se había simulado, se
 * vuelve a simular solo: girar la sintonía de la radio cambia de emisora sin más clics.
 */
export function useTune(
  store: EditorStore,
  run: () => Promise<void>,
  realtime: Pick<RealtimeControls, 'press' | 'setPot'>,
): { onTune: (componentId: string, prop: TuneSpec['prop'], value: number | boolean) => void; overrides: ReadonlyMap<string, number | boolean> } {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, number | boolean>>(() => new Map());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef(false);

  useEffect(
    () =>
      store.subscribe((s, prev) => {
        if (prev.live.status === 'running' && s.live.status !== 'running') setOverrides(new Map());
        // Si se movió un mando mientras simulaba, se repite al terminar con el valor nuevo.
        if (pending.current && prev.simulation.status === 'running' && s.simulation.status !== 'running') {
          pending.current = false;
          void run();
        }
      }),
    [store, run],
  );
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const onTune = useCallback(
    (componentId: string, prop: TuneSpec['prop'], value: number | boolean) => {
      const s = store.getState();
      if (s.live.status === 'running') {
        setOverrides((m) => new Map(m).set(componentId, value));
        if (typeof value === 'number') realtime.setPot(componentId, value / 100);
        else realtime.press(componentId, value);
        return;
      }
      if (s.setProperty(componentId, prop, value) !== null) return;
      const simulated = s.project.simulation.analysis !== 'interactive' && (s.output !== null || s.digitalOutput !== null);
      if (!simulated) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        if (store.getState().simulation.status === 'running') pending.current = true;
        else void run();
      }, RERUN_DELAY_MS);
    },
    [store, run, realtime],
  );
  return { onTune, overrides };
}
