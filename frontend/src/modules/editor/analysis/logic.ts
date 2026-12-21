import { decodeI2c, decodeSpi, decodeUart, emptyChannel, guessBaud, sliceChannel, transitions, type Annotation, type BoardSpec, type Channel, type LogicTrace } from '@elab/arduino';
import { t } from '../../../app/i18n';

/** Lógica del analizador lógico que no depende de React: disparo, decodificación y textos. */

/** Ventanas de tiempo que se pueden ver, de 20 µs a 5 s. */
export const SPANS = [20e-6, 50e-6, 100e-6, 200e-6, 500e-6, 1e-3, 2e-3, 5e-3, 10e-3, 20e-3, 50e-3, 0.1, 0.2, 0.5, 1, 2, 5] as const;
/** Parte de la ventana que queda antes del disparo. */
const PRE_TRIGGER = 0.1;
/** Canales que se muestran, como mucho, si no se eligen a mano. */
const AUTO_CHANNELS = 8;

export type Edge = 'rising' | 'falling';

export interface Trigger {
  readonly pin: string;
  readonly edge: Edge;
}

export interface DecoderSettings {
  readonly protocol: 'none' | 'uart' | 'i2c' | 'spi';
  readonly uart: { readonly line: string; /** 0 = automática. */ readonly baud: number };
  readonly i2c: { readonly sda: string; readonly scl: string };
  readonly spi: { readonly sck: string; readonly mosi: string; readonly miso: string; readonly cs: string; readonly mode: 0 | 1 | 2 | 3; readonly lsbFirst: boolean };
}

/** Pines habituales de cada bus en la placa. */
export function defaultDecoder(board: BoardSpec): DecoderSettings {
  const pins = Object.keys(board.pins);
  const pin = (i: number): string => pins[i] ?? '';
  return {
    protocol: 'none',
    uart: { line: board.uart?.tx ?? 'PB3', baud: 0 },
    i2c: board.i2c ?? { sda: pin(0), scl: pin(2) },
    spi: { ...(board.spi ?? { sck: pin(2), mosi: pin(1), miso: pin(0) }), cs: '', mode: 0, lsbFirst: false },
  };
}

/** Pines que usa el decodificador elegido. */
export function decoderPins(d: DecoderSettings): string[] {
  if (d.protocol === 'uart') return [d.uart.line];
  if (d.protocol === 'i2c') return [d.i2c.sda, d.i2c.scl];
  if (d.protocol === 'spi') return [d.spi.sck, d.spi.mosi, d.spi.miso, d.spi.cs].filter((p) => p !== '');
  return [];
}

/** Canales a la vista: los elegidos o los que se mueven, más los del decodificador, en el orden de la placa. */
export function visibleChannels(board: BoardSpec, trace: LogicTrace, chosen: readonly string[] | null, decoder: DecoderSettings): string[] {
  const pins = Object.keys(board.pins);
  const shown = new Set([...(chosen ?? pins.filter((p) => trace.active(p)).slice(0, AUTO_CHANNELS)), ...decoderPins(decoder)]);
  return pins.filter((p) => shown.has(p));
}

/** Instante del primer flanco pedido a partir de `armedAt`, o null si aún no ha llegado. */
export function findTrigger(trace: LogicTrace, trigger: Trigger, armedAt: number): number | null {
  const channel = trace.channels.get(trigger.pin);
  if (!channel) return null;
  for (const { time, high } of transitions(channel, armedAt)) if (high === (trigger.edge === 'rising')) return time;
  return null;
}

/** Comienzo de la ventana cuando ya se ha capturado entera alrededor del disparo; si no, null. */
export function triggeredStart(trace: LogicTrace, trigger: Trigger | null, armedAt: number, span: number): number | null {
  const at = trigger && findTrigger(trace, trigger, armedAt);
  if (at === null || trace.end < at + span * (1 - PRE_TRIGGER)) return null;
  return at - span * PRE_TRIGGER;
}

export interface Decoded {
  readonly annotations: readonly Annotation[];
  /** Velocidad usada, si es un puerto serie. */
  readonly baud: number | null;
}

