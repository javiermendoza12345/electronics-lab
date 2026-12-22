import { decodeText, encodeText } from './bytes.js';
import { HttpReader, serveHttp } from './http.js';
import { labApi } from './lab-api.js';
import { MqttBroker, type MqttMessage } from './mqtt-broker.js';
import { LATENCY_US, TcpEnd, type Timeline } from './tcp.js';

export interface WifiSettings {
  readonly ssid: string;
  readonly password: string;
}

/** Red del laboratorio: la que ven las placas al buscar redes. */
export const DEFAULT_WIFI: WifiSettings = { ssid: 'Laboratorio', password: 'electronica' };

export type StationState = 'idle' | 'connecting' | 'connected' | 'wrong-key' | 'no-network';

/** Suceso de la red, para que la interfaz lo cuente: `args` depende de `kind`. */
export interface NetworkEvent {
  readonly time: number;
  /** Placa a la que le ocurre. */
  readonly componentId: string;
  readonly kind: 'connected' | 'lost' | 'wrong-key' | 'no-network' | 'ap' | 'listening' | 'unknown-host' | 'refused' | 'unreachable';
  readonly args: readonly string[];
}

/** Petición del navegador de la interfaz a una página de la red simulada. */
export interface WebRequest {
  readonly id: number;
  readonly method: 'GET' | 'POST';
  readonly url: string;
  /** Cuerpo de un formulario enviado por POST. */
  readonly body?: string;
}

export interface WebResponse {
  readonly id: number;
  readonly status: number;
  readonly type: string;
  /** Destino de una redirección. */
  readonly location: string | null;
  readonly body: string;
  /** Milisegundos simulados que tardó. */
  readonly ms: number;
  readonly error: 'bad-url' | 'unknown-host' | 'refused' | 'timeout' | 'reset' | 'empty' | null;
}

export interface NetworkBoard {
  readonly componentId: string;
  /** null con la interfaz apagada. */
  readonly station: { readonly state: StationState; readonly ssid: string; readonly ip: string | null } | null;
  readonly accessPoint: { readonly ssid: string; readonly ip: string; readonly stations: number } | null;
  readonly ports: readonly number[];
}

/** Estado de la red y lo ocurrido desde el informe anterior. */
export interface NetworkReport {
  readonly router: boolean;
  readonly boards: readonly NetworkBoard[];
  readonly mqttClients: readonly string[];
  readonly events: readonly NetworkEvent[];
  readonly messages: readonly MqttMessage[];
  readonly responses: readonly WebResponse[];
}

export interface AccessPoint {
  readonly ssid: string;
  readonly bssid: string;
  readonly channel: number;
  readonly rssi: number;
  readonly secure: boolean;
}

export const ROUTER_IP = '192.168.1.1';
const PC_IP = '192.168.1.2';
const API_IP = '192.168.1.20';
const BROKER_IP = '192.168.1.30';
const FIRST_BOARD_IP = 50;
export const AP_IP = '192.168.4.1';
const HTTP_PORT = 80;
const MQTT_PORT = 1883;

/** Nombres que resuelve el DNS de la red. Los brokers públicos de los tutoriales llevan al de prácticas. */
const HOSTS: Readonly<Record<string, string>> = {
  'api.lab': API_IP,
  'broker.lab': BROKER_IP,
  'test.mosquitto.org': BROKER_IP,
  'broker.hivemq.com': BROKER_IP,
  'broker.emqx.io': BROKER_IP,
};

/** Otra red al alcance, de la que no se sabe la clave. */
const NEIGHBOUR: AccessPoint = { ssid: 'Vecino', bssid: '0a1b2c3d4e5f', channel: 11, rssi: -84, secure: true };
const LAB_BSSID = '020000000001';
const LAB_RSSI = -52;
const BOARD_RSSI = -40;

/** Asociarse al punto de acceso y recibir una dirección. */
const JOIN_US = 1_200_000;
/** Un ESP32 que pierde la red (o no la encuentra) lo sigue intentando. */
const RETRY_US = 2_000_000;
/** Nadie responde en esa dirección. */
const UNREACHABLE_US = 3_000_000;
const WEB_TIMEOUT_US = 10_000_000;
const MAX_REPORTED = 200;

