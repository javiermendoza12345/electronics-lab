import { useState } from 'react';
import { EngineClient, EngineClientError, type SpiceInput, type SpiceResult } from '../simulation';
import { engineRegistry } from './engines';

const DIVIDER = ['divisor', 'V1 in 0 DC 9', 'R1 in mid 1k', 'R2 mid 0 2k', '.op', '.end'].join('\n');
const EXPECTED_MID = 6;

type State =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'ok'; mid: number; current: number; ms: number }
  | { status: 'fail'; message: string };

/**
 * Autoprueba del motor ngspice: carga el WASM en un Worker y resuelve un divisor de
 * tensión. Sirve para verificar en cualquier navegador que el motor funciona.
 */
export function EngineSelfTest() {
  const [state, setState] = useState<State>({ status: 'idle' });

  async function run(): Promise<void> {
    setState({ status: 'running' });
    const descriptor = engineRegistry.get('ngspice');
    if (!descriptor) {
      setState({ status: 'fail', message: 'El motor ngspice no está registrado.' });
      return;
    }
    const client = new EngineClient<SpiceInput, SpiceResult>(descriptor.createWorker());
    const t0 = performance.now();
    try {
      await client.init();
      const diagnostics = await client.load({ netlist: DIVIDER });
      if (diagnostics.length > 0) throw new Error(diagnostics.map((d) => d.message).join('\n'));
      for await (const ev of client.run({ analysis: 'op' })) {
        if (ev.type === 'error') throw new Error(`${ev.error.message}${ev.error.detail ? `\n${ev.error.detail}` : ''}`);
        if (ev.type === 'done') {
          const mid = ev.result.vectors['mid']?.real[0];
          const current = ev.result.vectors['v1#branch']?.real[0];
          if (mid === undefined || current === undefined) throw new Error('El resultado no contiene v(mid) o i(V1).');
          setState({ status: 'ok', mid, current, ms: performance.now() - t0 });
        }
      }
    } catch (e) {
      setState({ status: 'fail', message: e instanceof EngineClientError || e instanceof Error ? e.message : String(e) });
    } finally {
      await client.dispose().catch(() => undefined);
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-semibold">Autoprueba del motor analógico (ngspice WASM)</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Divisor de tensión: fuente de 9 V, R1 = 1 kΩ, R2 = 2 kΩ. Valor esperado en el punto medio: {EXPECTED_MID} V.
      </p>
      <pre className="mt-4 rounded bg-slate-100 p-3 text-xs dark:bg-slate-800">{DIVIDER}</pre>
      <button
        type="button"
        onClick={() => void run()}
        disabled={state.status === 'running'}
        className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {state.status === 'running' ? 'Simulando…' : 'Ejecutar simulación'}
      </button>
      {state.status === 'ok' && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-slate-500">V(mid)</dt>
          <dd className="font-mono">{state.mid.toFixed(6)} V {Math.abs(state.mid - EXPECTED_MID) < 1e-6 ? '✓' : '✗'}</dd>
          <dt className="text-slate-500">I(V1)</dt>
          <dd className="font-mono">{(state.current * 1000).toFixed(6)} mA</dd>
          <dt className="text-slate-500">Tiempo total</dt>
          <dd className="font-mono">{state.ms.toFixed(0)} ms (incluye carga del WASM)</dd>
        </dl>
      )}
      {state.status === 'fail' && (
        <p role="alert" className="mt-4 whitespace-pre-wrap text-sm text-red-600">
          Error del motor: {state.message}
        </p>
      )}
    </section>
  );
}
