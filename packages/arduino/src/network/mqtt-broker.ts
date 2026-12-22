import { ByteQueue, decodeText, encodeText } from './bytes.js';
import type { TcpEnd } from './tcp.js';

/** Mensaje publicado en el broker. */
export interface MqttMessage {
  /** Segundo simulado en que llegó. */
  readonly time: number;
  /** Cliente que lo publicó. */
  readonly from: string;
  readonly topic: string;
  readonly payload: string;
  readonly retain: boolean;
}

interface Publication {
  readonly topic: string;
  readonly payload: Uint8Array;
  readonly qos: number;
  readonly retain: boolean;
}

/** Lo que el broker recuerda de un cliente, a veces aunque se desconecte (sesión persistente). */
interface Session {
  readonly clientId: string;
  readonly clean: boolean;
  /** Filtro -> calidad de servicio concedida. */
  readonly filters: Map<string, number>;
  readonly pending: Publication[];
  connection: Connection | null;
  packetId: number;
}

/** Tipos de paquete de MQTT 3.1.1. */
const PACKET = { connect: 1, connack: 2, publish: 3, puback: 4, pubrec: 5, pubrel: 6, pubcomp: 7, subscribe: 8, suback: 9, unsubscribe: 10, unsuback: 11, pingreq: 12, pingresp: 13, disconnect: 14 } as const;

/** Mensajes guardados para un cliente ausente. */
const MAX_PENDING = 100;
const MAX_PACKET = 256 * 1024;

/** ¿Encaja un tema con un filtro? `+` vale por un nivel y `#` por todos los que siguen. */
export function topicMatches(filter: string, topic: string): boolean {
  const f = filter.split('/');
  const levels = topic.split('/');
  // Los comodines iniciales no ven los temas internos ($SYS).
  if (topic.startsWith('$') && (f[0] === '#' || f[0] === '+')) return false;
  for (let i = 0; i < f.length; i++) {
    if (f[i] === '#') return i === f.length - 1;
    if (i >= levels.length || (f[i] !== '+' && f[i] !== levels[i])) return false;
  }
  return f.length === levels.length;
}

