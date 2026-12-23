import type { EdgeListener } from './chip.js';

/**
 * Formas de onda de los buses por hardware. El emulador transfiere bytes enteros; aquí se
 * reconstruyen los flancos que saldrían por los pines, con su temporización, para el
 * analizador lógico. Los tiempos van en ciclos del microcontrolador.
 */

/** Trama 8N1: reposo a 1, bit de inicio a 0, 8 bits (menos significativo primero) y parada. */
export function uartWave(emit: EdgeListener, pin: string, byte: number, start: number, bit: number): void {
  // La línea ya estaba en reposo: es el nivel que marca el comienzo de la primera trama.
  emit(pin, true, start - bit);
  emit(pin, false, start);
  for (let i = 0; i < 8; i++) emit(pin, ((byte >> i) & 1) === 1, start + (i + 1) * bit);
  emit(pin, true, start + 9 * bit);
}

export interface SpiMode {
  readonly cpol: boolean;
  readonly cpha: boolean;
  readonly lsbFirst: boolean;
}

/** Un byte de SPI: 8 pulsos de SCK, con MOSI y MISO estables en el flanco de muestreo. */
export function spiWave(emit: EdgeListener, pins: { readonly sck: string; readonly mosi: string; readonly miso: string }, out: number, input: number, start: number, bit: number, mode: SpiMode): void {
  emit(pins.sck, mode.cpol, start);
  for (let i = 0; i < 8; i++) {
    const shift = mode.lsbFirst ? i : 7 - i;
    const t = start + i * bit;
    // Con CPHA = 0 el dato se pone antes del primer flanco; con CPHA = 1, en el primer flanco.
    const data = mode.cpha ? t + bit / 4 : t;
    emit(pins.mosi, ((out >> shift) & 1) === 1, data);
    emit(pins.miso, ((input >> shift) & 1) === 1, data);
    emit(pins.sck, !mode.cpol, t + bit / 4);
    emit(pins.sck, mode.cpol, t + (3 * bit) / 4);
  }
}

/** Lo que hace falta para mover un byte de SPI bit a bit por los pines. */
export interface SpiLines {
  mosi(high: boolean): void;
  sck(high: boolean): void;
  miso(): boolean;
}

/** Transfiere un byte bit a bit, para los periféricos que escuchan el reloj, y devuelve el recibido. */
export function exchangeSpi(lines: SpiLines, out: number, mode: SpiMode): number {
  let input = 0;
  const { cpol, cpha } = mode;
  lines.sck(cpol);
  for (let i = 0; i < 8; i++) {
    const shift = mode.lsbFirst ? i : 7 - i;
    const high = ((out >> shift) & 1) === 1;
    const sample = (): void => {
      if (lines.miso()) input |= 1 << shift;
    };
    if (cpha) {
      lines.sck(!cpol);
      lines.mosi(high);
      sample();
      lines.sck(cpol);
    } else {
      lines.mosi(high);
      sample();
      lines.sck(!cpol);
      lines.sck(cpol);
    }
  }
  return input;
}

/** Bus I2C visto desde el maestro. Cada método devuelve el ciclo en que termina. */
export class I2cWave {
  readonly #emit: EdgeListener;
  readonly #sda: string;
  readonly #scl: string;
  #active = false;

  constructor(emit: EdgeListener, sda: string, scl: string) {
    this.#emit = emit;
    this.#sda = sda;
    this.#scl = scl;
  }

  /** Condición de inicio (o de inicio repetido): SDA baja con SCL en alto. */
  start(t: number, bit: number): number {
    const { sda, scl } = { sda: this.#sda, scl: this.#scl };
    if (this.#active) this.#emit(sda, true, t + bit / 8);
    else this.#emit(sda, true, t);
    this.#emit(scl, true, this.#active ? t + bit / 4 : t);
    this.#emit(sda, false, t + bit / 2);
    this.#emit(scl, false, t + bit);
    this.#active = true;
    return t + bit;
  }

  /** Byte (más significativo primero) y noveno bit: 0 si el receptor lo reconoce (ACK). */
  byte(value: number, ack: boolean, t: number, bit: number): number {
    for (let i = 0; i < 9; i++) {
      const high = i < 8 ? ((value >> (7 - i)) & 1) === 1 : !ack;
      const b = t + i * bit;
      this.#emit(this.#sda, high, b + bit / 4);
      this.#emit(this.#scl, true, b + bit / 2);
      this.#emit(this.#scl, false, b + bit);
    }
    return t + 9 * bit;
  }

  /** Condición de parada: SDA sube con SCL en alto. */
  stop(t: number, bit: number): number {
    this.#emit(this.#sda, false, t + bit / 4);
    this.#emit(this.#scl, true, t + bit / 2);
    this.#emit(this.#sda, true, t + bit);
    this.#active = false;
    return t + bit;
  }
}
