import type { AVRTWI, TWIEventHandler } from 'avr8js';

/**
 * Bus I2C entre el TWI del ATmega328P (maestro) y los dispositivos del circuito. Cada
 * operación (inicio, dirección, byte, parada) se completa en cuanto el programa la pide:
 * se simula el protocolo y los datos, no la temporización de SDA y SCL.
 */

export interface I2cDevice {
  readonly address: number;
  /** El dispositivo está alimentado; si no, no responde (NACK) como uno real. */
  powered(): boolean;
  /** Comienza una transacción de escritura (write = true) o de lectura. */
  begin(write: boolean): void;
  /** Byte del maestro; devuelve el ACK del dispositivo. */
  write(value: number): boolean;
  /** Byte que el dispositivo entrega al maestro. */
  read(): number;
  end(): void;
}

export class I2cBus implements TWIEventHandler {
  readonly #twi: AVRTWI;
  readonly #devices: readonly I2cDevice[];
  #current: I2cDevice | null = null;

  constructor(twi: AVRTWI, devices: readonly I2cDevice[]) {
    this.#twi = twi;
    this.#devices = devices;
  }

  start(): void {
    this.#twi.completeStart();
  }

  stop(): void {
    this.#current?.end();
    this.#current = null;
    this.#twi.completeStop();
  }

  connectToSlave(addr: number, write: boolean): void {
    this.#current?.end();
    this.#current = this.#devices.find((d) => d.address === addr && d.powered()) ?? null;
    this.#current?.begin(write);
    this.#twi.completeConnect(this.#current !== null);
  }

  writeByte(value: number): void {
    this.#twi.completeWrite(this.#current?.write(value) ?? false);
  }

  readByte(): void {
    this.#twi.completeRead(this.#current?.read() ?? 0xff);
  }
}

/**
 * LM75: puntero de registro y cuatro registros de 16 bits (configuración, de 8). La
 * temperatura se da con 9 bits, en complemento a dos y pasos de 0,5 °C, alineada a la
 * izquierda; los umbrales arrancan en 75 °C (histéresis) y 80 °C (alarma), como al
 * encenderse un LM75.
 */
export class Lm75 implements I2cDevice {
  readonly address: number;
  readonly #powered: () => boolean;
  #temperature: number;
  #pointer = 0;
  #config = 0;
  #thyst = 75 * 256;
  #tos = 80 * 256;
  /** Bytes recibidos en la transacción de escritura en curso (el primero es el puntero). */
  #written = 0;
  #readIndex = 0;
  #pending: number[] = [];

  constructor(address: number, temperature: number, powered: () => boolean) {
    this.address = address;
    this.#temperature = temperature;
    this.#powered = powered;
  }

  get temperature(): number {
    return this.#temperature;
  }

  set temperature(celsius: number) {
    this.#temperature = Math.min(125, Math.max(-55, celsius));
  }

  powered(): boolean {
    return this.#powered();
  }

  begin(): void {
    this.#written = 0;
    this.#readIndex = 0;
    this.#pending = [];
  }

  write(value: number): boolean {
    if (this.#written === 0) {
      this.#pointer = value & 0x03;
    } else {
      this.#pending.push(value & 0xff);
    }
    this.#written++;
    return true;
  }

  end(): void {
    this.#commit();
  }

  read(): number {
    const word = this.#register(this.#pointer);
    const byte = this.#pointer === 1 ? word & 0xff : this.#readIndex % 2 === 0 ? (word >> 8) & 0xff : word & 0xff;
    this.#readIndex++;
    return byte;
  }

  /** Valor de 16 bits del registro (o de 8, el de configuración). */
  #register(pointer: number): number {
    switch (pointer) {
      case 0: {
        const halfSteps = Math.round(this.#temperature * 2);
        return ((halfSteps & 0x1ff) << 7) & 0xffff;
      }
      case 1:
        return this.#config;
      case 2:
        return this.#thyst;
      default:
        return this.#tos;
    }
  }

