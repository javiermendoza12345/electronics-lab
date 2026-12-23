/** Puerto y bit del microcontrolador (AVR) o número de GPIO (RP2040, ESP32) de cada pin de la placa. */
export interface McuPin {
  readonly port?: 'B' | 'C' | 'D';
  readonly bit?: number;
  readonly gpio?: number;
  /** Canal del conversor analógico, si lo tiene. */
  readonly adc?: number;
  /** Pines con PWM por hardware (analogWrite). */
  readonly pwm?: boolean;
}

/**
 * Modelo eléctrico de los pines (hojas de datos, valores típicos): resistencia de una salida
 * hacia 0 V o hacia la alimentación, pull-up interna y umbrales de una entrada, que tiene
 * histéresis. Los umbrales son una fracción de la alimentación.
 */
export interface PinElectrical {
  readonly vcc: number;
  readonly outputOhms: number;
  readonly pullupOhms: number;
  readonly rising: number;
  readonly falling: number;
}

export interface BoardSpec {
  readonly id: string;
  readonly name: string;
  readonly mcu: 'atmega328p' | 'attiny85' | 'rp2040' | 'esp32';
  /** Arduino (C++ compilado a código máquina) o MicroPython (el intérprete real, compilado a WebAssembly). */
  readonly language: 'arduino' | 'micropython';
  readonly clockHz: number;
  readonly flashBytes: number;
  readonly sramBytes: number;
  readonly pins: Readonly<Record<string, McuPin>>;
  readonly electrical: PinElectrical;
  /** Pin del LED de la placa, si lo tiene. */
  readonly ledPin?: string;
  /** Pines del I2C por hardware: fijos en las placas AVR y los habituales en las demás. */
  readonly i2c?: { readonly sda: string; readonly scl: string };
  /** Pines del SPI y del puerto serie por hardware, igual. */
  readonly spi?: { readonly sck: string; readonly mosi: string; readonly miso: string };
  readonly uart?: { readonly tx: string; readonly rx: string };
  /** Chip suelto: pin por el que se alimenta (sin tensión, no funciona) y pin de reinicio. */
  readonly supply?: { readonly pin: string; readonly minVolts: number };
  readonly resetPin?: string;
  /** Tiene WiFi (simulado). */
  readonly wifi?: boolean;
  /** Lo que gasta la placa por sí sola (A), valor típico: microcontrolador, conversor USB y LED de encendido. */
  readonly idleAmps?: number;
}

/**
 * ATmega328P y ATtiny85 a 5 V: salida de unos 25 Ω, pull-up de 20 a 50 kΩ (se usan 35 kΩ);
 * la entrada sube por encima de 2,6 V y baja por debajo de 2,2 V.
 */
const AVR_5V: PinElectrical = { vcc: 5, outputOhms: 25, pullupOhms: 35_000, rising: 0.52, falling: 0.44 };
/** RP2040 (12 mA) y ESP32 a 3,3 V: umbrales de unos 1,8 y 1,3 V. */
const CMOS_3V3: PinElectrical = { vcc: 3.3, outputOhms: 40, pullupOhms: 50_000, rising: 0.55, falling: 0.4 };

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

const ATTINY85_ADC: Readonly<Record<number, number>> = { 5: 0, 2: 1, 4: 2, 3: 3 };

function attiny85Pins(): Record<string, McuPin> {
  const pins: Record<string, McuPin> = {};
  for (let b = 0; b <= 5; b++) {
    const adc = ATTINY85_ADC[b];
    pins[`PB${b}`] = { port: 'B', bit: b, pwm: b < 2, ...(adc === undefined ? {} : { adc }) };
  }
  return pins;
}

function gpioPins(prefix: string, gpios: readonly number[], adc: ReadonlySet<number>): Record<string, McuPin> {
  return Object.fromEntries(gpios.map((n) => [`${prefix}${n}`, { gpio: n, pwm: true, ...(adc.has(n) ? { adc: n } : {}) }]));
}

/** GPIO de la Pico que salen a los bordes de la placa (el 25 es su LED). */
export const PICO_GPIO: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 26, 27, 28];
/** GPIO de la ESP32 DevKit V1 de 30 pines. */
export const ESP32_GPIO: readonly number[] = [36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 2, 15];

const UNO_BUSES = {
  i2c: { sda: 'A4', scl: 'A5' },
  spi: { sck: 'D13', mosi: 'D11', miso: 'D12' },
  uart: { tx: 'D1', rx: 'D0' },
} as const;

export const BOARDS: Readonly<Record<string, BoardSpec>> = {
  // ATmega328P (Uno y Nano): 32 KB de flash (incluido el cargador) y 2 KB de SRAM.
  uno: { id: 'uno', name: 'Arduino Uno', mcu: 'atmega328p', language: 'arduino', clockHz: 16_000_000, flashBytes: 32 * 1024, sramBytes: 2048, pins: atmega328Pins([]), electrical: AVR_5V, ledPin: 'D13', idleAmps: 0.045, ...UNO_BUSES },
  nano: { id: 'nano', name: 'Arduino Nano', mcu: 'atmega328p', language: 'arduino', clockHz: 16_000_000, flashBytes: 32 * 1024, sramBytes: 2048, pins: atmega328Pins([6, 7]), electrical: AVR_5V, ledPin: 'D13', idleAmps: 0.02, ...UNO_BUSES },
  attiny85: {
    id: 'attiny85',
    name: 'ATtiny85',
    mcu: 'attiny85',
    language: 'arduino',
    clockHz: 8_000_000,
    flashBytes: 8 * 1024,
    sramBytes: 512,
    pins: attiny85Pins(),
    electrical: AVR_5V,
    supply: { pin: 'VCC', minVolts: 2.7 },
    resetPin: 'PB5',
  },
  pico: {
    id: 'pico',
    name: 'Raspberry Pi Pico',
    mcu: 'rp2040',
    language: 'micropython',
    clockHz: 125_000_000,
    flashBytes: 2 * 1024 * 1024,
    sramBytes: 264 * 1024,
    pins: { ...gpioPins('GP', PICO_GPIO, new Set([26, 27, 28])), LED: { gpio: 25, pwm: true } },
    electrical: CMOS_3V3,
    ledPin: 'LED',
    idleAmps: 0.025,
    i2c: { sda: 'GP4', scl: 'GP5' },
    spi: { sck: 'GP18', mosi: 'GP19', miso: 'GP16' },
    uart: { tx: 'GP0', rx: 'GP1' },
  },
  esp32: {
    id: 'esp32',
    name: 'ESP32 DevKit V1',
    mcu: 'esp32',
    language: 'micropython',
    clockHz: 240_000_000,
    flashBytes: 4 * 1024 * 1024,
    sramBytes: 520 * 1024,
    pins: gpioPins('IO', ESP32_GPIO, new Set([2, 4, 12, 13, 14, 15, 25, 26, 27, 32, 33, 34, 35, 36, 39])),
    electrical: CMOS_3V3,
    ledPin: 'IO2',
    i2c: { sda: 'IO21', scl: 'IO22' },
    spi: { sck: 'IO18', mosi: 'IO23', miso: 'IO19' },
    uart: { tx: 'IO17', rx: 'IO16' },
    wifi: true,
    idleAmps: 0.08,
  },
};
