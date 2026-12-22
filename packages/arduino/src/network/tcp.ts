import { ByteQueue } from './bytes.js';

/** Reloj simulado al que se anclan los sucesos de la red, en microsegundos. */
export interface Timeline {
  now(): number;
  after(us: number, run: () => void): void;
  /** Despierta al programa de la placa, que quizá espera datos. */
  wake(): void;
}

/** Tiempo que tarda un paquete en la red simulada, en un sentido (µs). */
export const LATENCY_US = 2000;
/** Coste por byte: unos 10 Mbit/s, lo que da de sí el WiFi de un ESP32. */
const US_PER_BYTE = 0.8;
/** Ventana de recepción de TCP del ESP32: quien envía espera si el otro no lee. */
const WINDOW = 5760;

export type TcpState = 'connecting' | 'open' | 'reset' | 'closed';

export interface TcpAddress {
  readonly ip: string;
  readonly port: number;
}

/** Un extremo de una conexión TCP. */
export class TcpEnd {
  readonly timeline: Timeline;
  readonly address: TcpAddress;
  state: TcpState = 'connecting';
  /** El otro extremo ya no enviará más. */
  ended = false;
  readonly received = new ByteQueue();
  /** Los extremos que no son una placa leen en cuanto llega algo. */
  onData: ((bytes: Uint8Array) => void) | null = null;
  onClose: ((reset: boolean) => void) | null = null;
  #peer: TcpEnd | null = null;
  /** Bytes enviados que aún no han llegado al otro extremo. */
  #inFlight = 0;
  /** Hora de la última entrega programada: los paquetes no se adelantan. */
  #lastArrival = 0;

  constructor(timeline: Timeline, address: TcpAddress) {
    this.timeline = timeline;
    this.address = address;
  }

  static pair(a: TcpEnd, b: TcpEnd): void {
    a.#peer = b;
    b.#peer = a;
  }

  get peer(): TcpEnd | null {
    return this.#peer;
  }

  /** Bytes que se pueden enviar ahora sin desbordar al otro extremo. */
  get room(): number {
    const peer = this.#peer;
    if (this.state !== 'open' || !peer) return 0;
    return peer.onData ? Number.MAX_SAFE_INTEGER : Math.max(0, WINDOW - this.#inFlight - peer.received.length);
  }

  /** Programa algo en el otro extremo, detrás de todo lo enviado antes. */
  #deliver(bytes: number, run: (peer: TcpEnd) => void): void {
    const peer = this.#peer;
    if (!peer) return;
    const now = peer.timeline.now();
    const at = Math.max(now + LATENCY_US, this.#lastArrival) + bytes * US_PER_BYTE;
    this.#lastArrival = at;
    peer.timeline.after(at - now, () => run(peer));
  }

  /** Envía lo que quepa y devuelve cuántos bytes ha aceptado. */
  send(bytes: Uint8Array): number {
    const n = Math.min(bytes.length, this.room);
    if (n === 0) return 0;
    const data = bytes.slice(0, n);
    this.#inFlight += n;
    this.#deliver(n, (peer) => {
      this.#inFlight -= n;
      if (peer.state !== 'open') return;
      if (peer.onData) peer.onData(data);
      else {
        peer.received.push(data);
        peer.timeline.wake();
      }
    });
    return n;
  }

  /** Lee lo recibido: al hacer sitio, el otro extremo puede seguir enviando. */
  read(out: Uint8Array, line: boolean): number {
    const n = this.received.read(out, line);
    if (n > 0) this.#peer?.timeline.wake();
    return n;
  }

  close(): void {
    if (this.state === 'closed') return;
    const wasOpen = this.state === 'open';
    this.state = 'closed';
    if (!wasOpen) return;
    this.#deliver(0, (peer) => {
      if (peer.state !== 'open' || peer.ended) return;
      peer.ended = true;
      peer.onClose?.(false);
      peer.timeline.wake();
    });
  }

  /** Corta la conexión en los dos extremos: se perdió el WiFi o la placa se reinició. */
  reset(): void {
    this.#broken();
    const peer = this.#peer;
    if (peer) peer.#broken();
  }

  #broken(): void {
    if (this.state === 'closed' || this.state === 'reset') return;
    this.state = 'reset';
    this.onClose?.(true);
    this.timeline.wake();
  }
}