  #commit(): void {
    const [hi, lo] = this.#pending;
    this.#pending = [];
    if (hi === undefined) return;
    if (this.#pointer === 1) this.#config = hi;
    else if (this.#pointer === 2) this.#thyst = ((hi << 8) | (lo ?? 0)) & 0xff80;
    else if (this.#pointer === 3) this.#tos = ((hi << 8) | (lo ?? 0)) & 0xff80;
  }
}

/** Bits del puerto del PCF8574 en los adaptadores I2C de LCD habituales. */
const RS = 0x01;
const EN = 0x04;
const BACKLIGHT = 0x08;

/**
 * Pantalla LCD 16×2 (HD44780) tras un expansor PCF8574: cada byte escrito por I2C es el
 * estado de sus 8 salidas (RS, RW, EN, luz y D4–D7). Se decodifica el modo de 4 bits del
 * controlador: órdenes de borrado, inicio, modo de entrada, encendido, desplazamiento y
 * posición, y la escritura de caracteres en la DDRAM.
 */
export class Lcd1602 implements I2cDevice {
  readonly address: number;
  readonly #powered: () => boolean;
  #port = 0;
  /** Modo de 8 bits (tras el arranque) o de 4 (tras la orden 0x20). */
  #eightBit = true;
  #nibble: number | null = null;
  readonly #ddram = new Uint8Array(0x68).fill(0x20);
  #address = 0;
  #increment = true;
  #displayOn = false;
  #shift = 0;
  #cgram = false;

  constructor(address: number, powered: () => boolean) {
    this.address = address;
    this.#powered = powered;
  }

  powered(): boolean {
    return this.#powered();
  }

  begin(): void {
    // Cada transacción es una sucesión de estados del puerto.
  }

  write(value: number): boolean {
    const falling = (this.#port & EN) !== 0 && (value & EN) === 0;
    if (falling) this.#latch(this.#port);
    this.#port = value & 0xff;
    return true;
  }

  read(): number {
    return this.#port;
  }

  end(): void {
    // Sin estado por transacción.
  }

  /** Flanco de bajada de EN: entra un medio byte (o un byte en modo de 8 bits). */
  #latch(port: number): void {
    const data = (port >> 4) & 0x0f;
    const rs = (port & RS) !== 0;
    if (this.#eightBit) {
      this.#execute(rs, data << 4);
      return;
    }
    if (this.#nibble === null) {
      this.#nibble = data;
      return;
    }
    const byte = (this.#nibble << 4) | data;
    this.#nibble = null;
    this.#execute(rs, byte);
  }

  #execute(rs: boolean, byte: number): void {
    if (rs) {
      if (this.#cgram) return; // Caracteres propios: se aceptan pero no se dibujan.
      this.#ddram[this.#address] = byte;
      this.#move(this.#increment ? 1 : -1);
      return;
    }
    if (byte & 0x80) {
      this.#cgram = false;
      const a = byte & 0x7f;
      this.#address = a >= 0x40 ? Math.min(0x67, a) : Math.min(0x27, a);
    } else if (byte & 0x40) {
      this.#cgram = true;
    } else if (byte & 0x20) {
      this.#eightBit = (byte & 0x10) !== 0;
      this.#nibble = null;
    } else if (byte & 0x10) {
      // Desplazamiento de la pantalla (S/C = 1) o del cursor.
      if (byte & 0x08) this.#shift += byte & 0x04 ? -1 : 1;
      else this.#move(byte & 0x04 ? 1 : -1);
    } else if (byte & 0x08) {
      this.#displayOn = (byte & 0x04) !== 0;
    } else if (byte & 0x04) {
      this.#increment = (byte & 0x02) !== 0;
    } else if (byte & 0x02) {
      this.#address = 0;
      this.#shift = 0;
    } else if (byte & 0x01) {
      this.#ddram.fill(0x20);
      this.#address = 0;
      this.#shift = 0;
      this.#increment = true;
    }
  }

  /** Avanza el contador de dirección dentro de la línea, como el HD44780 (40 posiciones por línea). */
  #move(delta: number): void {
    const line = this.#address >= 0x40 ? 0x40 : 0;
    const col = (this.#address - line + delta + 40) % 40;
    this.#address = line + col;
  }

  /** Las dos líneas visibles (16 caracteres) y si la luz de fondo está encendida. */
  view(): { readonly lines: readonly string[]; readonly backlight: boolean } {
    const backlight = (this.#port & BACKLIGHT) !== 0 && this.powered();
    if (!this.#displayOn || !this.powered()) return { lines: [' '.repeat(16), ' '.repeat(16)], backlight };
    const line = (base: number): string =>
      Array.from({ length: 16 }, (_, i) => {
        const code = this.#ddram[base + ((((i + this.#shift) % 40) + 40) % 40)] ?? 0x20;
        return code >= 0x20 && code < 0x7f ? String.fromCodePoint(code) : code < 8 ? '█' : '?';
      }).join('');
    return { lines: [line(0), line(0x40)], backlight };
  }
}
