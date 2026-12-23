import type { BoardSpec } from '../boards.js';
import { I2cWave, exchangeSpi, spiWave, uartWave, type SpiMode } from '../bus-waves.js';
import type { Chip, ChipDebugger, ChipHost, DebugCommand, DebugPause, EdgeListener, PinMode } from '../chip.js';
import { FIRST_WIFI_OP, type WifiPort } from '../network/wifi-port.js';
import type { MicroPythonVm } from './vm.js';

/** Operaciones de lib/machine.py. */
const OP = {
  reset: 0,
  pinInit: 1,
  pinSet: 2,
  pinGet: 3,
  pinIrq: 4,
  adc: 5,
  pwm: 6,
  dac: 7,
  timer: 8,
  i2c: 9,
  spi: 10,
  uartInit: 11,
  uartWrite: 12,
  uartRead: 13,
  uartAny: 14,
  pulse: 15,
  pulseResult: 16,
  bitstream: 17,
  dhtStart: 18,
  dhtRead: 19,
  oneWireReset: 20,
  oneWireBits: 21,
  oneWireResult: 22,
} as const;

/** Evento que solo despierta al programa: ningún pin ni temporizador usa este número. */
const WAKE_EVENT = 99;
/** Por debajo de este periodo (µs), el circuito ve el valor medio de una salida PWM. */
const PWM_AVERAGE_US = 200;
/** Periodo mínimo (µs) de una PWM promediada que aún se dibuja en el analizador lógico. */
const PWM_TRACE_US = 20;
/** Un bit a 1 del DHT11 o del DHT22 dura 70 µs a nivel alto; uno a 0, 26 µs. */
const DHT_ONE_US = 48;
/** Fondo de escala del conversor del ESP32 según su atenuación, en voltios. */
const ESP32_RANGES = [1.1, 1.5, 2.2, 3.3];
const MIN_TIMER_US = 50;

interface Pwm {
  readonly periodUs: number;
  readonly highUs: number;
}

interface Pin {
  readonly name: string;
  mode: 'in' | 'out' | 'od';
  pull: number;
  /** Nivel que escribe el programa (o el PWM). */
  out: boolean;
  /** Nivel que ve la entrada. */
  level: boolean;
  irq: number;
  volts: number;
  pwm: Pwm | null;
  /** Fracción de la alimentación de una salida analógica o promediada. */
  analog: number | undefined;
  watchers: ((mode: PinMode, cycles: number) => void)[];
  pulse: { readonly level: boolean; start: number; width: number } | null;
  /** Anchos (µs) de los pulsos altos recibidos, mientras se lee un DHT11 o un DHT22. */
  highs: number[] | null;
  lastRise: number;
  /** Bits leídos en la última operación de 1-Wire (el primero, en el bit 0). */
  oneWire: number;
}

interface Uart {
  readonly tx: number;
  readonly rx: number;
  readonly baud: number;
  readonly received: number[];
  txFree: number;
}

interface Event {
  readonly at: number;
  readonly run: () => void;
}

/**
 * Raspberry Pi Pico o ESP32 con MicroPython: el intérprete ejecuta el programa y esta clase
 * hace de hardware (pines, conversor, PWM, temporizadores, I2C, SPI y puertos serie). No
 * emula el procesador: el tiempo que tarda cada instrucción de Python es aproximado, pero los
 * pulsos, los buses y las esperas llevan su duración exacta. Internamente cuenta en µs.
 */
export class MicroPythonChip implements Chip {
  readonly board: BoardSpec;
  readonly debug: ChipDebugger | null;
  readonly #vm: MicroPythonVm;
  readonly #host: ChipHost;
  readonly #cyclesPerUs: number;
  readonly #pins = new Map<number, Pin>();
  readonly #byName = new Map<string, Pin>();
  readonly #timers = new Map<number, { readonly token: symbol }>();
  readonly #uarts = new Map<number, Uart>();
  /** Pendientes, ordenados por hora. */
  readonly #events: Event[] = [];
  readonly #wifi: WifiPort | null;
  /** Niveles de SCK y MOSI durante un byte de SPI, que no pasan por los pines. */
  readonly #spiLevels = new Map<string, boolean>();
  #onEdge: EdgeListener | null = null;
  #now = 0;