export type ConnectResult = 'open' | 'refused' | 'unreachable';

export interface Listener {
  readonly port: number;
  readonly backlog: number;
  readonly queue: TcpEnd[];
}

/** Red en la que está una dirección: la del laboratorio o el punto de acceso de una placa. */
type Segment = 'lab' | Radio;

interface Target {
  readonly segment: Segment;
  readonly radio: Radio | null;
}

/** La radio de una placa: su interfaz de estación, su punto de acceso y sus puertos abiertos. */
export class Radio {
  readonly componentId: string;
  readonly timeline: Timeline;
  readonly #net: WifiNetwork;
  readonly #index: number;
  hostname = 'mpy-esp32';
  state: StationState = 'idle';
  ssid = '';
  /** Red a la que está unida la estación. */
  joined: Segment | null = null;
  ip: string | null = null;
  /** Dirección fija puesta por el programa, en vez de la que da el router. */
  fixedIp: string | null = null;
  ap: { ssid: string; password: string; channel: number } | null = null;
  readonly listeners = new Map<number, Listener>();
  /** Conexiones abiertas, con la red por la que van. */
  readonly #connections = new Map<TcpEnd, Segment>();
  #active = false;
  #key = '';
  /** Invalida los intentos de conexión anteriores. */
  #attempt = {};
  #nextPort = 49152;

  constructor(net: WifiNetwork, componentId: string, timeline: Timeline, index: number) {
    this.#net = net;
    this.componentId = componentId;
    this.timeline = timeline;
    this.#index = index;
  }

  get active(): boolean {
    return this.#active;
  }

  mac(accessPoint: boolean): string {
    return `240ac4${(0x100000 + this.#index * 16 + Number(accessPoint)).toString(16)}`;
  }

  get defaultApName(): string {
    return `ESP_${this.mac(true).slice(6).toUpperCase()}`;
  }

  get localIp(): string {
    return this.ip ?? (this.ap ? AP_IP : '0.0.0.0');
  }

  setActive(on: boolean): void {
    if (this.#active === on) return;
    this.#active = on;
    if (!on) this.disconnect();
  }

  connect(ssid: string, key: string): void {
    this.disconnect();
    this.ssid = ssid;
    this.#key = key;
    this.state = 'connecting';
    this.#join();
  }

  #join(): void {
    const attempt = {};
    this.#attempt = attempt;
    this.timeline.after(JOIN_US, () => {
      if (this.#attempt !== attempt) return;
      const found = this.#net.accessPoint(this.ssid, this);
      const state = !found ? 'no-network' : found.password !== null && found.password !== this.#key ? 'wrong-key' : 'connected';
      // Mientras reintenta, el mismo fallo no se vuelve a contar.
      if (state !== this.state) this.#net.event(this, state, this.ssid);
      this.state = state;
      if (state === 'connected' && found) {
        this.joined = found.segment;
        this.ip = this.fixedIp ?? this.#net.lease(this, found.segment);
        this.timeline.wake();
      } else this.#retry(attempt);
    });
  }

  #retry(attempt: object): void {
    this.timeline.after(RETRY_US, () => {
      if (this.#attempt === attempt) this.#join();
    });
  }

  disconnect(): void {
    this.#attempt = {};
    this.#leave();
    this.state = 'idle';
  }

  #leave(): void {
    const segment = this.joined;
    this.joined = null;
    this.ip = null;
    if (segment) this.#drop(segment);
  }

  /** El punto de acceso desapareció: se cortan las conexiones y se vuelve a buscar. */
  lose(): void {
    this.#leave();
    this.#net.event(this, 'lost', this.ssid);
    this.state = 'connecting';
    this.#join();
  }

  #drop(segment: Segment): void {
    for (const [end, s] of [...this.#connections]) {
      if (s !== segment) continue;
      end.reset();
      this.#connections.delete(end);
    }
  }

  setAccessPoint(ap: { ssid: string; password: string; channel: number } | null): void {
    const old = this.ap;
    this.ap = ap;
    if (old && (!ap || ap.ssid !== old.ssid || ap.password !== old.password)) {
      this.#net.closeSegment(this);
      this.#drop(this);
    }
    if (ap && ap.ssid !== old?.ssid) this.#net.event(this, 'ap', ap.ssid, AP_IP);
  }

