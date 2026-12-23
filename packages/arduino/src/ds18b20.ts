import type { PeripheralBinding, PinDrive } from '@elab/analog';
import type { Chip } from './chip.js';
import type { DeviceState, Peripheral, PeripheralHost } from './peripherals.js';
import type { PinLink } from './signals.js';

/**
 * Termómetro DS18B20 y su bus 1-Wire. El maestro abre cada ranura bajando la línea; el sensor
 * mide cuánto tarda en soltarla y, si le toca enviar un 0, la mantiene baja. Varios sensores
 * comparten la línea, que solo sube si nadie tira de ella y hay una resistencia de pull-up.
 */

const LOW: PinDrive = { g: 1 / 25, v: 0 };
const RELEASED: PinDrive = { g: 0, v: 0 };

/** Pulso mínimo de reinicio (hoja de datos: 480 µs), con margen para el redondeo de los relojes. */
const RESET_US = 470;
const PRESENCE_DELAY_US = 30;
const PRESENCE_US = 120;
/** Una ranura más corta es un 1; más larga, un 0. */
const BIT_THRESHOLD_US = 30;
/** Lo que el sensor mantiene baja la línea al enviar un 0. */
const HOLD_US = 30;

interface Slave {
  reset(): void;
  /** ¿Toca enviar un 0 en la ranura que empieza? */
  sendsZero(): boolean;
  /** Fin de la ranura, con el bit que escribió el maestro. */
  slot(bit: boolean): void;
  hold(low: boolean): void;
}

/** Línea 1-Wire en un pin de una placa, compartida por todos los sensores conectados a él. */
class OneWireLine {
  static readonly #lines = new WeakMap<Chip, Map<string, OneWireLine>>();

  static of(link: PinLink, host: PeripheralHost): OneWireLine {
    let lines = this.#lines.get(link.chip);
    if (!lines) this.#lines.set(link.chip, (lines = new Map()));
    let line = lines.get(link.pin);
    if (!line) lines.set(link.pin, (line = new OneWireLine(link, host)));
    return line;
  }

  readonly #link: PinLink;
  readonly #host: PeripheralHost;
  /** Ciclo hasta el que cada sensor mantiene baja la línea. */
  readonly #slaves = new Map<Slave, number>();
  #pulledUp = false;
  #fall = -1;
  /** Invalida la respuesta de presencia pendiente si llega otro reinicio. */
  #resets = 0;

