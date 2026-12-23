import type { I2cDevice } from './i2c.js';
import type { TimedI2cHost } from './mpu6050.js';
import type { DeviceState } from './peripherals.js';

const DAY = 86_400_000;
const CONTROL = 0x0e;
const STATUS = 0x0f;
const TEMPERATURE = 0x11;
/** Bits del registro de estado: oscilador parado (hora no fiable) y alarmas 2 y 1. */
const OSF = 0x80;
const INTCN = 0x04;
const SQUARE_HZ = [1, 1024, 4096, 8192];

const toBcd = (n: number): number => (Math.floor(n / 10) << 4) | (n % 10);
const fromBcd = (b: number): number => (b >> 4) * 10 + (b & 0x0f);

/** Horas de un registro en formato de 24 horas o de 12 con AM/PM. */
const hoursOf = (reg: number): number => (reg & 0x40 ? (fromBcd(reg & 0x1f) % 12) + (reg & 0x20 ? 12 : 0) : fromBcd(reg & 0x3f));

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * Reloj de tiempo real DS3231 con pila: fecha y hora en BCD, dos alarmas, onda cuadrada por SQW
 * y termómetro. Avanza con el tiempo simulado; sin alimentación no responde, pero sigue en hora.
 */
export class Ds3231 implements I2cDevice {
  readonly address = 0x68;
  readonly #host: TimedI2cHost & { sqw(low: boolean): void };
  /** Hora local, en milisegundos, cuando el reloj simulado marcaba `#since`. */
  #base: number;
  #since = 0;
  /** Se suma al número de días para dar el día de la semana, que el usuario numera a su gusto. */
  #weekday: number;
  #twelve = false;
  readonly #alarms = new Uint8Array(7);
  #control = 0x18 | INTCN;
  #status = 0x08;
  #aging = 0;
  #temperature: number;
  #pointer = 0;
  #first = true;
  /** Registros de fecha y hora congelados durante una lectura, para que no cambien a medias. */
  #latched: number[] = [];
  /** Fecha y hora que se está escribiendo, si la hay. */
  #writing: number[] | null = null;
  #checked: number;
  #sqwLow: boolean | null = null;

  /** Sin fecha, el reloj está recién comprado: 1 de enero de 2000 y el aviso de hora no fiable. */
  constructor(date: Date | null, temperature: number, host: TimedI2cHost & { sqw(low: boolean): void }) {
    this.#host = host;
    this.#temperature = temperature;
    if (date) this.#base = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds());
    else {
      this.#base = Date.UTC(2000, 0, 1);
      this.#status |= OSF;
    }
    // Lunes = 1, como lo escribe RTClib. El día 0 (1 de enero de 1970) fue jueves.
    this.#weekday = 3;
    this.#checked = Math.floor(this.#base / 1000);
  }

  powered(): boolean {
    return this.#host.powered();
  }

