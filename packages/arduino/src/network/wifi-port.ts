import { decodeText, encodeText } from './bytes.js';
import type { TcpEnd } from './tcp.js';
import { AP_IP, type Listener, type Radio, type WifiNetwork, ROUTER_IP } from './wifi.js';

/** Primera operación de red: por debajo están las de lib/machine.py. */
export const FIRST_WIFI_OP = 40;

/** Operaciones de lib/network.py y lib/socket.py. */
const OP = {
  active: 40,
  connect: 41,
  disconnect: 42,
  status: 43,
  info: 44,
  accessPoint: 45,
  hostname: 46,
  fixedIp: 47,
  resolve: 48,
  open: 49,
  dial: 50,
  dialState: 51,
  bind: 52,
  listen: 53,
  accept: 54,
  send: 55,
  receive: 56,
  poll: 57,
  close: 58,
} as const;

/** Códigos de error de MicroPython, en negativo. */
const ERR = { notFound: -2, badFile: -9, again: -11, invalid: -22, tooMany: -23, inUse: -98, reset: -104, notConnected: -107, unreachable: -113, inProgress: -115 } as const;

/** Estados de `WLAN.status()` en el ESP32. */
const STATUS = { idle: 1000, connecting: 1001, connected: 1010, 'wrong-key': 202, 'no-network': 201 } as const;

const POLL = { read: 1, write: 4, error: 8, hangUp: 16 } as const;
const MAX_SOCKETS = 64;

interface Socket {
  port: number;
  listener: Listener | null;
  end: TcpEnd | null;
  /** Resultado de conectar: 0 si está hecho, o un error. */
  dial: number;
}

/** Módulos `network` y `socket` de una placa: traduce cada llamada de Python a la red simulada. */
export class WifiPort {
  readonly #net: WifiNetwork;
  readonly #radio: Radio;
  readonly #sockets = new Map<number, Socket>();
  #nextId = 0;

  constructor(net: WifiNetwork, radio: Radio) {
    this.#net = net;
    this.#radio = radio;
  }

  reset(): void {
    this.#sockets.clear();
    this.#radio.reset();
  }

