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
