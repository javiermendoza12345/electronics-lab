import {
  AVRADC,
  AVRClock,
  AVREEPROM,
  AVRIOPort,
  AVRSPI,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  AVRWatchdog,
  CPU,
  EEPROMMemoryBackend,
  PinState,
  adcConfig,
  avrInstruction,
  clockConfig,
  eepromConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  spiConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
  watchdogConfig,
} from 'avr8js';
import type { BoardSpec } from './boards.js';

export type PinMode = 'low' | 'high' | 'input' | 'pullup';

const MODES: Readonly<Record<PinState, PinMode>> = {
  [PinState.Low]: 'low',
  [PinState.High]: 'high',
  [PinState.Input]: 'input',
  [PinState.InputPullUp]: 'pullup',
};

/**
 * ATmega328P emulado con avr8js: CPU, puertos B, C y D, temporizadores 0 a 2, USART0,
 * conversor analógico, EEPROM, SPI, TWI y watchdog. Ejecuta el programa ciclo a ciclo.
 */
export class Atmega328 {
  readonly board: BoardSpec;
  readonly cpu: CPU;
  readonly ports: Readonly<Record<'B' | 'C' | 'D', AVRIOPort>>;
  readonly usart: AVRUSART;
  readonly adc: AVRADC;
  /**
   * Periféricos que el programa usa solo a través de sus registros (avr8js los engancha a
   * la CPU al crearlos); se guardan para que la placa los tenga a mano y no parezcan sobrantes.
   */
  readonly peripherals: {
    readonly timers: readonly AVRTimer[];
    readonly eeprom: AVREEPROM;
    readonly spi: AVRSPI;
    readonly twi: AVRTWI;
    readonly watchdog: AVRWatchdog;
  };
  readonly #rx: number[] = [];

  constructor(board: BoardSpec, flash: Uint8Array) {
    this.board = board;
    const program = new Uint16Array(board.flashBytes / 2);
    for (let i = 0; i < program.length; i++) program[i] = (flash[2 * i] ?? 0xff) | ((flash[2 * i + 1] ?? 0xff) << 8);
    this.cpu = new CPU(program, board.sramBytes);
    this.ports = { B: new AVRIOPort(this.cpu, portBConfig), C: new AVRIOPort(this.cpu, portCConfig), D: new AVRIOPort(this.cpu, portDConfig) };
    const clock = new AVRClock(this.cpu, board.clockHz, clockConfig);
    this.usart = new AVRUSART(this.cpu, usart0Config, board.clockHz);
    this.adc = new AVRADC(this.cpu, adcConfig);
    this.peripherals = {
      timers: [timer0Config, timer1Config, timer2Config].map((config) => new AVRTimer(this.cpu, config)),
      eeprom: new AVREEPROM(this.cpu, new EEPROMMemoryBackend(1024), eepromConfig),
      spi: new AVRSPI(this.cpu, spiConfig, board.clockHz),
      twi: new AVRTWI(this.cpu, twiConfig, board.clockHz),
      watchdog: new AVRWatchdog(this.cpu, watchdogConfig, clock),
    };
    this.usart.onRxComplete = () => this.#feed();
  }

  get cycles(): number {
    return this.cpu.cycles;
  }

  get seconds(): number {
    return this.cpu.cycles / this.board.clockHz;
  }

  /** Ejecuta instrucciones hasta alcanzar el ciclo `target`. */
  runUntil(target: number): void {
    const cpu = this.cpu;
    while (cpu.cycles < target) {
      avrInstruction(cpu);
      cpu.tick();
    }
  }

  /** Estado del pin de la placa (D2, A0...), o undefined si no es digital. */
  pinMode(pin: string): PinMode | undefined {
    const p = this.board.pins[pin];
    if (p?.port === undefined || p.bit === undefined) return undefined;
    return MODES[this.ports[p.port].pinState(p.bit)];
  }

  /** Nivel lógico que ve el MCU en un pin configurado como entrada. */
  setInput(pin: string, high: boolean): void {
    const p = this.board.pins[pin];
    if (p?.port !== undefined && p.bit !== undefined) this.ports[p.port].setPin(p.bit, high);
  }

  /**
   * Llama a `listener` cada vez que cambia el estado del pin (salida alta o baja, entrada,
   * pull-up), en el ciclo exacto en que el programa escribe el puerto. Devuelve false si el
   * pin no es digital.
   */
  watchPin(pin: string, listener: (mode: PinMode, cycles: number) => void): boolean {
    const p = this.board.pins[pin];
    if (p?.port === undefined || p.bit === undefined) return false;
    let last = this.pinMode(pin);
    this.ports[p.port].addListener(() => {
      const mode = this.pinMode(pin);
      if (mode === last || mode === undefined) return;
      last = mode;
      listener(mode, this.cpu.cycles);
    });
    return true;
  }

  /** Programa una acción dentro de `cycles` ciclos de CPU (temporización de un periférico). */
  after(cycles: number, action: () => void): void {
    this.cpu.addClockEvent(action, Math.max(1, Math.round(cycles)));
  }

  /** Tensión que ve el conversor analógico en un pin con canal ADC. */
  setAnalog(pin: string, volts: number): void {
    const ch = this.board.pins[pin]?.adc;
    if (ch !== undefined) this.adc.channelValues[ch] = volts;
  }

  /** Bytes recibidos por el puerto serie (del monitor serie al programa). */
  writeSerial(bytes: Iterable<number>): void {
    for (const b of bytes) this.#rx.push(b & 0xff);
    this.#feed();
  }

  #feed(): void {
    // Un byte cada vez: la USART marca «ocupada» hasta que el programa lo lee del todo.
    if (this.#rx.length === 0 || this.usart.rxBusy || !this.usart.rxEnable) return;
    const next = this.#rx[0];
    if (next !== undefined && this.usart.writeByte(next)) this.#rx.shift();
  }

  /** Reintenta la entrega de bytes pendientes (por si la USART se habilitó después). */
  pump(): void {
    this.#feed();
  }
}
