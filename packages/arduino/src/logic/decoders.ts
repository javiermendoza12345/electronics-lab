import { levelAt, transitions, type Channel } from './trace.js';

/** Trozo de una trama reconocido en la señal. */
export interface Annotation {
  readonly start: number;
  readonly end: number;
  readonly kind: 'start' | 'stop' | 'address' | 'data' | 'error';
  /** Fila donde se dibuja: 0, o 1 para la segunda línea de datos (MISO). */
  readonly row: 0 | 1;
  readonly value?: number;
  /** Lectura (true) o escritura (false), en una dirección I2C. */
  readonly read?: boolean;
  /** Reconocimiento del receptor en I2C: false es NACK. */
  readonly ack?: boolean;
}

/** Velocidades normalizadas del puerto serie. */
export const BAUD_RATES = [300, 1200, 2400, 4800, 9600, 19_200, 31_250, 38_400, 57_600, 115_200, 230_400, 250_000, 460_800, 500_000, 921_600, 1_000_000];

/** Velocidad normalizada que corresponde al pulso más corto de la señal, o null si no hay pulsos. */
export function guessBaud(line: Channel): number | null {
  let shortest = Number.POSITIVE_INFINITY;
  let previous: number | null = null;
  for (const { time } of transitions(line)) {
    if (previous !== null) shortest = Math.min(shortest, time - previous);
    previous = time;
  }
  if (!Number.isFinite(shortest) || shortest <= 0) return null;
  const error = (baud: number): number => Math.abs(Math.log(shortest * baud));
  return BAUD_RATES.reduce((best, b) => (error(b) < error(best) ? b : best), BAUD_RATES[0]);
}

/** Tramas 8N1: cada una empieza con la línea a 0 y termina con un bit de parada a 1. */
export function decodeUart(line: Channel, baud: number, end = Number.POSITIVE_INFINITY): Annotation[] {
  const out: Annotation[] = [];
  const bit = 1 / baud;
  let free = Number.NEGATIVE_INFINITY;
  for (const { time, high } of transitions(line)) {
    // Media décima de bit de margen: los flancos de dos tramas seguidas casi coinciden.
    if (high || time < free - bit / 20) continue;
    if (time + 9.5 * bit > end) break;
    let value = 0;
    for (let i = 0; i < 8; i++) if (levelAt(line, time + (1.5 + i) * bit) === 1) value |= 1 << i;
    const stop = levelAt(line, time + 9.5 * bit) === 1;
    out.push({ start: time, end: time + 10 * bit, kind: stop ? 'data' : 'error', row: 0, value });
    free = time + (stop ? 9.5 : 10) * bit;
  }
  return out;
}

/** Condiciones de inicio y parada, dirección con lectura/escritura y bytes con su reconocimiento. */
export function decodeI2c(sda: Channel, scl: Channel): Annotation[] {
  const events = [
    ...[...transitions(sda)].map((e) => ({ ...e, clock: false })),
    ...[...transitions(scl)].map((e) => ({ ...e, clock: true })),
  ].sort((a, b) => a.time - b.time);
  const out: Annotation[] = [];
  let bits: number[] = [];
  let begun = 0;
  let last = 0;
  let state: 'idle' | 'address' | 'data' = 'idle';
  for (const e of events) {
    if (!e.clock) {
      // SDA solo cambia con SCL a 1 en las condiciones de inicio (baja) y de parada (sube).
      if (levelAt(scl, e.time) !== 1) continue;
      if (e.high && state === 'idle') continue;
      out.push({ start: e.time, end: e.time, kind: e.high ? 'stop' : 'start', row: 0 });
      state = e.high ? 'idle' : 'address';
      bits = [];
    } else if (e.high && state !== 'idle') {
      if (bits.length === 0) begun = e.time;
      bits.push(levelAt(sda, e.time) ?? 1);
      last = e.time;
    } else if (!e.high && bits.length === 9) {
      const byte = bits.slice(0, 8).reduce((acc, b) => (acc << 1) | b, 0);
      const half = (last - begun) / 16;
      const common = { start: begun - half, end: last + half, row: 0, ack: bits[8] === 0 } as const;
      out.push(state === 'address' ? { ...common, kind: 'address', value: byte >> 1, read: (byte & 1) === 1 } : { ...common, kind: 'data', value: byte });
      state = 'data';
      bits = [];
    }
  }
  return out;
}

export interface SpiOptions {
  /** Modo SPI, de 0 a 3 (CPOL × 2 + CPHA). */
  readonly mode: 0 | 1 | 2 | 3;
  readonly lsbFirst: boolean;
}

/** Bytes de MOSI (fila 0) y MISO (fila 1). Sin selección de chip, un hueco largo separa los bytes. */
export function decodeSpi(lines: { readonly sck: Channel; readonly mosi?: Channel | undefined; readonly miso?: Channel | undefined; readonly cs?: Channel | undefined }, options: SpiOptions): Annotation[] {
  const { sck, mosi, miso, cs } = lines;
  // Con CPOL = CPHA se muestrea en el flanco de subida; si no, en el de bajada.
  const rising = options.mode === 0 || options.mode === 3;
  const out: Annotation[] = [];
  let samples: number[] = [];
  const flush = (): void => {
    const [first, last] = [samples[0], samples.at(-1)];
    if (first !== undefined && last !== undefined && samples.length === 8) {
      const half = (last - first) / 14;
      for (const [row, line] of [mosi, miso].entries()) {
        if (!line) continue;
        const bits = samples.map((t) => levelAt(line, t) ?? 0);
        const value = (options.lsbFirst ? [...bits].reverse() : bits).reduce<number>((acc, b) => (acc << 1) | b, 0);
        out.push({ start: first - half, end: last + half, kind: 'data', row: row === 0 ? 0 : 1, value });
      }
    }
    samples = [];
  };
  for (const { time, high } of transitions(sck)) {
    if (high !== rising) continue;
    if (cs && levelAt(cs, time) === 1) {
      samples = [];
      continue;
    }
    const [previous, last] = [samples.at(-2), samples.at(-1)];
    if (previous !== undefined && last !== undefined && time - last > 4 * (last - previous)) samples = [];
    samples.push(time);
    if (samples.length === 8) flush();
  }
  return out;
}