  constructor(board: BoardSpec, source: Uint8Array, host: ChipHost, vm: MicroPythonVm, debug: boolean) {
    this.board = board;
    this.#vm = vm;
    this.#host = host;
    this.#cyclesPerUs = board.clockHz / 1e6;
    for (const [name, p] of Object.entries(board.pins)) {
      if (p.gpio === undefined) continue;
      const pin: Pin = { name, mode: 'in', pull: 0, out: false, level: false, irq: 0, volts: 0, pwm: null, analog: undefined, watchers: [], pulse: null, highs: null, lastRise: -1, oneWire: 0 };
      this.#pins.set(p.gpio, pin);
      this.#byName.set(name, pin);
    }
    this.#wifi = host.wifi?.({ now: () => this.#time, after: (us, run) => this.#at(this.#time + us, run), wake: () => vm.event(WAKE_EVENT) }) ?? null;
    vm.host = {
      call: (op, a, b, c, d, w, r) => this.#call(op, a, b, c, d, w, r),
      stdout: (bytes) => {
        for (const byte of bytes) host.serial(byte);
      },
    };
    vm.addProgram(new TextDecoder().decode(source));
    this.debug = debug ? new VmDebugger(vm) : null;
  }

  /** Hora actual en µs: la del programa mientras ejecuta, o la del suceso en curso. */
  get #time(): number {
    return this.#vm.running ? this.#vm.now : this.#now;
  }

  get cycles(): number {
    return this.#time * this.#cyclesPerUs;
  }

  get onEdge(): EdgeListener | null {
    return this.#onEdge;
  }

  set onEdge(listener: EdgeListener | null) {
    this.#onEdge = listener;
    if (listener) for (const pin of this.#pins.values()) if (pin.pwm && pin.analog !== undefined) this.#startPwm(pin, pin.pwm);
  }

  runUntil(target: number): void {
    const end = target / this.#cyclesPerUs;
    for (;;) {
      const next = this.#events[0];
      const stop = next && next.at < end ? next.at : end;
      this.#vm.run(stop);
      if (this.debug?.paused) return;
      // El programa pudo añadir un suceso anterior al previsto.
      const due = this.#events[0];
      if (due && due.at <= stop) {
        this.#events.shift();
        this.#now = Math.max(this.#now, due.at);
        due.run();
      } else {
        this.#now = Math.max(this.#now, stop);
        if (stop === end) return;
      }
    }
  }

  holdReset(target: number): void {
    // Estas placas se alimentan por USB: siempre tienen tensión.
    this.runUntil(target);
  }

  #at(at: number, run: () => void): void {
    let i = this.#events.length;
    while (i > 0 && (this.#events[i - 1]?.at ?? 0) > at) i--;
    this.#events.splice(i, 0, { at, run });
    if (i === 0 && this.#vm.running) this.#vm.limit(at);
  }

  after(cycles: number, action: () => void): void {
    this.#at(this.#time + cycles / this.#cyclesPerUs, action);
  }

  // ───────────────────────── Pines ─────────────────────────

  #mode(pin: Pin): PinMode {
    if (pin.mode === 'out') return pin.out ? 'high' : 'low';
    if (pin.mode === 'od' && !pin.out) return 'low';
    if (pin.pull === 0) return 'input';
    return pin.pull === 1 ? 'pullup' : 'pulldown';
  }

  pinMode(pin: string): PinMode | undefined {
    const p = this.#byName.get(pin);
    return p && this.#mode(p);
  }

  pinLevel(pin: string): number | undefined {
    return this.#byName.get(pin)?.analog;
  }

  get exchanging(): boolean {
    return this.#spiLevels.size > 0;
  }

  outputLevel(pin: string): boolean | undefined {
    const spi = this.#spiLevels.get(pin);
    if (spi !== undefined) return spi;
    const mode = this.pinMode(pin);
    return mode === 'high' || mode === 'low' ? mode === 'high' : undefined;
  }

  #changed(pin: Pin): void {
    const mode = this.#mode(pin);
    for (const w of pin.watchers) w(mode, this.cycles);
    this.#host.pinsChanged();
  }

  #write(pin: Pin, high: boolean): void {
    if (pin.out === high) return;
    pin.out = high;
    if (pin.mode !== 'in') this.#changed(pin);
  }

  watchPin(pin: string, listener: (mode: PinMode, cycles: number) => void): boolean {
    const p = this.#byName.get(pin);
    p?.watchers.push(listener);
    return p !== undefined;
  }

  setInput(pin: string, high: boolean): void {
    const p = this.#byName.get(pin);
    if (!p || p.level === high) return;
    p.level = high;
    const t = this.#time;
    this.#onEdge?.(pin, high, this.cycles);
    if (p.irq & (high ? 1 : 2)) this.#vm.event(this.board.pins[pin]?.gpio ?? WAKE_EVENT);
    if (high) p.lastRise = t;
    else if (p.highs && p.lastRise >= 0) p.highs.push(t - p.lastRise);
    const pulse = p.pulse;
    if (!pulse || pulse.width >= 0) return;
    if (high === pulse.level) pulse.start = t;
    else if (pulse.start >= 0) {
      pulse.width = t - pulse.start;
      this.#vm.event(WAKE_EVENT);
    }
  }

  setAnalog(pin: string, volts: number): void {
    const p = this.#byName.get(pin);
    if (p) p.volts = volts;
  }

  // ───────────────────────── Consola y puertos serie ─────────────────────────

  writeSerial(bytes: Iterable<number>): void {
    for (const b of bytes) this.#vm.stdin(b);
  }

  receiveUart(pin: string, byte: number): void {
    const gpio = this.board.pins[pin]?.gpio;
    for (const u of this.#uarts.values()) {
      if (u.rx !== gpio) continue;
      // El búfer de recepción guarda 256 bytes; lo que no cabe se pierde.
      if (u.received.length < 256) u.received.push(byte);
      // El byte acaba de terminar: su forma de onda empezó diez bits antes.
      const bit = this.board.clockHz / u.baud;
      if (this.#onEdge) uartWave(this.#edge, pin, byte, this.cycles - 10 * bit, bit);
      this.#vm.event(WAKE_EVENT);
    }
  }

  pump(): void {
    // Los bytes de la consola ya están en el búfer del intérprete.
  }

  // ───────────────────────── Operaciones de `machine` ─────────────────────────

  #call(op: number, a: number, b: number, c: number, d: number, w: Uint8Array, r: Uint8Array): number {
    if (op >= FIRST_WIFI_OP) return this.#wifi?.call(op, a, b, w, r) ?? -1;
    switch (op) {
      case OP.reset:
        return this.#reset();
      case OP.timer:
        return this.#timer(a, b, c === 1);
      case OP.i2c:
        return this.#i2c(a & 0xff, (a >> 8) & 0xff, b, c, d !== 0, w, r);
      case OP.spi:
        return this.#spi(a, b, c, w, r);
      case OP.uartInit:
        return this.#uartInit(a, b, c, d);
      case OP.uartWrite:
      case OP.uartRead:
      case OP.uartAny:
        return this.#uart(op, a, b, w, r);
      case OP.adc:
        return this.#adc(a, b);
      default: {
        const pin = this.#pins.get(a);
        return pin ? this.#pinCall(op, pin, b, c, d, w, r) : 0;
      }
    }
  }

  #pinCall(op: number, pin: Pin, b: number, c: number, d: number, w: Uint8Array, r: Uint8Array): number {
    switch (op) {
      case OP.pinInit:
        this.#pinInit(pin, b, c, d);
        return 0;
      case OP.pinSet:
        this.#release(pin);
        this.#write(pin, b === 2 ? !pin.out : b === 1);
        return 0;
      case OP.pinGet:
        return Number(pin.mode === 'out' ? pin.out : pin.level);
      case OP.pinIrq:
        pin.irq = b;
        return 0;
      case OP.pwm:
        this.#pwm(pin, b, c);
        return 0;
      case OP.dac:
        pin.pwm = null;
        pin.mode = 'out';
        pin.analog = b / 255;
        this.#changed(pin);
        return 0;
      case OP.pulse:
        pin.pulse = { level: b === 1, start: pin.level === (b === 1) ? this.#time : -1, width: -1 };
        return 0;
      case OP.pulseResult: {
        const p = pin.pulse;
        if (!p) return -2;
        return p.width >= 0 ? Math.round(p.width) : p.start >= 0 ? -1 : -2;
      }
      case OP.bitstream:
        this.#bitstream(pin, b, c, w);
        return 0;
      case OP.dhtStart:
        pin.highs = [];
        pin.lastRise = -1;
        return 0;
      case OP.dhtRead:
        return this.#dhtRead(pin, r);
      case OP.oneWireReset:
        this.#oneWireReset(pin);
        return 0;
      case OP.oneWireBits:
        this.#oneWireBits(pin, b, c);
        return 0;
      case OP.oneWireResult:
        return pin.oneWire;
      default:
        return 0;
    }
  }

  #reset(): number {
    this.#wifi?.reset();
    this.#timers.clear();
    this.#uarts.clear();
    for (const pin of this.#pins.values()) {
      Object.assign(pin, { mode: 'in', pull: 0, out: false, irq: 0, pwm: null, analog: undefined, pulse: null, highs: null });
      this.#changed(pin);
    }
    return 0;
  }

  #release(pin: Pin): void {
    if (!pin.pwm && pin.analog === undefined) return;
    pin.pwm = null;
    pin.analog = undefined;
    this.#changed(pin);
  }

  #pinInit(pin: Pin, mode: number, pull: number, value: number): void {
    if (mode >= 0) {
      pin.pwm = null;
      pin.analog = undefined;
      pin.mode = mode === 0 ? 'in' : mode === 1 ? 'out' : 'od';
    }
    if (pull >= 0) pin.pull = pull;
    if (value >= 0) pin.out = value === 1;
    this.#changed(pin);
  }

  #pwm(pin: Pin, freq: number, duty: number): void {
    if (freq <= 0) {
      this.#release(pin);
      this.#write(pin, false);
      return;
    }
    const periodUs = 1e6 / freq;
    const next: Pwm = { periodUs, highUs: (periodUs * duty) / 65535 };
    const constant = duty === 0 || duty >= 65535;
    pin.mode = 'out';
    pin.analog = periodUs <= PWM_AVERAGE_US || constant ? duty / 65535 : undefined;
    // Un cambio de ciclo de trabajo vale para el periodo siguiente, sin reiniciar el contador.
    const running = pin.pwm !== null && pin.pwm.periodUs === periodUs && pin.pwm.highUs > 0 && pin.pwm.highUs < periodUs;
    pin.pwm = next;
    if (constant) {
      pin.out = duty > 0;
      this.#onEdge?.(pin.name, pin.out, this.cycles);
      this.#changed(pin);
    } else if (running) this.#host.pinsChanged();
    else this.#startPwm(pin, next);
  }

  #startPwm(pin: Pin, first: Pwm): void {
    const token = {};
    pwmTokens.set(pin, token);
    const cycle = (at: number): void => {
      const pwm = pin.pwm;
      if (pwmTokens.get(pin) !== token || !pwm || pwm.periodUs !== first.periodUs || pwm.highUs <= 0 || pwm.highUs >= pwm.periodUs) return;
      const real = pin.analog === undefined;
      if (!real && (pwm.periodUs < PWM_TRACE_US || !this.#onEdge)) return;
      this.#pwmEdge(pin, true, real);
      this.#at(at + pwm.highUs, () => {
        if (pwmTokens.get(pin) === token && pin.pwm) this.#pwmEdge(pin, false, real);
      });
      this.#at(at + pwm.periodUs, () => cycle(at + pwm.periodUs));
    };
    this.#changed(pin);
    cycle(this.#time);
  }

  #pwmEdge(pin: Pin, high: boolean, real: boolean): void {
    if (real) this.#write(pin, high);
    else this.#onEdge?.(pin.name, high, this.cycles);
  }

  #adc(gpio: number, atten: number): number {
    const pico = this.board.mcu === 'rp2040';
    let volts = this.#pins.get(gpio)?.volts ?? 0;
    // Canales internos de la Pico: temperatura del chip (27 °C) y VSYS dividida entre 3.
    if (pico && gpio === 4) volts = 0.706;
    if (pico && gpio === 29) volts = 5 / 3;
    const range = pico ? 3.3 : (ESP32_RANGES[atten] ?? 3.3);
    const raw = Math.min(4095, Math.max(0, Math.round((volts / range) * 4095)));
    return (raw << 4) | (raw >> 8);
  }

  #timer(id: number, us: number, periodic: boolean): number {
    if (us <= 0) {
      this.#timers.delete(id);
      return 0;
    }
    const timer = { token: Symbol('timer') };
    const period = Math.max(MIN_TIMER_US, us);
    this.#timers.set(id, timer);
    const fire = (at: number): void => {
      if (this.#timers.get(id) !== timer) return;
      this.#vm.event(id);
      if (periodic) this.#at(at + period, () => fire(at + period));
      else this.#timers.delete(id);
    };
    const first = this.#time + period;
    this.#at(first, () => fire(first));
    return 0;
  }

  #name(gpio: number): string {
    return this.#pins.get(gpio)?.name ?? '';
  }

  readonly #edge: EdgeListener = (pin, high, cycles) => this.#onEdge?.(pin, high, cycles);

  #i2c(sdaGpio: number, sclGpio: number, address: number, freq: number, stop: boolean, w: Uint8Array, r: Uint8Array): number {
    const sda = this.#name(sdaGpio);
    const scl = this.#name(sclGpio);
    const read = r.length > 0;
    const device = this.#host.i2c(sda, scl).find((x) => x.address === address && x.powered());
    const bit = this.board.clockHz / freq;
    const wave = new I2cWave(this.#edge, sda, scl);
    let t = wave.start(this.cycles, bit);
    t = wave.byte((address << 1) | Number(read), device !== undefined, t, bit);
    let acked = 0;
    if (device) {
      device.begin(!read);
      for (let i = 0; i < (read ? r.length : w.length); i++) {
        const value = read ? device.read() : (w[i] ?? 0);
        if (read) r[i] = value;
        // Al leer, el maestro reconoce todos los bytes menos el último.
        const ack = read ? i < r.length - 1 : device.write(value);
        t = wave.byte(value, ack, t, bit);
        if (!read && !ack) break;
        acked++;
      }
      device.end();
    }
    if (stop || !device) wave.stop(t, bit);
    return device ? acked : -1;
  }

  #spi(pins: number, baud: number, config: number, w: Uint8Array, r: Uint8Array): number {
    const [sck = '', mosi = '', miso = ''] = [pins & 0xff, (pins >> 8) & 0xff, (pins >> 16) & 0xff].map((g) => this.#name(g));
    const mode = { cpol: (config & 1) !== 0, cpha: (config & 2) !== 0, lsbFirst: (config & 4) !== 0 };
    const looped = this.#host.connected(mosi, miso);
    const idle = this.#byName.get(miso)?.level ? 0xff : 0;
    const bit = this.board.clockHz / baud;
    const start = this.cycles;
    const listened = (this.#byName.get(sck)?.watchers.length ?? 0) > 0;
    for (let i = 0; i < w.length; i++) {
      const out = w[i] ?? 0;
      const input = listened ? this.#spiExchange({ sck, mosi, miso }, out, mode, looped) : looped ? out : idle;
      if (i < r.length) r[i] = input;
      if (this.#onEdge) spiWave(this.#edge, { sck, mosi, miso }, out, input, start + i * 8 * bit, bit, mode);
    }
    return w.length;
  }

  /** El byte recorre los pines: cada flanco llega a los periféricos que escuchan el reloj. */
  #spiExchange(pins: { readonly sck: string; readonly mosi: string; readonly miso: string }, byte: number, mode: SpiMode, looped: boolean): number {
    const set = (pin: string, high: boolean): void => {
      if (this.#spiLevels.get(pin) === high) return;
      this.#spiLevels.set(pin, high);
      for (const w of this.#byName.get(pin)?.watchers ?? []) w(high ? 'high' : 'low', this.cycles);
    };
    const input = exchangeSpi(
      {
        sck: (high) => set(pins.sck, high),
        mosi: (high) => set(pins.mosi, high),
        miso: () => (looped ? this.#spiLevels.get(pins.mosi) : this.#byName.get(pins.miso)?.level) === true,
      },
      byte,
      mode,
    );
    this.#spiLevels.clear();
    return input;
  }

  #uartInit(id: number, tx: number, rx: number, baud: number): number {
    if (baud <= 0) {
      this.#uarts.delete(id);
      return 0;
    }
    this.#uarts.set(id, { tx, rx, baud, received: [], txFree: 0 });
    const out = this.#pins.get(tx);
    const input = this.#pins.get(rx);
    // En reposo, TX está a 1; RX se mantiene a 1 con su resistencia si no hay nada conectado.
    if (out) this.#pinInit(out, 1, 0, 1);
    if (input) this.#pinInit(input, 0, 1, -1);
    return 0;
  }

  #uart(op: number, id: number, b: number, w: Uint8Array, r: Uint8Array): number {
    const u = this.#uarts.get(id);
    if (!u) return 0;
    if (op === OP.uartAny) return b === 1 ? Number(u.txFree > this.#time) : u.received.length;
    if (op === OP.uartRead) {
      const bytes = u.received.splice(0, r.length);
      r.set(bytes);
      return bytes.length;
    }
    const tx = this.#name(u.tx);
    const bit = 1e6 / u.baud;
    for (const byte of w) {
      const start = Math.max(this.#time, u.txFree);
      u.txFree = start + 10 * bit;
      if (this.#onEdge) uartWave(this.#edge, tx, byte, start * this.#cyclesPerUs, bit * this.#cyclesPerUs);
      this.#at(u.txFree, () => this.#host.uart(tx, byte));
    }
    return w.length;
  }

  /** Tren de bits de anchura modulada (tiras WS2812), con cada flanco en su instante exacto. */
  #bitstream(pin: Pin, zero: number, one: number, data: Uint8Array): void {
    let at = this.#time;
    const pulse = (packed: number): void => {
      for (const w of pin.watchers) w('high', at * this.#cyclesPerUs);
      at += (packed & 0xffff) / 1000;
      for (const w of pin.watchers) w('low', at * this.#cyclesPerUs);
      at += ((packed >> 16) & 0xffff) / 1000;
    };
    for (const byte of data) for (let i = 7; i >= 0; i--) pulse((byte >> i) & 1 ? one : zero);
  }

  /** Pulso de reinicio de 1-Wire y, 70 µs después, la respuesta: 1 si algún dispositivo tira de la línea. */
  #oneWireReset(pin: Pin): void {
    const t = this.#time;
    this.#write(pin, false);
    this.#at(t + 480, () => this.#write(pin, true));
    this.#at(t + 550, () => (pin.oneWire = Number(!pin.level)));
  }

  /** Ranuras de 1-Wire de 70 µs. Leer es escribir un 1 y mirar la línea a los 13 µs. */
  #oneWireBits(pin: Pin, bits: number, count: number): void {
    const t = this.#time;
    pin.oneWire = 0;
    for (let i = 0; i < count; i++) {
      const at = t + 70 * i + 1;
      const one = ((bits >> i) & 1) === 1;
      this.#at(at, () => this.#write(pin, false));
      this.#at(at + (one ? 6 : 60), () => this.#write(pin, true));
      this.#at(at + 13, () => {
        if (pin.level && one) pin.oneWire |= 1 << i;
      });
    }
  }

  /** Los 40 últimos pulsos son los datos; antes van la subida del pin y la respuesta del sensor. */
  #dhtRead(pin: Pin, r: Uint8Array): number {
    const highs = pin.highs ?? [];
    pin.highs = null;
    if (highs.length < 41) return 0;
    const bits = highs.slice(-40).map((us) => Number(us > DHT_ONE_US));
    for (let i = 0; i < Math.min(5, r.length); i++) r[i] = bits.slice(i * 8, i * 8 + 8).reduce((acc, b) => (acc << 1) | b, 0);
    return 40;
  }
}

/** Cada arranque de PWM de un pin invalida los flancos pendientes del anterior. */
const pwmTokens = new WeakMap<Pin, object>();

class VmDebugger implements ChipDebugger {
  readonly #vm: MicroPythonVm;

  constructor(vm: MicroPythonVm) {
    this.#vm = vm;
    vm.enableDebugger();
  }

  setBreakpoints(lines: readonly number[]): void {
    this.#vm.setBreakpoints(lines);
  }

  command(command: DebugCommand): void {
    this.#vm.command(command);
  }

  get paused(): DebugPause | null {
    return this.#vm.paused;
  }
}
