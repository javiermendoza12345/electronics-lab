import { useState } from 'react';
import { EngineClient, type SpiceInput, type SpiceResult } from '../simulation';
import { engineRegistry } from './engines';
import { t } from './i18n';

const DIVIDER = ['divisor', 'V1 in 0 DC 9', 'R1 in mid 1k', 'R2 mid 0 2k', '.op', '.end'].join('\n');
const EXPECTED_MID = 6;

type State =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'ok'; mid: number; current: number; ms: number }
  | { status: 'fail'; message: string };

interface DividerResult {
  readonly mid: number;
  readonly current: number;
}

/** Ejecuta el divisor en el motor y extrae V(mid) e I(V1). Lanza si algo falla. */
async function simulateDivider(client: EngineClient<SpiceInput, SpiceResult>): Promise<DividerResult> {
  await client.init();
  const diagnostics = await client.load({ netlist: DIVIDER });
  if (diagnostics.length > 0) throw new Error(diagnostics.map((d) => d.message).join('\n'));
  for await (const ev of client.run({ analysis: 'op' })) {
    if (ev.type === 'error') throw new Error([ev.error.message, ev.error.detail].filter(Boolean).join('\n'));
    if (ev.type === 'done') return readDivider(ev.result);
  }
  throw new Error(t('El motor terminó sin entregar resultado.'));
}

function readDivider(result: SpiceResult): DividerResult {
  const mid = result.vectors['mid']?.real[0];
  const current = result.vectors['v1#branch']?.real[0];
  if (mid === undefined || current === undefined) throw new Error(t('El resultado no contiene v(mid) o i(V1).'));
  return { mid, current };
}

/**
 * Autoprueba del motor ngspice: carga el WASM en un Worker y resuelve un divisor de
 * tensión. Sirve para verificar en cualquier navegador que el motor funciona.
 */
export function EngineSelfTest() {
  const [state, setState] = useState<State>({ status: 'idle' });

  async function run(): Promise<void> {
    const descriptor = engineRegistry.get('ngspice');
    if (!descriptor) {
      setState({ status: 'fail', message: t('El motor ngspice no está registrado.') });
      return;
    }
    setState({ status: 'running' });
    const client = new EngineClient<SpiceInput, SpiceResult>(descriptor.createWorker());
    const t0 = performance.now();
    try {
      const { mid, current } = await simulateDivider(client);
      setState({ status: 'ok', mid, current, ms: performance.now() - t0 });
    } catch (e) {
      setState({ status: 'fail', message: e instanceof Error ? e.message : String(e) });
    } finally {
      await client.dispose().catch(() => undefined);
    }
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-surface p-6">
      <h2 className="text-lg font-semibold">{t('Autoprueba del motor analógico (ngspice WASM)')}</h2>
      <p className="mt-1 text-sm text-slate-600">
        {t('Divisor de tensión: fuente de 9 V, R1 = 1 kΩ, R2 = 2 kΩ. Valor esperado en el punto medio:')} {EXPECTED_MID} V.
      </p>
      <pre className="mt-4 rounded bg-slate-100 p-3 text-xs">{DIVIDER}</pre>
      <button
        type="button"
        onClick={() => void run()}
        disabled={state.status === 'running'}
        className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {state.status === 'running' ? 'Simulando…' : t('Ejecutar simulación')}
      </button>
      {state.status === 'ok' && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-slate-500">{t('V(mid)')}</dt>
          <dd className="font-mono">{state.mid.toFixed(6)} V {Math.abs(state.mid - EXPECTED_MID) < 1e-6 ? '✓' : '✗'}</dd>
          <dt className="text-slate-500">I(V1)</dt>
          <dd className="font-mono">{(state.current * 1000).toFixed(6)} {t('mA')}</dd>
          <dt className="text-slate-500">{t('Tiempo total')}</dt>
          <dd className="font-mono">{state.ms.toFixed(0)} {t('ms (incluye carga del WASM)')}</dd>
        </dl>
      )}
      {state.status === 'fail' && (
        <p role="alert" className="mt-4 whitespace-pre-wrap text-sm text-red-800">
          {t('Error del motor:')} {state.message}
        </p>
      )}
    </section>
  );
}
