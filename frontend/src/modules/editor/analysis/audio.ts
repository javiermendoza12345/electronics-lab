import { measure, resampleUniform, triggerTimes } from '@elab/analog';

/**
 * Escuchar una señal del circuito por los altavoces. Un transitorio dura milisegundos, así
 * que se toma un trozo con periodos completos (de cruce a cruce del valor medio) y se
 * repite en bucle: un tono continuo sin chasquidos. El remuestreo promedia, de modo que
 * una portadora de radio se oye como lo que es (nada) y no como un tono falso.
 */

export interface AudioClip {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  /** Trozo que se repite (s, dentro de `samples`); igual a la duración si no es periódica. */
  readonly loopStart: number;
  readonly loopEnd: number;
  /** Frecuencia principal (Hz), o NaN si no se distingue. */
  readonly frequency: number;
  /** Amplitud de pico de la señal original (V o A), antes de normalizar. */
  readonly peak: number;
}

export class SilentSignalError extends Error {
  override readonly name = 'SilentSignalError';
}

/** Por debajo de este pico a pico la señal se considera continua: no hay nada que oír. */
const SILENT = 1e-6;
/** Pico al que se normaliza el audio (deja margen para no saturar). */
const LEVEL = 0.8;

/** Prepara el audio de la señal (t, y): segunda mitad del transitorio, sin continua y normalizado. */
export function audioClip(t: ArrayLike<number>, y: ArrayLike<number>, sampleRate: number): AudioClip {
  const end = t[t.length - 1] ?? 0;
  const from = end / 2;
  const m = measure(t, y, from);
  if (!(m.peakToPeak > SILENT)) throw new SilentSignalError('La señal no cambia: es continua y no se oye nada. Elige otro punto o alarga el transitorio.');
  // Periodos completos: del primer al último cruce ascendente del valor medio.
  const crossings = triggerTimes(t, y, m.mean, 'rising', m.peakToPeak * 0.1, from, end);
  const periodic = crossings.length >= 2;
  const a = periodic ? (crossings[0] ?? from) : from;
  const b = periodic ? (crossings[crossings.length - 1] ?? end) : end;
  const n = Math.max(2, Math.round((b - a) * sampleRate));
  const raw = resampleUniform(t, y, a, b, n);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = (raw[i] ?? 0) - m.mean;
    raw[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  const samples = new Float32Array(n);
  const k = peak > 0 ? LEVEL / peak : 0;
  for (let i = 0; i < n; i++) samples[i] = (raw[i] ?? 0) * k;
  const duration = n / sampleRate;
  return { samples, sampleRate, loopStart: 0, loopEnd: duration, frequency: m.frequency, peak: m.peakToPeak / 2 };
}

/** Reproductor único de la aplicación: sonar una señal detiene la anterior. */
class SignalPlayer {
  #ctx: AudioContext | null = null;
  #source: AudioBufferSourceNode | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #listeners = new Set<(playing: string | null) => void>();
  #playing: string | null = null;

  get playing(): string | null {
    return this.#playing;
  }

  subscribe(fn: (playing: string | null) => void): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  /** Reproduce la señal en bucle durante `seconds` segundos. Devuelve el clip preparado. */
  play(id: string, t: ArrayLike<number>, y: ArrayLike<number>, seconds = 4, volume = 0.5): AudioClip {
    this.stop();
    this.#ctx ??= new AudioContext();
    const ctx = this.#ctx;
    void ctx.resume();
    const clip = audioClip(t, y, ctx.sampleRate);
    const buffer = ctx.createBuffer(1, clip.samples.length, clip.sampleRate);
    buffer.copyToChannel(clip.samples as Float32Array<ArrayBuffer>, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = clip.loopStart;
    source.loopEnd = clip.loopEnd;
    // Entrada y salida suaves para que no chasque al empezar ni al acabar.
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.03);
    gain.gain.setValueAtTime(volume, now + seconds - 0.08);
    gain.gain.linearRampToValueAtTime(0, now + seconds);
    source.connect(gain).connect(ctx.destination);
    source.start();
    source.stop(now + seconds);
    this.#source = source;
    this.#set(id);
    this.#timer = setTimeout(() => this.stop(), seconds * 1000);
    return clip;
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    try {
      this.#source?.stop();
    } catch {
      // Ya estaba parado.
    }
    this.#source = null;
    this.#set(null);
  }

  #set(id: string | null): void {
    this.#playing = id;
    for (const fn of this.#listeners) fn(id);
  }
}

let player: SignalPlayer | null = null;
export const signalPlayer = (): SignalPlayer => (player ??= new SignalPlayer());
