import { CircleDot, Gauge, GraduationCap, Pause, Play, Square, StepForward } from 'lucide-react';
import { RATES, STEP_SIZES, formatRate, formatSimTime, formatStep } from './sim-time';
import type { RealtimeControls } from './useRealtime';
import { useEditor } from './editor-context';
import { t } from '../../app/i18n';

const MODE_LABELS: Readonly<Record<string, string>> = {
  op: t('Punto de operación'),
  tran: t('Transitorio'),
  ac: t('Respuesta en frecuencia'),
  interactive: t('Tiempo real'),
  digital: 'Digital',
};

type Phase = 'idle' | 'running' | 'paused' | 'error';

const BUTTON = 'rounded p-1 disabled:cursor-not-allowed disabled:text-slate-400 disabled:opacity-60 disabled:hover:bg-transparent';
const SELECT = 'rounded border border-slate-200 bg-surface px-1 py-0.5 font-mono text-xs text-slate-700';

export interface TutorToggle {
  readonly open: boolean;
  /** Desactivado mientras dura un examen sin ayudas. */
  readonly locked: boolean;
  readonly toggle: () => void;
}

/**
 * Barra de estado inferior con los mandos de la simulación, como en los simuladores de
 * escritorio: siempre a mano, sea cual sea el análisis elegido. Delega en los mismos
 * comandos que el panel de simulación. En tiempo real añade, como Proteus, pausa, avance
 * paso a paso y velocidad (cámara lenta).
 */
export function StatusBar({ onRun, onStop, realtime, tutor }: { readonly tutor: TutorToggle; readonly onRun: () => void; readonly onStop: () => void; readonly realtime: RealtimeControls }) {
  const analysis = useEditor((s) => s.project.simulation.analysis);
  const simulation = useEditor((s) => s.simulation.status);
  const live = useEditor((s) => s.live);
  const counts = useEditor((s) => t('{0} comp. · {1} cables', { 0: s.history.present.components.length, 1: s.history.present.wires.length }));
  const interactive = analysis === 'interactive';

  let phase: Phase = 'idle';
  let detail = t('Detenida');
  if (interactive) {
    if (live.status === 'loading') [phase, detail] = ['running', 'Preparando…'];
    else if (live.status === 'running' && live.frame?.paused) [phase, detail] = ['paused', `En pausa · t = ${formatSimTime(live.frame.time)}`];
    else if (live.status === 'running' && live.frame?.halt) [phase, detail] = ['paused', t('Detenido en la línea {0} · t = {1}', { 0: live.frame.halt.line, 1: formatSimTime(live.frame.time) })];
    else if (live.status === 'running') [phase, detail] = ['running', live.frame ? `t = ${formatSimTime(live.frame.time)}` : t('En marcha')];
    else if (live.status === 'error') [phase, detail] = ['error', t('Se detuvo con un error')];
  } else if (simulation === 'running') [phase, detail] = ['running', 'Calculando…'];
  else if (simulation === 'error') [phase, detail] = ['error', t('Error en la última simulación')];

  const paused = phase === 'paused';
  const stopped = live.status === 'running' ? live.frame?.halt : null;
  const resume = () => (stopped ? realtime.debug(stopped.componentId, 'continue') : realtime.resume());
  const play = () => (interactive ? (paused ? resume() : void realtime.start()) : onRun());
  const halt = () => (interactive ? realtime.stop() : onStop());
  const active = phase === 'running' || paused;
  const light = { idle: 'text-slate-400', running: 'animate-pulse text-emerald-500', paused: 'text-amber-500', error: 'text-red-500' }[phase];
  const playLabel = paused ? t('Reanudar simulación') : t('Iniciar simulación');

  return (
    <footer className="flex h-8 shrink-0 items-center gap-2 border-t border-slate-200 bg-slate-50 px-2 text-xs text-slate-600" aria-label={t('Barra de estado')}>
      <fieldset className="flex items-center gap-0.5 rounded-md border border-slate-200 bg-surface p-0.5 shadow-panel" aria-label={t('Mandos de la simulación')}>
        <button
          type="button"
          onClick={play}
          disabled={active && !paused}
          title={paused ? t('Reanudar simulación (sigue a la velocidad elegida)') : t('Iniciar simulación')}
          aria-label={playLabel}
          data-tour="run"
          className={`${BUTTON} text-emerald-600 hover:bg-emerald-50`}
        >
          <Play size={14} className="fill-current" />
        </button>
        {interactive && (
          <>
            <button
              type="button"
              onClick={realtime.pause}
              disabled={phase !== 'running' || live.status !== 'running'}
              title={t('Pausar simulación: congela el tiempo simulado')}
              aria-label={t('Pausar simulación')}
              className={`${BUTTON} text-amber-600 hover:bg-amber-50`}
            >
              <Pause size={14} className="fill-current" />
            </button>
            <button
              type="button"
              onClick={realtime.step}
              disabled={live.status !== 'running'}
              title={t('Avanzar un paso de {0} y quedarse en pausa', { 0: formatStep(realtime.stepSize) })}
              aria-label={t('Avanzar un paso')}
              className={`${BUTTON} text-blue-600 hover:bg-blue-50`}
            >
              <StepForward size={14} />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={halt}
          disabled={!active}
          title={t('Parar simulación')}
          aria-label={t('Parar simulación')}
          className={`${BUTTON} text-red-500 hover:bg-red-50`}
        >
          <Square size={14} className="fill-current" />
        </button>
      </fieldset>
      {interactive && (
        <span className="flex items-center gap-1.5">
          <Gauge size={13} className="text-slate-400" aria-hidden="true" />
          <select
            aria-label={t('Velocidad de la simulación')}
            title={t('Velocidad: 1× es tiempo real; por debajo, cámara lenta')}
            value={realtime.rate}
            onChange={(e) => realtime.setRate(Number(e.target.value))}
            className={SELECT}
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {formatRate(r)}
              </option>
            ))}
          </select>
          <select
            aria-label={t('Duración del paso')}
            title={t('Tiempo simulado que avanza cada paso')}
            value={realtime.stepSize}
            onChange={(e) => realtime.setStepSize(Number(e.target.value))}
            className={SELECT}
          >
            {STEP_SIZES.map((t) => (
              <option key={t} value={t}>
                {`paso ${formatStep(t)}`}
              </option>
            ))}
          </select>
        </span>
      )}
      <span className="flex items-center gap-1.5">
        <CircleDot size={12} className={light} aria-hidden="true" />
        <span className="font-medium text-slate-700">{MODE_LABELS[analysis] ?? analysis}</span>
        <span className="text-slate-400">·</span>
        <span className="font-mono">{detail}</span>
      </span>
      <span className="flex-1" />
      <button
        type="button"
        onClick={tutor.toggle}
        data-tour="tutor"
        disabled={tutor.locked}
        aria-expanded={tutor.open && !tutor.locked}
        title={tutor.locked ? t('El tutor está desactivado durante el examen') : t('Explica qué le pasa al circuito y cómo arreglarlo')}
        className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-medium text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <GraduationCap size={14} /> {t('¿Por qué no funciona?')}
      </button>
      <span className="font-mono text-slate-500">{counts}</span>
    </footer>
  );
}