  call(op: number, a: number, b: number, w: Uint8Array, r: Uint8Array): number {
    const radio = this.#radio;
    switch (op) {
      case OP.active:
        if (a >= 0) radio.setActive(a === 1);
        return Number(radio.active);
      case OP.connect: {
        const [ssid = '', key = ''] = decodeText(w).split('\0');
        radio.connect(ssid, key);
        return 0;
      }
      case OP.disconnect:
        radio.disconnect();
        return 0;
      case OP.status:
        return STATUS[radio.state];
      case OP.info:
        return this.#info(a, r);
      case OP.accessPoint: {
        const [ssid = '', password = ''] = decodeText(w).split('\0');
        radio.setAccessPoint(a === 1 ? { ssid: ssid || radio.defaultApName, password, channel: b } : null);
        return 0;
      }
      case OP.hostname:
        radio.hostname = decodeText(w);
        return 0;
      case OP.fixedIp:
        radio.fixedIp = decodeText(w) || null;
        if (radio.ip !== null && radio.fixedIp !== null) radio.ip = radio.fixedIp;
        return 0;
      case OP.resolve: {
        const ip = this.#net.resolve(decodeText(w), radio);
        return ip === null ? ERR.notFound : write(r, ip);
      }
      case OP.open:
        if (this.#sockets.size >= MAX_SOCKETS) return ERR.tooMany;
        this.#sockets.set(++this.#nextId, { port: 0, listener: null, end: null, dial: ERR.notConnected });
        return this.#nextId;
      default: {
        const socket = this.#sockets.get(a);
        return socket ? this.#socketCall(op, a, socket, b, w, r) : ERR.badFile;
      }
    }
  }

  #socketCall(op: number, id: number, s: Socket, b: number, w: Uint8Array, r: Uint8Array): number {
    switch (op) {
      case OP.dial:
        return this.#dial(s, decodeText(w), b);
      case OP.dialState:
        return s.dial;
      case OP.bind:
        if (b !== 0 && this.#radio.listeners.has(b)) return ERR.inUse;
        s.port = b;
        return 0;
      case OP.listen:
        if (s.port === 0) return ERR.invalid;
        s.listener ??= this.#radio.listen(s.port, b);
        return s.listener ? 0 : ERR.inUse;
      case OP.accept:
        return this.#accept(s, r);
      case OP.send: {
        if (!s.end || s.dial !== 0) return s.end ? s.dial : ERR.notConnected;
        if (s.end.state !== 'open') return ERR.reset;
        return w.length === 0 ? 0 : s.end.send(w) || ERR.again;
      }
      case OP.receive:
        return this.#receive(s, b === 1, r);
      case OP.poll:
        return this.#poll(s) & (b | POLL.error | POLL.hangUp);
      case OP.close:
        this.#sockets.delete(id);
        if (s.listener) this.#radio.closeListener(s.listener);
        s.end?.close();
        return 0;
      default:
        return ERR.invalid;
    }
  }

  #dial(s: Socket, ip: string, port: number): number {
    if (s.end || s.listener) return ERR.invalid;
    s.dial = ERR.inProgress;
    s.end = this.#net.connect(this.#radio, ip, port, (result) => {
      s.dial = result === 'open' ? 0 : result === 'refused' ? ERR.reset : ERR.unreachable;
      if (result !== 'open') this.#net.event(this.#radio, result, `${ip}:${port}`);
      this.#radio.timeline.wake();
    });
    return 0;
  }

  /** Conexión entrante: deja en `r` la dirección de quien llama y devuelve su socket. */
  #accept(s: Socket, r: Uint8Array): number {
    if (!s.listener) return ERR.invalid;
    if (s.listener.queue.length === 0) return ERR.again;
    if (this.#sockets.size >= MAX_SOCKETS) return ERR.tooMany;
    const end = s.listener.queue.shift() as TcpEnd;
    this.#sockets.set(++this.#nextId, { port: s.port, listener: null, end, dial: 0 });
    const from = end.peer?.address ?? { ip: '0.0.0.0', port: 0 };
    const bytes = encodeText(`${from.ip}:${from.port}`);
    r.fill(32);
    r.set(bytes.subarray(0, r.length));
    return this.#nextId;
  }

  /** Bytes leídos; 0 si el otro extremo cerró y ya no queda nada. */
  #receive(s: Socket, line: boolean, r: Uint8Array): number {
    const { end } = s;
    if (!end || s.dial !== 0) return end ? s.dial : ERR.notConnected;
    if (end.received.length > 0) return end.read(r, line);
    if (end.ended) return 0;
    return end.state === 'open' ? ERR.again : ERR.reset;
  }

  #poll(s: Socket): number {
    if (s.listener) return s.listener.queue.length > 0 ? POLL.read : 0;
    const { end } = s;
    if (!end) return POLL.hangUp;
    if (s.dial === ERR.inProgress) return 0;
    if (s.dial !== 0 || end.state === 'reset') return POLL.read | POLL.write | POLL.error;
    return (end.received.length > 0 || end.ended ? POLL.read : 0) | (end.room > 0 ? POLL.write : 0);
  }

  /** Datos en texto: 0 y 1, direcciones; 2 y 3, MAC (estación y punto de acceso); 4, redes al alcance; 5, señal y clientes. */
  #info(which: number, r: Uint8Array): number {
    const radio = this.#radio;
    switch (which) {
      case 0: {
        const gateway = radio.joined === 'lab' ? ROUTER_IP : AP_IP;
        return write(r, radio.ip === null ? '0.0.0.0,0.0.0.0,0.0.0.0,0.0.0.0' : `${radio.ip},255.255.255.0,${gateway},${gateway}`);
      }
      case 1:
        return write(r, `${AP_IP},255.255.255.0,${AP_IP},${AP_IP}`);
      case 2:
      case 3:
        return write(r, radio.mac(which === 3));
      case 4:
        return write(r, JSON.stringify(this.#net.scan(radio).map((x) => [x.ssid, x.bssid, x.channel, x.rssi, x.secure ? 3 : 0])));
      default:
        return write(r, `${this.#net.rssi(radio)},${this.#net.stations(radio)}`);
    }
  }
}

function write(out: Uint8Array, text: string): number {
  const bytes = encodeText(text).subarray(0, out.length);
  out.set(bytes);
  return bytes.length;
}