  listen(port: number, backlog: number): Listener | null {
    if (this.listeners.has(port)) return null;
    const listener: Listener = { port, backlog: Math.max(1, backlog), queue: [] };
    this.listeners.set(port, listener);
    this.#net.event(this, 'listening', String(port), this.localIp);
    return listener;
  }

  closeListener(listener: Listener): void {
    if (this.listeners.get(listener.port) !== listener) return;
    this.listeners.delete(listener.port);
    for (const end of listener.queue.splice(0)) end.reset();
  }

  freePort(): number {
    this.#nextPort = this.#nextPort >= 65535 ? 49152 : this.#nextPort + 1;
    return this.#nextPort;
  }

  track(end: TcpEnd, segment: Segment): void {
    for (const old of this.#connections.keys()) if (old.state === 'closed' || old.state === 'reset') this.#connections.delete(old);
    this.#connections.set(end, segment);
  }

  /** Apagón o reinicio de la placa. */
  reset(): void {
    this.disconnect();
    this.setAccessPoint(null);
    this.#active = false;
    this.ssid = '';
    this.fixedIp = null;
    this.hostname = 'mpy-esp32';
    for (const l of [...this.listeners.values()]) this.closeListener(l);
    for (const end of this.#connections.keys()) end.reset();
    this.#connections.clear();
  }
}

/**
 * Red WiFi simulada, sin salida a Internet: un router con DNS, un servidor web de pruebas
 * (`api.lab`), un broker MQTT (`broker.lab`), las placas del circuito y el ordenador del
 * usuario, que las visita desde la interfaz. Los paquetes tardan un tiempo simulado, que se
 * cuenta en el reloj de la placa que los recibe.
 */
export class WifiNetwork {
  readonly #settings: WifiSettings;
  readonly #date: () => Date;
  readonly #radios: Radio[] = [];
  readonly #broker: MqttBroker;
  #router = true;
  #events: NetworkEvent[] = [];
  #messages: MqttMessage[] = [];
  #responses: WebResponse[] = [];

  constructor(settings: WifiSettings = DEFAULT_WIFI, date: () => Date = () => new Date()) {
    this.#settings = settings;
    this.#date = date;
    this.#broker = new MqttBroker((m) => {
      this.#messages.push(m);
      if (this.#messages.length > MAX_REPORTED) this.#messages.shift();
    });
  }

  addRadio(componentId: string, timeline: Timeline): Radio {
    const radio = new Radio(this, componentId, timeline, this.#radios.length);
    this.#radios.push(radio);
    return radio;
  }

  event(radio: Radio, kind: NetworkEvent['kind'], ...args: readonly string[]): void {
    this.#events.push({ time: radio.timeline.now() / 1e6, componentId: radio.componentId, kind, args });
    if (this.#events.length > MAX_REPORTED) this.#events.shift();
  }

  // ───────────────────────── Puntos de acceso y direcciones ─────────────────────────

  accessPoint(ssid: string, from: Radio): { readonly segment: Segment; readonly password: string | null } | null {
    if (this.#router && ssid === this.#settings.ssid) return { segment: 'lab', password: this.#settings.password || null };
    const owner = this.#radios.find((r) => r !== from && r.ap?.ssid === ssid);
    if (owner?.ap) return { segment: owner, password: owner.ap.password || null };
    // La red del vecino existe, pero ninguna clave vale.
    return ssid === NEIGHBOUR.ssid ? { segment: 'lab', password: '\u0000' } : null;
  }

  scan(from: Radio): readonly AccessPoint[] {
    const lab: AccessPoint[] = this.#router ? [{ ssid: this.#settings.ssid, bssid: LAB_BSSID, channel: 6, rssi: LAB_RSSI, secure: this.#settings.password !== '' }] : [];
    const boards = this.#radios.flatMap((r): AccessPoint[] => (r !== from && r.ap ? [{ ssid: r.ap.ssid, bssid: r.mac(true), channel: r.ap.channel, rssi: BOARD_RSSI, secure: r.ap.password !== '' }] : []));
    return [...boards, ...lab, NEIGHBOUR];
  }

  rssi(radio: Radio): number {
    if (radio.joined === null) return 0;
    return radio.joined === 'lab' ? LAB_RSSI : BOARD_RSSI;
  }

  /** Primera dirección libre de una red. */
  lease(radio: Radio, segment: Segment): string {
    const taken = new Set(this.#radios.filter((r) => r !== radio && r.joined === segment).map((r) => r.ip));
    const prefix = segment === 'lab' ? '192.168.1.' : '192.168.4.';
    let host = segment === 'lab' ? FIRST_BOARD_IP : 2;
    while (taken.has(prefix + String(host))) host++;
    return prefix + String(host);
  }

  stations(owner: Radio): number {
    return this.#radios.filter((r) => r.joined === owner).length;
  }

  closeSegment(segment: Segment): void {
    for (const r of this.#radios) if (r.joined === segment) r.lose();
  }

  /** Enciende o apaga el router del laboratorio, para probar la reconexión. */
  setRouter(on: boolean): void {
    if (this.#router === on) return;
    this.#router = on;
    if (!on) this.closeSegment('lab');
  }

  /** Redes en las que está una placa; el ordenador del usuario está en todas. */
  #segments(from: Radio | null): readonly Segment[] {
    if (!from) return [...(this.#router ? (['lab'] as const) : []), ...this.#radios.filter((r) => r.ap)];
    return [...(from.joined ? [from.joined] : []), ...(from.ap ? [from] : [])];
  }

  resolve(name: string, from: Radio | null): string | null {
    const host = name.toLowerCase();
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host;
    const segments = this.#segments(from);
    if (host.endsWith('.local')) {
      const radio = this.#radios.find((r) => `${r.hostname.toLowerCase()}.local` === host && this.#addressIn(r, segments) !== null);
      return radio ? this.#addressIn(radio, segments) : null;
    }
    const known = segments.includes('lab') && Object.hasOwn(HOSTS, host) ? HOSTS[host] : undefined;
    if (known === undefined && from) this.event(from, 'unknown-host', name);
    return known ?? null;
  }

  #addressIn(radio: Radio, segments: readonly Segment[]): string | null {
    if (radio.joined && segments.includes(radio.joined)) return radio.ip;
    return radio.ap && segments.includes(radio) ? AP_IP : null;
  }

  #find(ip: string, from: Radio | null): Target | null {
    for (const segment of this.#segments(from)) {
      const radio = this.#radios.find((r) => r.joined === segment && r.ip === ip) ?? (segment !== 'lab' && ip === AP_IP ? segment : null);
      if (radio) return { segment, radio };
      if (segment === 'lab' && [ROUTER_IP, PC_IP, API_IP, BROKER_IP].includes(ip)) return { segment, radio: null };
    }
    return null;
  }

  // ───────────────────────── Conexiones ─────────────────────────

  /** Reloj de lo que no es una placa: el de la primera, porque siempre hay alguna. */
  #external(): Timeline {
    const base = this.#radios[0]?.timeline;
    if (!base) throw new Error('La red no tiene placas.');
    return { now: () => base.now(), after: (us, run) => base.after(us, run), wake: () => undefined };
  }

  /** Abre una conexión desde una placa. */
  connect(from: Radio, ip: string, port: number, done: (result: ConnectResult) => void): TcpEnd {
    const target = this.#find(ip, from);
    const local = target?.segment === from ? AP_IP : from.localIp;
    const end = new TcpEnd(from.timeline, { ip: local, port: from.freePort() });
    if (target) from.track(end, target.segment);
    this.#dial(end, ip, port, target, done);
    return end;
  }

  #dial(end: TcpEnd, ip: string, port: number, target: Target | null, done: (result: ConnectResult) => void): void {
    const { timeline } = end;
    if (!target) {
      timeline.after(UNREACHABLE_US, () => end.state === 'connecting' && done('unreachable'));
      return;
    }
    const remote = new TcpEnd(target.radio?.timeline ?? this.#external(), { ip, port });
    // La petición de conexión llega al otro extremo, y su respuesta vuelve.
    remote.timeline.after(LATENCY_US, () => {
      const accepted = end.state === 'connecting' && this.#accept(target, remote);
      if (accepted) {
        TcpEnd.pair(end, remote);
        remote.state = 'open';
      }
      timeline.after(LATENCY_US, () => {
        if (end.state !== 'connecting') {
          if (accepted) remote.reset();
          return;
        }
        if (accepted) end.state = 'open';
        done(accepted ? 'open' : 'refused');
      });
    });
  }

  #accept(target: Target, remote: TcpEnd): boolean {
    const { ip, port } = remote.address;
    if (target.radio) {
      const listener = target.radio.listeners.get(port);
      if (!listener || listener.queue.length >= listener.backlog) return false;
      listener.queue.push(remote);
      target.radio.track(remote, target.segment);
      target.radio.timeline.wake();
      return true;
    }
    if (ip === API_IP && port === HTTP_PORT) serveHttp(remote, (request) => labApi(request, this.#date()));
    else if (ip === BROKER_IP && port === MQTT_PORT) this.#broker.serve(remote);
    else return false;
    return true;
  }

  // ───────────────────────── Ordenador del usuario ─────────────────────────

  /** Pide una página como lo haría un navegador; la respuesta llega en un informe posterior. */
  browse(request: WebRequest): void {
    const timeline = this.#external();
    const start = timeline.now();
    let finished = false;
    const finish = (result: Partial<WebResponse>): void => {
      if (finished) return;
      finished = true;
      const ms = (timeline.now() - start) / 1000;
      this.#responses.push({ id: request.id, status: 0, type: '', location: null, body: '', error: null, ...result, ms });
    };
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return finish({ error: 'bad-url' });
    }
    if (url.protocol !== 'http:') return finish({ error: 'bad-url' });
    const ip = this.resolve(url.hostname, null);
    const target = ip === null ? null : this.#find(ip, null);
    if (ip === null || !target) return finish({ error: 'unknown-host' });
    const end = new TcpEnd(timeline, { ip: target.segment === 'lab' ? PC_IP : '192.168.4.100', port: 50_000 + (request.id % 10_000) });
    const reader = new HttpReader('response');
    const complete = (message: ReturnType<HttpReader['end']>): void => {
      if (!message) return finish({ error: 'empty' });
      finish({
        status: Number(message.head.start.split(' ')[1]) || 200,
        type: message.head.headers['content-type'] ?? 'text/html',
        location: message.head.headers['location'] ?? null,
        body: decodeText(message.body),
      });
      end.close();
    };
    end.onData = (bytes) => {
      const message = reader.push(bytes);
      if (message) complete(message);
    };
    end.onClose = (reset) => (reset ? finish({ error: 'reset' }) : complete(reader.end()));
    timeline.after(WEB_TIMEOUT_US, () => {
      finish({ error: 'timeout' });
      end.close();
    });
    this.#dial(end, ip, url.port === '' ? HTTP_PORT : Number(url.port), target, (result) => {
      if (result !== 'open') return finish({ error: 'refused' });
      const body = encodeText(request.body ?? '');
      const form = request.method === 'POST' ? `Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ${body.length}\r\n` : '';
      end.send(encodeText(`${request.method} ${url.pathname}${url.search} HTTP/1.1\r\nHost: ${url.host}\r\nUser-Agent: ElectronicsLab\r\nAccept: text/html,*/*\r\n${form}Connection: close\r\n\r\n`));
      end.send(body);
    });
  }

  /** Publica un mensaje desde el panel MQTT de la interfaz. */
  publish(topic: string, payload: string, retain: boolean): void {
    this.#broker.publish('panel', { topic, payload: encodeText(payload), qos: 0, retain }, this.#external().now() / 1e6);
  }

  report(): NetworkReport {
    const report: NetworkReport = {
      router: this.#router,
      boards: this.#radios.map((r) => ({
        componentId: r.componentId,
        station: r.active ? { state: r.state, ssid: r.ssid, ip: r.ip } : null,
        accessPoint: r.ap && { ssid: r.ap.ssid, ip: AP_IP, stations: this.stations(r) },
        ports: [...r.listeners.keys()],
      })),
      mqttClients: this.#broker.clients,
      events: this.#events,
      messages: this.#messages,
      responses: this.#responses,
    };
    this.#events = [];
    this.#messages = [];
    this.#responses = [];
    return report;
  }
}