  constructor(link: PinLink, host: PeripheralHost) {
    this.#link = link;
    this.#host = host;
    link.chip.watchPin(link.pin, (mode, cycles) => {
      if (mode === 'low') {
        if (this.#fall < 0) this.#start(cycles);
      } else if (this.#fall >= 0) this.#finish(cycles);
    });
  }

  get pulledUp(): boolean {
    return this.#pulledUp;
  }

  add(slave: Slave): void {
    this.#slaves.set(slave, 0);
  }

  remove(slave: Slave): void {
    this.#slaves.delete(slave);
    slave.hold(false);
  }

  #us(micros: number): number {
    return (micros * this.#link.chip.board.clockHz) / 1e6;
  }

  #start(cycles: number): void {
    this.#fall = cycles;
    for (const slave of this.#slaves.keys()) if (slave.sendsZero()) this.#hold(slave, HOLD_US);
  }

  #finish(cycles: number): void {
    const width = cycles - this.#fall;
    this.#fall = -1;
    if (width >= this.#us(RESET_US)) {
      const reset = ++this.#resets;
      for (const slave of this.#slaves.keys()) slave.reset();
      this.#link.chip.after(this.#us(PRESENCE_DELAY_US), () => {
        if (reset === this.#resets) for (const slave of this.#slaves.keys()) this.#hold(slave, PRESENCE_US);
      });
    } else for (const slave of this.#slaves.keys()) slave.slot(width < this.#us(BIT_THRESHOLD_US));
    this.#settle();
  }

  #hold(slave: Slave, micros: number): void {
    const { chip } = this.#link;
    const until = chip.cycles + this.#us(micros);
    this.#slaves.set(slave, until);
    slave.hold(true);
    this.#settle();
    chip.after(this.#us(micros), () => {
      // Quizá ya no está (se quedó sin alimentación) o volvió a tirar de la línea.
      if (this.#slaves.get(slave) !== until) return;
      this.#slaves.set(slave, 0);
      slave.hold(false);
      this.#settle();
    });
  }

  #held(): boolean {
    return [...this.#slaves.values()].some((until) => until > 0);
  }

  /** Nivel que ve la placa cuando no es ella quien conduce. */
  #settle(): void {
    if (this.#fall < 0) this.#host.setInput(this.#link, this.#pulledUp && !this.#held());
  }

  /** Con la línea en reposo se ve si alguna resistencia la mantiene alta. */
  measure(volts: number, vcc: number): void {
    const mode = this.#link.chip.pinMode(this.#link.pin);
    if (this.#fall < 0 && !this.#held() && mode !== 'high' && mode !== 'low') this.#pulledUp = volts > vcc * 0.6;
  }
}

/** CRC-8 de Dallas/Maxim (x⁸ + x⁵ + x⁴ + 1, bit bajo primero). */
export function crc8(bytes: readonly number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0x8c : crc >> 1;
  }
  return crc;
}

/** Dirección única: familia 0x28, 48 bits que salen del identificador de la pieza y el CRC. */
function romOf(componentId: string): number[] {
  let hash = 0x811c9dc5;
  for (const ch of componentId) hash = Math.imul(hash ^ (ch.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  const rom = [0x28, 0xff, hash & 0xff, (hash >>> 8) & 0xff, (hash >>> 16) & 0xff, hash >>> 24, 0x03];
  return [...rom, crc8(rom)];
}

/** Ranura que espera el sensor: enviar un bit o recibirlo. */
type Slot = { readonly send: boolean } | 'receive';

const DS18B20_MIN_VOLTS = 3;
/** Conversión a 12 bits; cada bit menos la reduce a la mitad. */
const CONVERSION_SECONDS = 0.75;

export class Ds18b20 implements Peripheral, Slave {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  readonly #line: OneWireLine | undefined;
  readonly #rom: readonly number[];
  #temperature: number;
  /** Lectura en dieciseisavos de grado; al encender vale 85 °C hasta la primera conversión. */
  #raw = 85 * 16;
  /** Alarmas alta y baja y configuración: las que se usan y las guardadas en la EEPROM. */
  #config: readonly number[] = [0x4b, 0x46, 0x7f];
  #eeprom = this.#config;
  /** Conversión en curso: cuándo termina. */
  #readyAt: number | null = null;
  #protocol: Generator<Slot, void, boolean> | null = null;
  #slot: Slot | null = null;
  #on = false;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    this.#rom = romOf(binding.componentId);
    this.#temperature = binding.params['temperature'] ?? 25;
    host.drive('DATA', RELEASED);
    const link = host.link('DATA');
    if (link) this.#line = OneWireLine.of(link, host);
  }

  sync(): void {
    const gnd = this.#host.volts('GND');
    const vcc = this.#host.volts('VCC') - gnd;
    const on = vcc >= DS18B20_MIN_VOLTS;
    if (on !== this.#on) {
      this.#on = on;
      this.#raw = 85 * 16;
      this.#config = this.#eeprom;
      this.#readyAt = null;
      this.#protocol = this.#slot = null;
      if (on) this.#line?.add(this);
      else this.#line?.remove(this);
    }
    this.#line?.measure(this.#host.volts('DATA') - gnd, vcc);
  }

  reset(): void {
    this.#protocol = this.#session();
    this.#slot = this.#protocol.next().value ?? null;
  }

  sendsZero(): boolean {
    return this.#slot !== null && this.#slot !== 'receive' && !this.#slot.send;
  }

  slot(bit: boolean): void {
    if (this.#protocol) this.#slot = this.#protocol.next(bit).value ?? null;
  }

  hold(low: boolean): void {
    this.#host.drive('DATA', low ? LOW : RELEASED);
  }

  *#receive(): Generator<Slot, number, boolean> {
    let byte = 0;
    for (let i = 0; i < 8; i++) if (yield 'receive') byte |= 1 << i;
    return byte;
  }

  *#send(bytes: readonly number[]): Generator<Slot, void, boolean> {
    for (const byte of bytes) for (let i = 0; i < 8; i++) yield { send: ((byte >> i) & 1) === 1 };
  }

  /** De un reinicio al siguiente: orden de selección y orden de función. */
  *#session(): Generator<Slot, void, boolean> {
    if (!(yield* this.#select(yield* this.#receive()))) return;
    switch (yield* this.#receive()) {
      case 0x44: // Convertir: mientras dura, las lecturas dan 0.
        this.#readyAt = this.#host.now() + CONVERSION_SECONDS / 2 ** (12 - this.#resolution());
        for (;;) yield { send: !this.#busy() };
      case 0xbe:
        this.#busy();
        return yield* this.#send(this.#scratchpad());
      case 0x4e: {
        const bytes: number[] = [];
        for (let i = 0; i < 3; i++) bytes.push(yield* this.#receive());
        this.#config = [bytes[0] ?? 0, bytes[1] ?? 0, ((bytes[2] ?? 0) & 0x60) | 0x1f];
        return;
      }
      case 0x48:
        this.#eeprom = this.#config;
        return;
      case 0xb8:
        this.#config = this.#eeprom;
        return;
      case 0xb4: // Alimentado por VCC, no por la línea de datos.
        yield { send: true };
        return;
      default:
    }
  }

  /** Órdenes de ROM; devuelve si este sensor queda seleccionado. */
  *#select(command: number): Generator<Slot, boolean, boolean> {
    switch (command) {
      case 0xcc:
        return true;
      case 0x33:
        yield* this.#send(this.#rom);
        return true;
      case 0x55:
        for (const byte of this.#rom) if ((yield* this.#receive()) !== byte) return false;
        return true;
      case 0xec: {
        const degrees = this.#raw >> 4;
        const signed = (v: number | undefined): number => ((v ?? 0) << 24) >> 24;
        if (degrees < signed(this.#config[0]) && degrees > signed(this.#config[1])) return false;
        yield* this.#search();
        return false;
      }
      case 0xf0:
        yield* this.#search();
        return false;
      default:
        return false;
    }
  }

  /** Búsqueda: cada sensor envía su bit y el contrario, y sigue solo si el maestro elige el suyo. */
  *#search(): Generator<Slot, void, boolean> {
    for (const byte of this.#rom) {
      for (let i = 0; i < 8; i++) {
        const bit = ((byte >> i) & 1) === 1;
        yield { send: bit };
        yield { send: !bit };
        if ((yield 'receive') !== bit) return;
      }
    }
  }

  #resolution(): number {
    return 9 + (((this.#config[2] ?? 0x7f) >> 5) & 3);
  }

  /** ¿Sigue convirtiendo? Al terminar, guarda la lectura con la resolución elegida. */
  #busy(): boolean {
    if (this.#readyAt === null) return false;
    if (this.#host.now() < this.#readyAt) return true;
    this.#readyAt = null;
    const step = 2 ** (12 - this.#resolution());
    this.#raw = Math.round((this.#temperature * 16) / step) * step;
    return false;
  }

  #scratchpad(): number[] {
    const bytes = [this.#raw & 0xff, (this.#raw >> 8) & 0xff, ...this.#config, 0xff, 0x0c, 0x10];
    return [...bytes, crc8(bytes)];
  }

  setValue(_part: string | undefined, value: number): void {
    this.#temperature = Math.min(125, Math.max(-55, value));
  }

  state(): DeviceState {
    const value = this.#temperature;
    if (!this.#on) return { value, fault: 'no-power' };
    return this.#line && !this.#line.pulledUp ? { value, fault: 'no-pullup' } : { value };
  }
}
