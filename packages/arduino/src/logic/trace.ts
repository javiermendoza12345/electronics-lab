import type { LogicEdges, PinEdges } from './capture.js';

/** Señal digital en el tiempo: flancos ordenados. Antes del primero no se sabe su nivel. */
export interface Channel {
  readonly times: number[];
  readonly levels: number[];
}

/** Flancos que se guardan de cada canal; al pasarse, se tiran los más antiguos. */
const MAX_CHANNEL_EDGES = 60_000;

export const emptyChannel = (): Channel => ({ times: [], levels: [] });

/** Posición del primer flanco posterior a `t`. */
export function firstAfter(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((times[mid] ?? 0) <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Nivel (0 o 1) en el instante `t`, o null si la captura empezó después. */
export function levelAt(c: Channel, t: number): 0 | 1 | null {
  const i = firstAfter(c.times, t) - 1;
  return i < 0 ? null : c.levels[i] === 1 ? 1 : 0;
}

function insert(c: Channel, time: number, level: number): void {
  let i = c.times.length;
  while (i > 0 && (c.times[i - 1] ?? 0) > time) i--;
  if (i === c.times.length) {
    c.times.push(time);
    c.levels.push(level);
  } else {
    c.times.splice(i, 0, time);
    c.levels.splice(i, 0, level);
  }
}

/** Solo los cambios de nivel de verdad: `from` y siguientes, sin repetidos. */
export function* transitions(c: Channel, from = Number.NEGATIVE_INFINITY): Generator<{ readonly time: number; readonly high: boolean }> {
  let last = levelAt(c, from);
  for (let i = firstAfter(c.times, from); i < c.times.length; i++) {
    // De varios flancos en el mismo instante cuenta el último.
    if (c.times[i + 1] === c.times[i]) continue;
    const level = c.levels[i] === 1 ? 1 : 0;
    if (level !== last && last !== null) yield { time: c.times[i] ?? 0, high: level === 1 };
    last = level;
  }
}

/** Trozo de una señal entre dos instantes, con el nivel que tenía al empezar. */
export function sliceChannel(c: Channel, from: number, to: number): Channel {
  const i = firstAfter(c.times, from);
  const j = firstAfter(c.times, to);
  const level = levelAt(c, from);
  return level === null ? { times: c.times.slice(i, j), levels: c.levels.slice(i, j) } : { times: [from, ...c.times.slice(i, j)], levels: [level, ...c.levels.slice(i, j)] };
}

/** Captura que va creciendo con los flancos de cada fotograma. */
export class LogicTrace {
  readonly channels = new Map<string, Channel>();
  /** Instante (s) hasta el que se ha capturado. */
  end = 0;
  /** Se perdieron flancos: hay huecos en la captura. */
  overflow = false;

  append(edges: LogicEdges, time: number): void {
    this.end = Math.max(this.end, time);
    this.overflow ||= edges.overflow;
    for (const [pin, e] of Object.entries(edges.pins)) this.#merge(pin, e);
  }

  #merge(pin: string, { times, levels }: PinEdges): void {
    let c = this.channels.get(pin);
    if (!c) {
      c = emptyChannel();
      this.channels.set(pin, c);
    }
    for (let i = 0; i < times.length; i++) insert(c, times[i] ?? 0, levels[i] ?? 0);
    const extra = c.times.length - MAX_CHANNEL_EDGES;
    if (extra > MAX_CHANNEL_EDGES / 10) {
      c.times.splice(0, extra);
      c.levels.splice(0, extra);
    }
  }

  /** ¿Ha cambiado de nivel alguna vez desde que empezó la captura? */
  active(pin: string): boolean {
    const c = this.channels.get(pin);
    return c !== undefined && !transitions(c).next().done;
  }
}
