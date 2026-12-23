import {
  ADCMuxInputType,
  ADCReference,
  ATtinyTimer1,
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
  attinyTimer1Config,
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
  type TWIEventHandler,
} from 'avr8js';
import { AvrDebugger } from './avr-debugger.js';
import type { BoardSpec } from './boards.js';
import { I2cWave, exchangeSpi, spiWave, uartWave, type SpiMode } from './bus-waves.js';
import type { Chip, ChipHost, EdgeListener, PinMode } from './chip.js';
import type { DebugInfo } from './debug-info.js';
import type { I2cDevice } from './i2c.js';

const MODES: Readonly<Record<PinState, PinMode>> = {
  [PinState.Low]: 'low',
  [PinState.High]: 'high',
  [PinState.Input]: 'input',
  [PinState.InputPullUp]: 'pullup',
};

type PortName = 'B' | 'C' | 'D';

interface Core {
  readonly cpu: CPU;
  readonly ports: Readonly<Partial<Record<PortName, AVRIOPort>>>;
  readonly adc: AVRADC;
  readonly eeprom: AVREEPROM;
  readonly usart?: AVRUSART;
  /**
   * Periféricos que el programa usa solo a través de sus registros (avr8js los engancha a la
   * CPU al crearlos); se guardan para que no parezcan sobrantes.
   */
  readonly others: readonly object[];
}

/** Bits de TIMSK y TIFR del temporizador 0 en el ATtiny85 (comparten registro con el 1). */
const ATTINY_TIMER0 = {
  ...timer0Config,
  compAInterrupt: 0x0a,
  compBInterrupt: 0x0b,
  ovfInterrupt: 0x05,
  TIFR: 0x58,
  TIMSK: 0x59,
  OCRA: 0x49,
  OCRB: 0x48,
  TCNT: 0x52,
  TCCRA: 0x4a,
  TCCRB: 0x53,
  TOV: 2,
  OCFA: 16,
  OCFB: 8,
  TOIE: 2,
  OCIEA: 16,
  OCIEB: 8,
  compPortA: 0x38,
  compPinA: 0,
  compPortB: 0x38,
  compPinB: 1,
  externalClockPort: 0x38,
  externalClockPin: 2,
};

const GIFR = 0x5a;
const GIMSK = 0x5b;
const ATTINY_PORTB = {
  PIN: 0x36,
  DDR: 0x37,
  PORT: 0x38,
  pinChange: { PCIE: 5, PCICR: GIMSK, PCIFR: GIFR, PCMSK: 0x35, pinChangeInterrupt: 2, mask: 0x3f, offset: 0 },
  externalInterrupts: [null, null, { EICR: 0x55, EIMSK: GIMSK, EIFR: GIFR, index: 6, iscOffset: 0, interrupt: 1 }],
};

const single = (channel: number) => ({ type: ADCMuxInputType.SingleEnded, channel }) as const;
const ATTINY_ADC = {
  ...adcConfig,
  ADMUX: 0x27,
  ADCSRA: 0x26,
  ADCSRB: 0x23,
  ADCL: 0x24,
  ADCH: 0x25,
  DIDR0: 0x34,
  adcInterrupt: 0x08,
  numChannels: 4,
  muxChannels: {
    0: single(0),
    1: single(1),
    2: single(2),
    3: single(3),
    12: { type: ADCMuxInputType.Constant, voltage: 1.1 },
    13: { type: ADCMuxInputType.Constant, voltage: 0 },
    15: { type: ADCMuxInputType.Temperature },
  } as typeof adcConfig.muxChannels,
  adcReferences: [ADCReference.AVCC, ADCReference.AREF, ADCReference.Internal1V1, ADCReference.Reserved],
};

/**
 * Microcontrolador AVR emulado con avr8js: ejecuta el programa instrucción a instrucción, con
 * sus puertos, temporizadores, conversor analógico, EEPROM y, en el ATmega328P, puerto serie,
 * SPI e I2C (TWI).
 */
export class AvrChip implements Chip {
  readonly board: BoardSpec;
  readonly debug: AvrDebugger | null;
  onEdge: EdgeListener | null = null;
  readonly #host: ChipHost;
  readonly #program: Uint16Array;
  readonly #eeprom: EEPROMMemoryBackend;
  readonly #watchers = new Map<string, ((mode: PinMode, cycles: number) => void)[]>();
  readonly #lastModes = new Map<string, PinMode>();
  readonly #inputs = new Map<string, boolean>();
  readonly #analog = new Map<string, number>();
  readonly #pending = new Set<() => void>();
  readonly #rx: number[] = [];
  /** Niveles de SCK y MOSI durante un byte de SPI, que no pasan por los puertos. */
  readonly #spiLevels = new Map<string, boolean>();
  #core: Core;
  /** Ciclo en que la línea TX queda libre (los bytes salen uno detrás de otro). */
  #txFree = 0;
  #held = false;