  #time(): number {
    return this.#base + (this.#host.now() - this.#since) * 1000;
  }

  /** Los siete registros de fecha y hora. */
  #clock(time: number): number[] {
    const d = new Date(time);
    const h = d.getUTCHours();
    const hours = this.#twelve ? 0x40 | (h >= 12 ? 0x20 : 0) | toBcd(h % 12 || 12) : toBcd(h);
    const year = d.getUTCFullYear() - 2000;
    return [
      toBcd(d.getUTCSeconds()),
      toBcd(d.getUTCMinutes()),
      hours,
      ((Math.floor(time / DAY) + this.#weekday) % 7) + 1,
      toBcd(d.getUTCDate()),
      toBcd(d.getUTCMonth() + 1) | (year >= 100 ? 0x80 : 0),
      toBcd(year % 100),
    ];
  }

  begin(write: boolean): void {
    this.#first = write;
    if (!write) this.#latched = this.#clock(this.#time());
  }

  write(value: number): boolean {
    if (this.#first) {
      this.#first = false;
      this.#pointer = value % 0x13;
      return true;
    }
    const reg = this.#pointer;
    this.#pointer = (reg + 1) % 0x13;
    if (reg < 7) {
      this.#writing ??= this.#clock(this.#time());
      this.#writing[reg] = value;
    } else if (reg < CONTROL) this.#alarms[reg - 7] = value;
    else if (reg === CONTROL) this.#control = value & ~0x20; // La conversión de temperatura es inmediata.
    else if (reg === STATUS) this.#status = (value & 0x08) | (this.#status & value & (OSF | 0x03));
    else if (reg === STATUS + 1) this.#aging = value;
    return true;
  }

  end(): void {
    const w = this.#writing;
    if (!w) return;
    this.#writing = null;
    const [s = 0, m = 0, h = 0, weekday = 1, day = 1, month = 1, year = 0] = w;
    this.#twelve = (h & 0x40) !== 0;
    this.#since = this.#host.now();
    this.#base = Date.UTC(2000 + fromBcd(year) + (month & 0x80 ? 100 : 0), fromBcd(month & 0x1f) - 1, fromBcd(day & 0x3f), hoursOf(h), fromBcd(m & 0x7f), fromBcd(s & 0x7f));
    this.#weekday = (((weekday & 7) - 1 - Math.floor(this.#base / DAY)) % 7 + 7) % 7;
    this.#checked = Math.floor(this.#base / 1000);
  }

  read(): number {
    const reg = this.#pointer;
    this.#pointer = (reg + 1) % 0x13;
    if (reg < 7) return this.#latched[reg] ?? 0;
    if (reg < CONTROL) return this.#alarms[reg - 7] ?? 0;
    const quarters = Math.round(this.#temperature * 4);
    switch (reg) {
      case CONTROL:
        return this.#control;
      case STATUS:
        return this.#status;
      case TEMPERATURE:
        return (quarters >> 2) & 0xff;
      case TEMPERATURE + 1:
        return (quarters & 3) << 6;
      default:
        return this.#aging;
    }
  }

  /** ¿Coincide una alarma con esta hora? El bit alto de cada registro lo deja fuera de la comparación. */
  #matches(regs: readonly number[], date: Date): boolean {
    const [m = 0, h = 0, day = 0] = regs;
    const weekday = ((Math.floor(date.getTime() / DAY) + this.#weekday) % 7) + 1;
    const dayMatches = day & 0x40 ? (day & 0x0f) === weekday : fromBcd(day & 0x3f) === date.getUTCDate();
    const masked = (reg: number): boolean => (reg & 0x80) !== 0;
    return (masked(m) || fromBcd(m) === date.getUTCMinutes()) && (masked(h) || hoursOf(h) === date.getUTCHours()) && (masked(day) || dayMatches);
  }

  sync(): void {
    const time = this.#time();
    const second = Math.floor(time / 1000);
    if (second > this.#checked) {
      this.#checked = second;
      const date = new Date(second * 1000);
      const [s = 0, ...first] = this.#alarms.subarray(0, 4);
      if ((s & 0x80 || fromBcd(s & 0x7f) === date.getUTCSeconds()) && this.#matches(first, date)) this.#status |= 1;
      if (date.getUTCSeconds() === 0 && this.#matches([...this.#alarms.subarray(4)], date)) this.#status |= 2;
    }
    const hz = SQUARE_HZ[(this.#control >> 3) & 3] ?? 1;
    // Con INTCN, SQW es la petición de interrupción de las alarmas; sin él, la onda cuadrada,
    // que baja justo cuando cambia el segundo.
    const low = this.#control & INTCN ? (this.#status & this.#control & 3) !== 0 : ((time / 1000) * hz) % 1 < 0.5;
    const sinks = low && this.powered();
    if (sinks === this.#sqwLow) return;
    this.#sqwLow = sinks;
    this.#host.sqw(sinks);
  }

  setValue(_part: string | undefined, value: number): void {
    this.#temperature = Math.min(85, Math.max(-40, value));
  }

  view(): DeviceState {
    const d = new Date(this.#time());
    const clock = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    return { value: this.#temperature, clock: this.#status & OSF ? null : clock, ...(this.powered() ? {} : { fault: 'no-power' as const }) };
  }
}
