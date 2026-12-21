import { formatEngineering } from '@elab/component-sdk';
import { Volume2, VolumeX } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { SilentSignalError, signalPlayer } from './audio';
import { t } from '../../../app/i18n';

/** Frecuencia por encima de la cual casi nadie oye nada. */
const AUDIBLE_MAX = 18_000;

const subscribe = (fn: () => void) => signalPlayer().subscribe(fn);
const playing = () => signalPlayer().playing;

/**
 * Botón para escuchar una señal por los altavoces (4 s en bucle). El nivel se normaliza:
 * se oye igual una señal de milivoltios que una de voltios.
 */
export function ListenButton({ id, axis, values, label, compact = false }: { readonly id: string; readonly axis: Float64Array; readonly values: Float64Array; readonly label: string; readonly compact?: boolean }) {
  const current = useSyncExternalStore(subscribe, playing);
  const [note, setNote] = useState<string | null>(null);
  const on = current === id;
  const toggle = () => {
    if (on) {
      signalPlayer().stop();
      return;
    }
    try {
      const clip = signalPlayer().play(id, axis, values);
      const f = clip.frequency;
      setNote(
        Number.isFinite(f)
          ? f > AUDIBLE_MAX
            ? t('{0}: demasiado agudo para oírse.', { 0: formatEngineering(f, 'Hz', 3) })
            : t('Sonando {0}.', { 0: formatEngineering(f, 'Hz', 3) })
          : 'Sonando.',
      );
    } catch (e) {
      setNote(e instanceof SilentSignalError ? e.message : t('El navegador no deja reproducir audio.'));
    }
  };
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        title={on ? t('Silenciar {0}', { 0: label }) : t('Escuchar {0} por los altavoces', { 0: label })}
        className={`btn ${on ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'btn-secondary'} px-2 py-0.5 text-xs`}
      >
        {on ? <VolumeX size={13} /> : <Volume2 size={13} />}
        {compact ? null : on ? t('Silenciar') : t('Escuchar')}
      </button>
      {!compact && note ? (
        <span role="status" className="text-[11px] text-slate-500">
          {note}
        </span>
      ) : null}
    </span>
  );
}
