import { useCallback, useEffect, useRef } from 'react';
import { plcSession } from '../../app/engines';
import { PlcLoadError, type PlcSession } from '../../simulation';
import type { PlcStore } from '../../stores/plc-store';

export interface PlcRunControls {
  readonly start: () => Promise<void>;
  readonly stop: () => void;
  /** Mando del operador: pulsador o interruptor del proceso, por bit de entrada. */
  readonly operate: (bit: number, on: boolean) => void;
}

/** Paso a RUN y a STOP del PLC: un Worker por ejecución, con los mandos del operador al día. */
export function usePlcRun(store: PlcStore): PlcRunControls {
  const session = useRef<PlcSession | null>(null);

  const start = useCallback(async () => {
    const s = store.getState();
    if (session.current || s.diagnostics.length > 0) return;
    s.setRun({ status: 'loading' }, s.revision);
    const sess = plcSession();
    session.current = sess;
    try {
      await sess.load(s.plc);
    } catch (e) {
      session.current = null;
      store.getState().setRun({ status: 'error', message: e instanceof PlcLoadError ? e.message : String(e) });
      return;
    }
    for (const bit of store.getState().operator) sess.operate(bit, true);
    sess.start({
      onFrame: (frame) => {
        if (frame.fault) store.getState().setRun({ status: 'fault', frame, message: frame.fault.message, element: frame.fault.element });
        else if (session.current === sess) store.getState().setRun({ status: 'run', frame });
      },
      onEnd: (error) => {
        if (session.current === sess) session.current = null;
        if (store.getState().run.status === 'fault') return;
        store.getState().setRun(error ? { status: 'error', message: error } : { status: 'stop' });
      },
    });
  }, [store]);

  const stop = useCallback(() => {
    session.current?.stop();
  }, []);

  const operate = useCallback(
    (bit: number, on: boolean) => {
      store.getState().setOperator(bit, on);
      session.current?.operate(bit, on);
    },
    [store],
  );

  useEffect(
    () => () => {
      session.current?.dispose();
      session.current = null;
    },
    [],
  );

  return { start, stop, operate };
}
