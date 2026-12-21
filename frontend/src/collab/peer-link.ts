/**
 * Conexión directa entre dos navegadores (WebRTC, canal de datos cifrado). Parte los
 * mensajes grandes en trozos: los navegadores solo garantizan mensajes pequeños.
 */

const CHUNK = 16_000;
/** Un mensaje mayor que esto no puede ser un proyecto: se corta la conexión. */
const MAX_MESSAGE = 40 * 1024 * 1024;
/** Los servidores STUN pueden no responder: se sigue con las direcciones que haya. */
const GATHER_MS = 3000;
const KEEP_TRYING_MS = 5000;

/**
 * STUN solo le dice a cada navegador cuál es su dirección pública, para poder conectarse
 * fuera de la misma red. No ve el proyecto ni interviene en la sesión.
 */
const PUBLIC_STUN: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

export interface PeerEvents {
  readonly onOpen: () => void;
  readonly onMessage: (type: number, data: Uint8Array) => void;
  /** Solo después de haberse abierto. */
  readonly onClose: () => void;
}

export const webRtcAvailable = (): boolean => typeof RTCPeerConnection !== 'undefined';

/** Parte un mensaje en tramas: tipo, si sigue otra trama, y datos. */
export function frames(type: number, data: Uint8Array, size = CHUNK): Uint8Array<ArrayBuffer>[] {
  const out: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  do {
    const part = data.subarray(at, at + size);
    at += size;
    const frame = new Uint8Array(part.length + 2);
    frame[0] = type;
    frame[1] = at < data.length ? 1 : 0;
    frame.set(part, 2);
    out.push(frame);
  } while (at < data.length);
  return out;
}

/** Vuelve a unir las tramas. Lanza un error si el mensaje es desmesurado o está mal formado. */
export class FrameReader {
  #parts: Uint8Array[] = [];
  #size = 0;

  push(frame: Uint8Array): { readonly type: number; readonly data: Uint8Array } | null {
    if (frame.length < 2) throw new Error('Trama incompleta.');
    const part = frame.subarray(2);
    this.#size += part.length;
    if (this.#size > MAX_MESSAGE) throw new Error('Mensaje demasiado grande.');
    this.#parts.push(part);
    if (frame[1] === 1) return null;
    const data = new Uint8Array(this.#size);
    let at = 0;
    for (const p of this.#parts) {
      data.set(p, at);
      at += p.length;
    }
    this.#parts = [];
    this.#size = 0;
    return { type: frame[0] ?? 0, data };
  }
}

export class PeerLink {
  readonly #pc: RTCPeerConnection;
  readonly #events: PeerEvents;
  readonly #reader = new FrameReader();
  #channel: RTCDataChannel | null = null;
  #opened = false;
  #closed = false;
  #retry: ReturnType<typeof setInterval> | null = null;

  constructor(events: PeerEvents, options: { readonly stun: boolean }) {
    this.#events = events;
    this.#pc = new RTCPeerConnection({ iceServers: options.stun ? PUBLIC_STUN : [] });
    this.#pc.addEventListener('datachannel', (e) => this.#use(e.channel));
    this.#pc.addEventListener('connectionstatechange', () => {
      // «disconnected» puede recuperarse solo; «failed», una vez abierta, ya no.
      if (this.#opened && this.#pc.connectionState === 'failed') this.#lost();
    });
  }

  async invite(): Promise<string> {
    this.#use(this.#pc.createDataChannel('elab', { ordered: true }));
    await this.#pc.setLocalDescription(await this.#pc.createOffer());
    return this.#gathered();
  }

  async answer(sdp: string): Promise<string> {
    await this.#pc.setRemoteDescription({ type: 'offer', sdp });
    await this.#pc.setLocalDescription(await this.#pc.createAnswer());
    this.#keepTrying(sdp);
    return this.#gathered();
  }

  async accept(sdp: string): Promise<void> {
    await this.#pc.setRemoteDescription({ type: 'answer', sdp });
  }

  send(type: number, data: Uint8Array): void {
    const channel = this.#channel;
    if (channel?.readyState !== 'open') return;
    for (const f of frames(type, data)) channel.send(f);
  }

  /** Lo pendiente de enviar; sirve para no acumular posiciones de cursor en una red lenta. */
  get backlog(): number {
    return this.#channel?.bufferedAmount ?? 0;
  }

  close(): void {
    this.#closed = true;
    this.#stopTrying();
    this.#channel?.close();
    this.#pc.close();
  }

  /**
   * Quien se une empieza a buscar al otro en cuanto responde, pero su código puede tardar
   * minutos en llegar (se envía a mano) y el navegador se rinde a los pocos segundos. Volver
   * a añadir las direcciones reabre los intentos hasta que se conecta.
   */
  #keepTrying(offer: string): void {
    const mid = this.#pc.getTransceivers()[0]?.mid ?? '0';
    const candidates = offer.split(/\r?\n/).filter((l) => l.startsWith('a=candidate:')).map((l) => l.slice(2));
    this.#retry = setInterval(() => {
      for (const candidate of candidates) this.#pc.addIceCandidate({ candidate, sdpMid: mid, sdpMLineIndex: 0 }).catch(() => undefined);
    }, KEEP_TRYING_MS);
  }

  #stopTrying(): void {
    if (this.#retry) clearInterval(this.#retry);
    this.#retry = null;
  }

  #lost(): void {
    if (this.#closed) return;
    this.close();
    this.#events.onClose();
  }

  #use(channel: RTCDataChannel): void {
    this.#channel = channel;
    channel.binaryType = 'arraybuffer';
    const open = () => {
      if (this.#opened || this.#closed) return;
      this.#opened = true;
      this.#stopTrying();
      this.#events.onOpen();
    };
    channel.addEventListener('open', open);
    channel.addEventListener('close', () => this.#lost());
    channel.addEventListener('message', (e: MessageEvent<unknown>) => {
      if (!(e.data instanceof ArrayBuffer)) return;
      try {
        const message = this.#reader.push(new Uint8Array(e.data));
        if (message) this.#events.onMessage(message.type, message.data);
      } catch {
        // Datos que no entendemos: mejor cortar que dejar el proyecto a medias.
        this.#lost();
      }
    });
    if (channel.readyState === 'open') open();
  }

  /** Espera a conocer las direcciones propias: sin servidor, van todas en el mismo código. */
  async #gathered(): Promise<string> {
    if (this.#pc.iceGatheringState !== 'complete') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, GATHER_MS);
        this.#pc.addEventListener('icegatheringstatechange', () => {
          if (this.#pc.iceGatheringState !== 'complete') return;
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const sdp = this.#pc.localDescription?.sdp;
    if (!sdp) throw new Error('El navegador no pudo preparar la conexión.');
    return sdp;
  }
}