const validFilter = (filter: string): boolean => filter !== '' && filter.split('/').every((level, i, all) => (level === '#' ? i === all.length - 1 : level === '+' || !/[+#]/.test(level)));
const validTopic = (topic: string): boolean => topic !== '' && !/[+#]/.test(topic);

function packet(type: number, flags: number, ...parts: readonly Uint8Array[]): Uint8Array {
  let length = parts.reduce((n, p) => n + p.length, 0);
  const head = [(type << 4) | flags];
  do {
    const more = length > 127;
    head.push((length & 127) | (more ? 128 : 0));
    length >>= 7;
  } while (length > 0);
  const out = new ByteQueue();
  for (const p of [Uint8Array.from(head), ...parts]) out.push(p);
  return out.peek();
}

const uint16 = (n: number): Uint8Array => Uint8Array.of(n >> 8, n & 255);

/** Lee los campos de un paquete en orden. */
class Fields {
  #at = 0;
  readonly #data: Uint8Array;

  constructor(data: Uint8Array) {
    this.#data = data;
  }

  get left(): number {
    return this.#data.length - this.#at;
  }

  byte(): number {
    return this.#data[this.#at++] ?? 0;
  }

  uint16(): number {
    return (this.byte() << 8) | this.byte();
  }

  bytes(count = this.left): Uint8Array {
    const out = this.#data.slice(this.#at, this.#at + count);
    this.#at += count;
    return out;
  }

  text(): string {
    return decodeText(this.bytes(this.uint16()));
  }
}

/** Broker MQTT 3.1.1 dentro del simulador: temas con comodines, retenidos, testamento y QoS 0 y 1. */
export class MqttBroker {
  readonly #sessions = new Map<string, Session>();
  readonly #retained = new Map<string, Publication>();
  readonly #published: (message: MqttMessage) => void;
  #anonymous = 0;

  constructor(published: (message: MqttMessage) => void) {
    this.#published = published;
  }

  /** Clientes conectados ahora mismo. */
  get clients(): readonly string[] {
    return [...this.#sessions.values()].filter((s) => s.connection).map((s) => s.clientId);
  }

  serve(end: TcpEnd): void {
    new Connection(this, end).start();
  }

  /** Abre (o recupera) la sesión de un cliente. Devuelve si ya existía. */
  open(connection: Connection, clientId: string, clean: boolean): { readonly session: Session; readonly present: boolean } {
    const id = clientId || `anonimo-${++this.#anonymous}`;
    const old = this.#sessions.get(id);
    // Dos clientes con el mismo nombre: el broker echa al primero, como hacen los reales.
    old?.connection?.kick();
    const present = old !== undefined && !old.clean && !clean;
    const session: Session = present ? old : { clientId: id, clean, filters: new Map(), pending: [], connection: null, packetId: 0 };
    session.connection = connection;
    this.#sessions.set(id, session);
    return { session, present };
  }

  leave(session: Session, connection: Connection): void {
    if (session.connection !== connection) return;
    session.connection = null;
    if (session.clean && this.#sessions.get(session.clientId) === session) this.#sessions.delete(session.clientId);
  }

  subscribe(session: Session, filter: string, qos: number): void {
    session.filters.set(filter, qos);
    for (const p of this.#retained.values()) if (topicMatches(filter, p.topic)) this.#send(session, { ...p, qos: Math.min(p.qos, qos), retain: true });
  }

  publish(from: string, p: Publication, time: number): void {
    if (p.retain) {
      // Un mensaje retenido vacío borra el anterior.
      if (p.payload.length === 0) this.#retained.delete(p.topic);
      else this.#retained.set(p.topic, p);
    }
    this.#published({ time, from, topic: p.topic, payload: decodeText(p.payload), retain: p.retain });
    for (const session of this.#sessions.values()) {
      const granted = [...session.filters].filter(([f]) => topicMatches(f, p.topic)).map(([, q]) => q);
      if (granted.length > 0) this.#send(session, { ...p, qos: Math.min(p.qos, Math.max(...granted)), retain: false });
    }
  }

  #send(session: Session, p: Publication): void {
    if (session.connection) session.connection.deliver(p);
    else if (p.qos > 0 && session.pending.length < MAX_PENDING) session.pending.push(p);
  }
}

/** Un cliente conectado al broker por TCP. */
class Connection {
  readonly #broker: MqttBroker;
  readonly #end: TcpEnd;
  readonly #input = new ByteQueue();
  #session: Session | null = null;
  #will: Publication | null = null;
  #keepaliveUs = 0;
  #lastPacket = 0;
  #closed = false;

  constructor(broker: MqttBroker, end: TcpEnd) {
    this.#broker = broker;
    this.#end = end;
  }

  start(): void {
    this.#end.onData = (bytes) => this.#receive(bytes);
    this.#end.onClose = () => this.#finish();
  }

  get #seconds(): number {
    return this.#end.timeline.now() / 1e6;
  }

  kick(): void {
    this.#finish();
  }

  deliver(p: Publication): void {
    const session = this.#session;
    if (!session) return;
    const topic = encodeText(p.topic);
    const id: Uint8Array[] = [];
    if (p.qos > 0) {
      session.packetId = (session.packetId % 65535) + 1;
      id.push(uint16(session.packetId));
    }
    this.#end.send(packet(PACKET.publish, (p.qos << 1) | Number(p.retain), uint16(topic.length), topic, ...id, p.payload));
  }

  #receive(bytes: Uint8Array): void {
    this.#input.push(bytes);
    this.#lastPacket = this.#end.timeline.now();
    while (!this.#closed) {
      const data = this.#input.peek();
      let length = 0;
      let at = 1;
      let byte: number | undefined;
      do {
        byte = data[at];
        if (byte === undefined) return;
        length |= (byte & 127) << (7 * (at - 1));
        at++;
      } while (byte & 128 && at < 5);
      if (length > MAX_PACKET) return this.#finish();
      if (data.length < at + length) return;
      const first = data[0] ?? 0;
      const body = data.slice(at, at + length);
      this.#input.skip(at + length);
      this.#handle(first >> 4, first & 15, new Fields(body));
    }
  }

  #handle(type: number, flags: number, f: Fields): void {
    const session = this.#session;
    if (type === PACKET.connect && !session) return this.#connect(f);
    // El primer paquete tiene que ser CONNECT, y solo puede haber uno.
    if (!session || type === PACKET.connect) return this.#finish();
    switch (type) {
      case PACKET.publish:
        return this.#publish(session, flags, f);
      case PACKET.pubrel:
        this.#end.send(packet(PACKET.pubcomp, 0, uint16(f.uint16())));
        return;
      case PACKET.subscribe:
        return this.#subscribe(session, f);
      case PACKET.unsubscribe: {
        const id = f.uint16();
        while (f.left > 0) session.filters.delete(f.text());
        this.#end.send(packet(PACKET.unsuback, 0, uint16(id)));
        return;
      }
      case PACKET.pingreq:
        this.#end.send(packet(PACKET.pingresp, 0));
        return;
      case PACKET.disconnect:
        // Despedida correcta: no se publica el testamento.
        this.#will = null;
        return this.#finish();
      default:
    }
  }

  #connect(f: Fields): void {
    const protocol = f.text();
    const level = f.byte();
    const flags = f.byte();
    const keepalive = f.uint16();
    if (protocol !== 'MQTT' || level !== 4) {
      this.#end.send(packet(PACKET.connack, 0, Uint8Array.of(0, 1)));
      return this.#finish();
    }
    const clientId = f.text();
    if (flags & 4) {
      const topic = f.text();
      this.#will = { topic, payload: f.bytes(f.uint16()), qos: Math.min(1, (flags >> 3) & 3), retain: (flags & 32) !== 0 };
    }
    // Usuario y contraseña: el broker de prácticas acepta cualquiera.
    const { session, present } = this.#broker.open(this, clientId, (flags & 2) !== 0);
    this.#session = session;
    this.#end.send(packet(PACKET.connack, 0, Uint8Array.of(Number(present), 0)));
    for (const p of session.pending.splice(0)) this.deliver(p);
    this.#keepaliveUs = keepalive * 1.5e6;
    if (this.#keepaliveUs > 0) this.#watch(this.#keepaliveUs);
  }

  /** Sin noticias durante una vez y media el keepalive, el cliente se da por perdido. */
  #watch(us: number): void {
    this.#end.timeline.after(us, () => {
      if (this.#closed) return;
      const silent = this.#end.timeline.now() - this.#lastPacket;
      if (silent >= this.#keepaliveUs) this.#finish();
      else this.#watch(this.#keepaliveUs - silent);
    });
  }

  #publish(session: Session, flags: number, f: Fields): void {
    const qos = (flags >> 1) & 3;
    const topic = f.text();
    if (!validTopic(topic)) return this.#finish();
    const id = qos > 0 ? f.uint16() : 0;
    if (qos === 1) this.#end.send(packet(PACKET.puback, 0, uint16(id)));
    if (qos === 2) this.#end.send(packet(PACKET.pubrec, 0, uint16(id)));
    this.#broker.publish(session.clientId, { topic, payload: f.bytes(), qos: Math.min(1, qos), retain: (flags & 1) !== 0 }, this.#seconds);
  }

  #subscribe(session: Session, f: Fields): void {
    const id = f.uint16();
    const wanted: { readonly filter: string; readonly qos: number }[] = [];
    while (f.left > 0) wanted.push({ filter: f.text(), qos: Math.min(1, f.byte()) });
    this.#end.send(packet(PACKET.suback, 0, uint16(id), Uint8Array.from(wanted.map((w) => (validFilter(w.filter) ? w.qos : 0x80)))));
    for (const w of wanted) if (validFilter(w.filter)) this.#broker.subscribe(session, w.filter, w.qos);
  }

  #finish(): void {
    if (this.#closed) return;
    this.#closed = true;
    if (this.#session) this.#broker.leave(this.#session, this);
    const will = this.#will;
    this.#will = null;
    if (will && this.#session) this.#broker.publish(this.#session.clientId, will, this.#seconds);
    this.#end.close();
  }
}
