/** Puerto y bit del ATmega328P al que va cada pin de la placa. */
export interface McuPin {
  readonly port?: 'B' | 'C' | 'D';
  readonly bit?: number;
  /** Canal del conversor analógico, si lo tiene. */
  readonly adc?: number;
  /** Pines con PWM por hardware (analogWrite). */
  readonly pwm?: boolean;
}

export interface BoardSpec {
  readonly id: string;
  readonly name: string;
  readonly mcu: 'atmega328p';
  readonly clockHz: number;
  readonly flashBytes: number;
  readonly sramBytes: number;
  readonly pins: Readonly<Record<string, McuPin>>;
  /** Pin al que está conectado el LED «L» de la placa. */
  readonly ledPin: string;
  /** Pines del bus I2C (TWI): SDA y SCL. */
  readonly i2c: { readonly sda: string; readonly scl: string };
}

const PWM = new Set([3, 5, 6, 9, 10, 11]);

function atmega328Pins(analogOnly: readonly number[]): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  for (let d = 0; d <= 13; d++) {
    pins[`D${d}`] = d < 8 ? { port: 'D', bit: d, pwm: PWM.has(d) } : { port: 'B', bit: d - 8, pwm: PWM.has(d) };
  }
  for (let a = 0; a <= 5; a++) pins[`A${a}`] = { port: 'C', bit: a, adc: a };
  for (const a of analogOnly) pins[`A${a}`] = { adc: a };
  return pins;
}

/** ATmega328P (Uno y Nano): 32 KB de flash (incluido el cargador) y 2 KB de SRAM. */
export const BOARDS: Readonly<Record<string, BoardSpec>> = {
  uno: { id: 'uno', name: 'Arduino Uno', mcu: 'atmega328p', clockHz: 16_000_000, flashBytes: 32 * 1024, sramBytes: 2048, pins: atmega328Pins([]), ledPin: 'D13', i2c: { sda: 'A4', scl: 'A5' } },
  nano: { id: 'nano', name: 'Arduino Nano', mcu: 'atmega328p', clockHz: 16_000_000, flashBytes: 32 * 1024, sramBytes: 2048, pins: atmega328Pins([6, 7]), ledPin: 'D13', i2c: { sda: 'A4', scl: 'A5' } },
};
