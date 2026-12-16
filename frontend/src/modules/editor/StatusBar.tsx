import { CircleDot, Play, Square } from 'lucide-react';
import type { RealtimeControls } from './useRealtime';
import { useEditor } from './editor-context';

const MODE_LABELS: Readonly<Record<string, string>> = {
  op: 'Punto de operación',
  tran: 'Transitorio',
  ac: 'Respuesta en frecuencia',
  interactive: 'Tiempo real',
  digital: 'Digital',
};

type Phase = 'idle' | 'running' | 'error';

/**
 * Barra de estado inferior con los mandos de la simulación, como en los simuladores de
 * escritorio: siempre a mano, sea cual sea el análisis elegido. Delega en los mismos
 * comandos que el panel de simulación; no añade comportamiento nuevo.
 */
export function StatusBar({ onRun, onStop, realtime }: { readonly onRun: () => void; readonly onStop: () => void; readonly realtime: RealtimeControls }) {
  const analysis = useEditor((s) => s.project.simulation.analysis);
  const simulation = useEditor((s) => s.simulation.status);
  const live = useEditor((s) => s.live);
  const counts = useEditor((s) => `${s.history.present.components.length} comp. · ${s.history.present.wires.length} cables`);
  const interactive = analysis === 'interactive';

  let phase: Phase = 'idle';
  let detail = 'Detenida';
  if (interactive) {
    if (live.status === 'loading') [phase, detail] = ['running', 'Preparando…'];
    else if (live.status === 'running') [phase, detail] = ['running', live.frame ? `t = ${live.frame.time.toFixed(2)} s` : 'En marcha'];
    else if (live.status === 'error') [phase, detail] = ['error', 'Se detuvo con un error'];
  } else if (simulation === 'running') [phase, detail] = ['running', 'Calculando…'];
  else if (simulation === 'error') [phase, detail] = ['error', 'Error en la última simulación'];

  const play = () => (interactive ? void realtime.start() : onRun());
  const halt = () => (interactive ? realtime.stop() : onStop());
  const running = phase === 'running';
  const light = { idle: 'text-slate-400', running: 'animate-pulse text-emerald-500', error: 'text-red-500' }[phase];

  return (
    <footer className="flex h-8 shrink-0 items-center gap-2 border-t border-slate-200 bg-slate-50 px-2 text-xs text-slate-600" aria-label="Barra de estado">
      <div className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-surface p-0.5 shadow-panel" role="group" aria-label="Mandos de la simulación">
        <button
          type="button"
          onClick={play}
          disabled={running}
          title="Iniciar simulación"
          aria-label="Iniciar simulación"
          className="rounded p-1 text-emerald-600 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
        >
          <Play size={14} className="fill-current" />
        </button>
        <button
          type="button"
          onClick={halt}
          disabled={!running}
          title="Parar simulación"
          aria-label="Parar simulación"
          className="rounded p-1 text-red-500 hover:bg-red-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:opacity-60 disabled:hover:bg-transparent"
        >
          <Square size={14} className="fill-current" />
        </button>
      </div>
      <span className="flex items-center gap-1.5">
        <CircleDot size={12} className={light} aria-hidden="true" />
        <span className="font-medium text-slate-700">{MODE_LABELS[analysis] ?? analysis}</span>
        <span className="text-slate-400">·</span>
        <span className="font-mono">{detail}</span>
      </span>
      <span className="flex-1" />
      <span className="font-mono text-slate-500">{counts}</span>
    </footer>
  );
}