  constructor(board: BoardSpec, flash: Uint8Array, host: ChipHost, debugInfo?: DebugInfo) {
    this.board = board;
    this.#host = host;
    this.#program = new Uint16Array(board.flashBytes / 2);
    for (let i = 0; i < this.#program.length; i++) this.#program[i] = (flash[2 * i] ?? 0xff) | ((flash[2 * i + 1] ?? 0xff) << 8);
    this.#eeprom = new EEPROMMemoryBackend(board.mcu === 'attiny85' ? 512 : 1024);
    this.debug = debugInfo ? new AvrDebugger(debugInfo, this.#program) : null;
    this.#core = this.#boot(0);
  }

  #boot(cycles: number): Core {
    // La CPU de avr8js comparte la memoria de programa: cada arranque usa su copia.
    const cpu = new CPU(this.#program.slice(), this.board.mcu === 'attiny85' ? 512 - 0xa0 : this.board.sramBytes);
    cpu.cycles = cycles;
    const core = this.board.mcu === 'attiny85' ? this.#attiny85(cpu) : this.#atmega328(cpu);
    for (const port of Object.values(core.ports)) port.addListener(() => this.#portChanged());
    this.debug?.attach(cpu);
    return core;
  }

  #atmega328(cpu: CPU): Core {
    const hz = this.board.clockHz;
    const ports = { B: new AVRIOPort(cpu, portBConfig), C: new AVRIOPort(cpu, portCConfig), D: new AVRIOPort(cpu, portDConfig) };
    const clock = new AVRClock(cpu, hz, clockConfig);
    const usart = new AVRUSART(cpu, usart0Config, hz);
    const spi = new AVRSPI(cpu, spiConfig, hz);
    const twi = new AVRTWI(cpu, twiConfig, hz);
    usart.onByteTransmit = (b) => this.#transmit(usart, b);
    usart.onRxComplete = () => this.#feed();
    spi.onByte = (b) => this.#spiByte(cpu, spi, b);
    const i2c = this.board.i2c;
    if (i2c) twi.eventHandler = new TwiMaster(cpu, twi, hz, new I2cWave(this.#edge, i2c.sda, i2c.scl), () => this.#host.i2c(i2c.sda, i2c.scl));
    return {
      cpu,
      ports,
      usart,
      adc: new AVRADC(cpu, adcConfig),
      eeprom: new AVREEPROM(cpu, this.#eeprom, eepromConfig),
      others: [...[timer0Config, timer1Config, timer2Config].map((c) => new AVRTimer(cpu, c)), spi, twi, new AVRWatchdog(cpu, watchdogConfig, clock)],
    };
  }

  #attiny85(cpu: CPU): Core {
    const port = new AVRIOPort(cpu, ATTINY_PORTB);
    // INT0 y los cambios de pin comparten GIFR: avr8js solo deja enganchado el último.
    const pinChangeFlag = cpu.writeHooks[GIFR];
    cpu.writeHooks[GIFR] = (value, old, addr, mask) => {
      pinChangeFlag?.(value, old, addr, mask);
      cpu.clearInterruptByFlag({ address: 1, flagRegister: GIFR, flagMask: 0x40, enableRegister: GIMSK, enableMask: 0x40 }, value);
      return true;
    };
    const clock = new AVRClock(cpu, this.board.clockHz, { CLKPR: 0x46 });
    return {
      cpu,
      ports: { B: port },
      adc: new AVRADC(cpu, ATTINY_ADC),
      eeprom: new AVREEPROM(cpu, this.#eeprom, { ...eepromConfig, eepromReadyInterrupt: 0x06, EECR: 0x3c, EEDR: 0x3d, EEARL: 0x3e, EEARH: 0x3f }),
      others: [
        new AVRTimer(cpu, ATTINY_TIMER0),
        new ATtinyTimer1(cpu, attinyTimer1Config),
        new AVRWatchdog(cpu, { watchdogInterrupt: 0x0c, MCUSR: 0x54, WDTCSR: 0x41 }, clock),
      ],
    };
  }

  get cycles(): number {
    return this.#core.cpu.cycles;
  }

  /** Memoria de datos (registros y SRAM), para inspección. */
  get data(): Uint8Array {
    return this.#core.cpu.data;
  }

  runUntil(target: number): void {
    const cpu = this.#core.cpu;
    this.#held = false;
    if (this.debug) {
      this.debug.run(cpu, target);
      return;
    }
    while (cpu.cycles < target) {
      avrInstruction(cpu);
      cpu.tick();
    }
  }

  holdReset(target: number): void {
    if (this.#held) {
      this.#core.cpu.cycles = target;
      return;
    }
    this.#held = true;
    // Lo que estaba a medias (un eco, por ejemplo) termina ya: el reloj del chip se para.
    for (const action of [...this.#pending]) action();
    this.#pending.clear();
    this.#core = this.#boot(target);
    for (const [pin, high] of this.#inputs) this.#setPort(pin, high);
    for (const [pin, volts] of this.#analog) this.setAnalog(pin, volts);
    this.#portChanged();
  }

  pinMode(pin: string): PinMode | undefined {
    const p = this.board.pins[pin];
    if (p?.port === undefined || p.bit === undefined || pin === this.board.resetPin) return undefined;
    const port = this.#core.ports[p.port];
    return port ? MODES[port.pinState(p.bit)] : undefined;
  }

  pinLevel(): undefined {
    return undefined;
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

  setInput(pin: string, high: boolean): void {
    if (this.onEdge && this.#inputs.get(pin) !== high) this.onEdge(pin, high, this.cycles);
    this.#inputs.set(pin, high);
    this.#setPort(pin, high);
  }

  #setPort(pin: string, high: boolean): void {
    const p = this.board.pins[pin];
    if (p?.port !== undefined && p.bit !== undefined) this.#core.ports[p.port]?.setPin(p.bit, high);
  }

  watchPin(pin: string, listener: (mode: PinMode, cycles: number) => void): boolean {
    const mode = this.pinMode(pin);
    if (mode === undefined) return false;
    const list = this.#watchers.get(pin) ?? [];
    list.push(listener);
    this.#watchers.set(pin, list);
    this.#lastModes.set(pin, mode);
    return true;
  }

  #portChanged(): void {
    for (const [pin, listeners] of this.#watchers) {
      const mode = this.pinMode(pin);
      if (mode === undefined || mode === this.#lastModes.get(pin)) continue;
      this.#lastModes.set(pin, mode);
      for (const l of listeners) l(mode, this.cycles);
    }
    this.#host.pinsChanged();
  }

  after(cycles: number, action: () => void): void {
    const run = () => {
      if (this.#pending.delete(run)) action();
    };
    this.#pending.add(run);
    this.#core.cpu.addClockEvent(run, Math.max(1, Math.round(cycles)));
  }

  setAnalog(pin: string, volts: number): void {
    const { adc } = this.#core;
    if (pin === this.board.supply?.pin) adc.avcc = volts;
    const ch = this.board.pins[pin]?.adc;
    if (ch === undefined) return;
    adc.channelValues[ch] = volts;
    if (this.board.supply) this.#analog.set(pin, volts);
  }

  readonly #edge: EdgeListener = (pin, high, cycles) => this.onEdge?.(pin, high, cycles);

  #transmit(usart: AVRUSART, byte: number): void {
    const { cpu } = this.#core;
    this.#host.serial(byte);
    const uart = this.board.uart;
    if (!uart) return;
    const bit = this.board.clockHz / usart.baudRate;
    const start = Math.max(cpu.cycles, this.#txFree);
    this.#txFree = start + 10 * bit;
    if (this.onEdge) uartWave(this.#edge, uart.tx, byte, start, bit);
    this.after(this.#txFree - cpu.cycles, () => this.#host.uart(uart.tx, byte));
  }

  #spiByte(cpu: CPU, spi: AVRSPI, byte: number): void {
    const pins = this.board.spi;
    const spcr = cpu.data[spiConfig.SPCR] ?? 0;
    const mode = { cpol: (spcr & 8) !== 0, cpha: (spcr & 4) !== 0, lsbFirst: (spcr & 0x20) !== 0 };
    // Sin nadie escuchando el reloj, lo que llega por MISO es su nivel, o lo mismo que sale si
    // está unido a MOSI (la prueba de bucle habitual).
    let input = 0;
    if (pins) {
      if (this.#host.connected(pins.mosi, pins.miso)) input = byte;
      else if (this.#inputs.get(pins.miso) === true) input = 0xff;
      if (spi.isMaster && this.#watchers.has(pins.sck)) input = this.#spiExchange(pins, byte, mode);
    }
    if (pins && this.onEdge && spi.isMaster) spiWave(this.#edge, pins, byte, input, cpu.cycles, spi.clockDivider, mode);
    cpu.addClockEvent(() => spi.completeTransfer(input), spi.transferCycles);
  }

  /** El byte recorre los pines de verdad: cada flanco llega a los periféricos que lo escuchan. */
  #spiExchange(pins: NonNullable<BoardSpec['spi']>, byte: number, mode: SpiMode): number {
    const looped = this.#host.connected(pins.mosi, pins.miso);
    const set = (pin: string, high: boolean): void => {
      if (this.#spiLevels.get(pin) === high) return;
      this.#spiLevels.set(pin, high);
      for (const l of this.#watchers.get(pin) ?? []) l(high ? 'high' : 'low', this.cycles);
    };
    const input = exchangeSpi(
      {
        sck: (high) => set(pins.sck, high),
        mosi: (high) => set(pins.mosi, high),
        miso: () => (looped ? this.#spiLevels.get(pins.mosi) : this.#inputs.get(pins.miso)) === true,
      },
      byte,
      mode,
    );
    this.#spiLevels.clear();
    return input;
  }

  writeSerial(bytes: Iterable<number>): void {
    for (const b of bytes) this.#rx.push(b & 0xff);
    this.#feed();
  }

  receiveUart(pin: string, byte: number): void {
    if (pin === this.board.uart?.rx) this.writeSerial([byte]);
  }

  #feed(): void {
    const { usart, cpu } = this.#core;
    // Un byte cada vez: la USART marca «ocupada» hasta que el programa lo lee del todo.
    if (!usart || this.#rx.length === 0 || usart.rxBusy || !usart.rxEnable) return;
    const next = this.#rx[0];
    if (next === undefined || !usart.writeByte(next)) return;
    this.#rx.shift();
    if (this.onEdge && this.board.uart) uartWave(this.#edge, this.board.uart.rx, next, cpu.cycles, this.board.clockHz / usart.baudRate);
  }

  pump(): void {
    this.#feed();
  }
}

/**
 * Maestro I2C del ATmega328P (TWI): lleva cada operación a los dispositivos del circuito y la
 * completa cuando terminaría en el bus, a la velocidad que fijó el programa.
 */
class TwiMaster implements TWIEventHandler {
  readonly #cpu: CPU;
  readonly #twi: AVRTWI;
  readonly #clockHz: number;
  readonly #wave: I2cWave;
  readonly #devices: () => readonly I2cDevice[];
  #current: I2cDevice | null = null;

  constructor(cpu: CPU, twi: AVRTWI, clockHz: number, wave: I2cWave, devices: () => readonly I2cDevice[]) {
    this.#cpu = cpu;
    this.#twi = twi;
    this.#clockHz = clockHz;
    this.#wave = wave;
    this.#devices = devices;
  }

  get #bit(): number {
    return this.#clockHz / this.#twi.sclFrequency;
  }

  #at(cycles: number, done: () => void): void {
    this.#cpu.addClockEvent(done, Math.round(cycles - this.#cpu.cycles));
  }

  start(): void {
    this.#at(this.#wave.start(this.#cpu.cycles, this.#bit), () => this.#twi.completeStart());
  }

  stop(): void {
    this.#current?.end();
    this.#current = null;
    this.#at(this.#wave.stop(this.#cpu.cycles, this.#bit), () => this.#twi.completeStop());
  }

  connectToSlave(addr: number, write: boolean): void {
    this.#current?.end();
    this.#current = this.#devices().find((d) => d.address === addr && d.powered()) ?? null;
    this.#current?.begin(write);
    const ack = this.#current !== null;
    this.#byte((addr << 1) | (write ? 0 : 1), ack, () => this.#twi.completeConnect(ack));
  }

  writeByte(value: number): void {
    const ack = this.#current?.write(value) ?? false;
    this.#byte(value, ack, () => this.#twi.completeWrite(ack));
  }

  readByte(ack: boolean): void {
    const value = this.#current?.read() ?? 0xff;
    this.#byte(value, ack, () => this.#twi.completeRead(value));
  }

  #byte(value: number, ack: boolean, done: () => void): void {
    this.#at(this.#wave.byte(value, ack, this.#cpu.cycles, this.#bit), done);
  }
}
