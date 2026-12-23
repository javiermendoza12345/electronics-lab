import type { I2cDevice } from './i2c.js';
import type { DeviceState } from './peripherals.js';

/** Lo que un dispositivo I2C con reloj propio necesita de la co-simulación. */
export interface TimedI2cHost {
  powered(): boolean;
  /** Hora simulada, en segundos. */
  now(): number;
}

const REG = { gyroConfig: 0x1b, accelConfig: 0x1c, intStatus: 0x3a, accel: 0x3b, signalReset: 0x68, userControl: 0x6a, power: 0x6b, whoAmI: 0x75 } as const;
/** El módulo se inclina a esta velocidad cuando se mueve su control, como al girarlo con la mano. */
const TURN_DEGREES_PER_SECOND = 180;
/** Periodo de muestreo del sensor (1 kHz con el filtro activo). */
const SAMPLE_SECONDS = 1e-3;
const RAD = Math.PI / 180;

const word = (value: number): number[] => {
  const v = Math.max(-32768, Math.min(32767, Math.round(value))) & 0xffff;
  return [v >> 8, v & 0xff];
};

/**
 * Acelerómetro y giroscopio MPU6050: arranca dormido y con sus escalas de fábrica (±2 g y
 * ±250 °/s). El acelerómetro mide la gravedad según la inclinación, y el giroscopio, la
 * velocidad con la que esta cambia. No se emulan la cola FIFO ni el procesador de movimiento.
 */
export class Mpu6050 implements I2cDevice {
  readonly #host: TimedI2cHost & { alternate(): boolean };
  readonly #regs = new Uint8Array(0x80);
  #pointer = 0;
  #first = true;
  #wasPowered = false;
  readonly #target: { roll: number; pitch: number };
  readonly #tilt: { roll: number; pitch: number };
  /** Velocidad de giro en la última muestra, en °/s. */
  #rate = { roll: 0, pitch: 0 };
  #sampled = 0;

  constructor(tilt: { readonly roll: number; readonly pitch: number }, host: TimedI2cHost & { alternate(): boolean }) {
    this.#host = host;
    this.#target = { ...tilt };
    this.#tilt = { ...tilt };
    this.#reset();
  }

  /** AD0 a nivel alto elige la segunda dirección. */
  get address(): number {
    return this.#host.alternate() ? 0x69 : 0x68;
  }

  powered(): boolean {
    return this.#host.powered();
  }

  #reset(): void {
    this.#regs.fill(0);
    this.#regs[REG.power] = 0x40;
    this.#regs[REG.whoAmI] = 0x68;
  }

  begin(write: boolean): void {
    this.#first = write;
    if (!write) this.#sample();
  }

  write(value: number): boolean {
    if (this.#first) {
      this.#first = false;
      this.#pointer = value & 0x7f;
      return true;
    }
    const reg = this.#pointer;
    this.#pointer = (reg + 1) & 0x7f;
    if (reg === REG.power && value & 0x80) this.#reset();
    else if (reg === REG.signalReset) return true;
    else if (reg === REG.userControl) this.#regs[reg] = value & 0xf8;
    else if (reg !== REG.whoAmI && (reg < REG.intStatus || reg > 0x60)) this.#regs[reg] = value;
    return true;
  }

  read(): number {
    const value = this.#regs[this.#pointer] ?? 0;
    this.#pointer = (this.#pointer + 1) & 0x7f;
    return value;
  }

  end(): void {
    // Los registros se escriben byte a byte: no hay nada que aplicar al terminar.
  }

  /** Mueve el módulo hacia la inclinación pedida y anota la velocidad. */
  #move(): void {
    const steps = Math.floor((this.#host.now() - this.#sampled) / SAMPLE_SECONDS);
    if (steps <= 0) return;
    const dt = steps * SAMPLE_SECONDS;
    this.#sampled += dt;
    const rate = { roll: 0, pitch: 0 };
    for (const axis of ['roll', 'pitch'] as const) {
      const limit = TURN_DEGREES_PER_SECOND * dt;
      const delta = Math.max(-limit, Math.min(limit, this.#target[axis] - this.#tilt[axis]));
      this.#tilt[axis] += delta;
      rate[axis] = delta / dt;
    }
    this.#rate = rate;
  }

  /** Congela una muestra al empezar cada lectura. */
  #sample(): void {
    this.#move();
    if ((this.#regs[REG.power] ?? 0) & 0x40) return;
    const [phi, theta] = [this.#tilt.roll * RAD, this.#tilt.pitch * RAD];
    const g = 16384 / 2 ** (((this.#regs[REG.accelConfig] ?? 0) >> 3) & 3);
    const dps = 131.072 / 2 ** (((this.#regs[REG.gyroConfig] ?? 0) >> 3) & 3);
    const { roll, pitch } = this.#rate;
    const bytes = [
      ...[-Math.sin(theta), Math.sin(phi) * Math.cos(theta), Math.cos(phi) * Math.cos(theta)].flatMap((a) => word(a * g)),
      ...word((25 - 36.53) * 340),
      ...[roll, pitch * Math.cos(phi), -pitch * Math.sin(phi)].flatMap((w) => word(w * dps)),
    ];
    this.#regs.set(bytes, REG.accel);
    this.#regs[REG.intStatus] = 1;
  }

  setValue(part: string | undefined, value: number): void {
    if (part !== 'roll' && part !== 'pitch') return;
    this.#move();
    this.#target[part] = Math.max(-180, Math.min(180, value));
  }

  sync(): void {
    const powered = this.powered();
    if (powered && !this.#wasPowered) this.#reset();
    this.#wasPowered = powered;
  }

  view(): DeviceState {
    this.#move();
    return { tilt: { ...this.#tilt }, ...(this.powered() ? {} : { fault: 'no-power' as const }) };
  }
}