/** Decodifica lo que se ve, empezando algo antes para no pillar la primera trama a medias. */
export function decodeWindow(trace: LogicTrace, d: DecoderSettings, start: number, span: number): Decoded {
  const end = start + span;
  const from = start - Math.max(span, 5e-3);
  const line = (pin: string): Channel => sliceChannel(trace.channels.get(pin) ?? emptyChannel(), from, end + span);
  const visible = (list: Annotation[]): Annotation[] => list.filter((a) => a.end >= start && a.start <= end);
  if (d.protocol === 'uart') {
    const baud = d.uart.baud || guessBaud(trace.channels.get(d.uart.line) ?? emptyChannel());
    return { baud, annotations: baud === null ? [] : visible(decodeUart(line(d.uart.line), baud, trace.end)) };
  }
  if (d.protocol === 'i2c') return { baud: null, annotations: visible(decodeI2c(line(d.i2c.sda), line(d.i2c.scl))) };
  if (d.protocol === 'spi') {
    const { sck, mosi, miso, cs, mode, lsbFirst } = d.spi;
    const optional = (pin: string) => (pin === '' ? undefined : line(pin));
    return { baud: null, annotations: visible(decodeSpi({ sck: line(sck), mosi: optional(mosi), miso: optional(miso), cs: optional(cs) }, { mode, lsbFirst })) };
  }
  return { baud: null, annotations: [] };
}

const hex = (v: number): string => `0x${v.toString(16).toUpperCase().padStart(2, '0')}`;
const printable = (v: number): boolean => v >= 0x20 && v < 0x7f;

/** Texto corto de una anotación: lo que cabe dentro de su recuadro. */
export function annotationText(a: Annotation, protocol: DecoderSettings['protocol']): string {
  if (a.kind === 'start') return 'S';
  if (a.kind === 'stop') return 'P';
  const value = a.value ?? 0;
  if (a.kind === 'error') return `${hex(value)} ?`;
  if (protocol === 'uart') return printable(value) ? String.fromCodePoint(value) : hex(value);
  if (protocol === 'spi') return hex(value);
  const direction = a.kind === 'address' ? (a.read ? ' R' : ' W') : '';
  return `${hex(value)}${direction}${a.ack === false ? ' NACK' : ''}`;
}

/** Lo decodificado en la ventana, en texto: una línea por transacción I2C o por línea de datos. */
export function decodedLines(d: Decoded, protocol: DecoderSettings['protocol']): string[] {
  const { annotations } = d;
  if (protocol === 'uart') {
    const text = annotations.map((a) => {
      const v = a.value ?? 0;
      if (a.kind === 'error') return `[${hex(v)}?]`;
      return v === 0x0a || printable(v) ? String.fromCodePoint(v) : v === 0x0d ? '' : `[${hex(v)}]`;
    });
    return text.join('').split('\n').filter((l) => l !== '');
  }
  if (protocol === 'spi') {
    return (['MOSI', 'MISO'] as const).flatMap((name, row) => {
      const bytes = annotations.filter((a) => a.row === row).map((a) => hex(a.value ?? 0));
      return bytes.length > 0 ? [`${name}: ${bytes.join(' ')}`] : [];
    });
  }
  const lines: string[] = [];
  let line: string[] = [];
  const flush = () => {
    if (line.length > 0) lines.push(line.join(' '));
    line = [];
  };
  for (const a of annotations) {
    if (a.kind === 'start' || a.kind === 'stop') flush();
    else if (a.kind === 'address') line = [t('{0} {1}:', { 0: a.read ? t('Lee de') : t('Escribe en'), 1: hex(a.value ?? 0) }), ...(a.ack === false ? [t('nadie responde (NACK)')] : [])];
    else line.push(hex(a.value ?? 0));
  }
  flush();
  return lines;
}

/** Pulso de un canal que contiene el instante `at`: su duración y, si se repite, su frecuencia. */
export function pulseAt(channel: Channel, at: number): { readonly width: number; readonly period: number | null } | null {
  let previous: number | null = null;
  let before: number | null = null;
  for (const { time } of transitions(channel, at - 5)) {
    if (time > at) return previous === null ? null : { width: time - previous, period: before === null ? null : time - before };
    before = previous;
    previous = time;
  }
  return null;
}
