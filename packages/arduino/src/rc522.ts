import type { PeripheralBinding, PinDrive } from '@elab/analog';
import type { DeviceState, Peripheral, PeripheralHost } from './peripherals.js';

/**
 * Lector RFID RC522 por SPI y tarjetas MIFARE Classic de 1 KB. Se emulan los registros que usan
 * los programas (cola FIFO, órdenes, interrupciones, temporizador y CRC) y la conversación con
 * la tarjeta: petición, anticolisión, selección, autenticación, lectura, escritura y parada.
 * No se emulan el cifrado (se comprueba la clave), los permisos por bloque ni los valores.
 */

const REG = {
  command: 0x01,
  comIrq: 0x04,
  divIrq: 0x05,
  error: 0x06,
  status2: 0x08,
  fifoData: 0x09,
  fifoLevel: 0x0a,
  control: 0x0c,
  bitFraming: 0x0d,
  mode: 0x11,
  txControl: 0x14,
  crcHigh: 0x21,
  crcLow: 0x22,
  timerMode: 0x2a,
  timerPrescaler: 0x2b,
  timerReloadHigh: 0x2c,
  timerReloadLow: 0x2d,
  version: 0x37,
} as const;

const COMMAND = { idle: 0x00, crc: 0x03, transceive: 0x0c, authent: 0x0e, softReset: 0x0f } as const;
const IRQ = { tx: 0x40, rx: 0x20, idle: 0x10, timer: 0x01 } as const;
const CRC_IRQ = 0x04;
const CRYPTO_ON = 0x08;
const START_SEND = 0x80;
/** Un bit a 106 kbit/s. */
const BIT_SECONDS = 9.44e-6;

/** CRC_A de ISO 14443-3, con el byte bajo primero. */
export function crcA(bytes: readonly number[], preset = 0x6363): [number, number] {
  let crc = preset;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >> 1) ^ 0x8408 : crc >> 1;
  }
  return [crc & 0xff, crc >> 8];
}

/** Respuesta de la tarjeta: sus bytes y, si el último no está completo, cuántos bits tiene. */
interface Reply {
  readonly bytes: readonly number[];
  readonly lastBits?: number;
}

const ACK: Reply = { bytes: [0x0a], lastBits: 4 };
const NAK: Reply = { bytes: [0x04], lastBits: 4 };
const withCrc = (bytes: readonly number[]): Reply => ({ bytes: [...bytes, ...crcA(bytes)] });
const same = (a: ArrayLike<number>, b: readonly number[]): boolean => b.length === a.length && b.every((v, i) => v === a[i]);

class MifareCard {
  readonly uid: readonly number[];
  readonly #memory = new Uint8Array(1024);
  #state: 'idle' | 'ready' | 'active' | 'halt' = 'idle';
  /** Sector autenticado, o null. */
  #sector: number | null = null;
  /** Bloque que espera sus 16 bytes. */
  #writing: number | null = null;

  constructor(uid: number) {
    this.uid = [uid >>> 24, (uid >>> 16) & 0xff, (uid >>> 8) & 0xff, uid & 0xff];
    this.#memory.set([...this.uid, this.#bcc(), 0x08, 0x04, 0x00]);
    // De fábrica: las dos claves de cada sector a FF FF FF FF FF FF.
    for (let sector = 0; sector < 16; sector++) {
      this.#memory.set([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x07, 0x80, 0x69, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff], (sector * 4 + 3) * 16);
    }
  }

  #bcc(): number {
    return this.uid.reduce((a, b) => a ^ b, 0);
  }

  /** Se queda sin campo: se apaga. */
  powerOff(): void {
    this.#leave('idle');
  }

  #leave(state: 'idle' | 'halt'): null {
    this.#state = state;
    this.#sector = this.#writing = null;
    return null;
  }

  /** Mensaje del lector, cifrado o no; null si la tarjeta no contesta. */
  receive(bytes: readonly number[], bits: number, encrypted: boolean): Reply | null {
    // Con el cifrado en un solo lado, el otro recibe un mensaje sin sentido.
    if (encrypted !== (this.#sector !== null)) return this.#leave('idle');
    const [command = 0, argument = 0] = bytes;
    if (bits === 7) {
      const wakes = (command === 0x26 && this.#state === 'idle') || (command === 0x52 && (this.#state === 'idle' || this.#state === 'halt'));
      if (!wakes) return this.#state === 'halt' ? null : this.#leave('idle');
      this.#state = 'ready';
      return { bytes: [0x04, 0x00] };
    }
    if (this.#state === 'ready') return this.#select(bytes);
    if (this.#state !== 'active') return null;
    const body = bytes.slice(0, -2);
    if (!same(crcA(body), bytes.slice(-2))) return NAK;
    if (this.#writing !== null) return this.#store(this.#writing, body);
    if (command === 0x50) return this.#leave('halt');
    if (this.#sector === null || argument >> 2 !== this.#sector) return NAK;
    if (command === 0x30) {
      const block = [...this.#memory.subarray(argument * 16, argument * 16 + 16)];
      // La clave A nunca se puede leer.
      return withCrc(argument % 4 === 3 ? block.map((b, i) => (i < 6 ? 0 : b)) : block);
    }
    if (command === 0xa0 && argument !== 0) {
      this.#writing = argument;
      return ACK;
    }
    return NAK;
  }

  #store(block: number, data: readonly number[]): Reply {
    this.#writing = null;
    if (data.length !== 16) return NAK;
    this.#memory.set(data, block * 16);
    return ACK;
  }

  #select(bytes: readonly number[]): Reply | null {
    const uid = [...this.uid, this.#bcc()];
    if (same(bytes, [0x93, 0x20])) return { bytes: uid };
    const request = [0x93, 0x70, ...uid];
    if (!same(bytes, [...request, ...crcA(request)])) return this.#leave('idle');
    this.#state = 'active';
    return withCrc([0x08]);
  }

  /** Autenticación de un sector con la clave A (0x60) o B (0x61). */
  authenticate(command: number, block: number, key: readonly number[], uid: readonly number[]): boolean {
    const trailer = ((block >> 2) * 4 + 3) * 16;
    const start = trailer + (command === 0x61 ? 10 : 0);
    if (this.#state !== 'active' || block > 63 || !same(uid, this.uid) || !same(this.#memory.subarray(start, start + 6), key)) {
      this.#leave('idle');
      return false;
    }
    this.#sector = block >> 2;
    return true;
  }
}

const MIN_VOLTS = 2.5;
/** Por encima, el chip se estropea: su máximo es 3,6 V, y 4 V el límite absoluto. */
const MAX_VOLTS = 4;
const RELEASED: PinDrive = { g: 0, v: 0 };
const SIEMENS = 1 / 50;

export class Rc522 implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  readonly #cards: readonly (MifareCard | null)[];
  #present: number;
  readonly #regs = new Uint8Array(0x40);
  #fifo: number[] = [];
  /** Fin de la orden en curso: las interrupciones y los datos llegan a su hora. */
  #pending: { readonly at: number; readonly finish: () => void } | null = null;
  #supply: 'off' | 'ok' | 'over' = 'off';

  /** Transferencia por SPI: dirección, bits recibidos y byte que sale por MISO. */
  #selected = false;
  #address: number | null = null;
  #bits = 0;
  #input = 0;
  #output = 0;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    this.#cards = [null, new MifareCard(binding.params['card'] ?? 0), new MifareCard(binding.params['tag'] ?? 0)];
    this.#present = binding.params['present'] ?? 0;
    this.#reset();
    host.drive('MISO', RELEASED);
    host.watch('SDA', (high) => (high ? this.#deselect() : this.#select()));
    host.watch('SCK', (high) => this.#clock(high));
    host.watch('RST', (high) => {
      if (!high) this.#reset();
    });
  }

  #card(): MifareCard | null {
    return this.#cards[this.#present] ?? null;
  }

  #reset(): void {
    this.#regs.fill(0);
    this.#regs[REG.command] = 0x20;
    this.#regs[REG.mode] = 0x3f;
    this.#regs[REG.comIrq] = 0x14;
    this.#regs[REG.txControl] = 0x80;
    this.#regs[REG.crcHigh] = this.#regs[REG.crcLow] = 0xff;
    this.#regs[REG.version] = 0x92;
    this.#fifo = [];
    this.#pending = null;
    this.#card()?.powerOff();
  }

  // ───────────────────────── SPI ─────────────────────────

  #select(): void {
    if (this.#supply !== 'ok' || !this.#host.level('RST')) return;
    this.#selected = true;
    this.#address = null;
    this.#bits = this.#input = this.#output = 0;
    this.#shiftOut();
  }

  #deselect(): void {
    this.#selected = false;
    this.#host.drive('MISO', RELEASED);
    this.#host.output('MISO', null);
  }

  #shiftOut(): void {
    const high = ((this.#output >> (7 - this.#bits)) & 1) === 1;
    this.#host.drive('MISO', { g: SIEMENS, v: high ? this.#host.volts('VCC') : this.#host.volts('GND') });
    this.#host.output('MISO', high);
  }

  /** Modo 0: se lee MOSI al subir el reloj y se cambia MISO al bajar. */
  #clock(high: boolean): void {
    if (!this.#selected) return;
    if (!high) {
      this.#shiftOut();
      return;
    }
    this.#input = ((this.#input << 1) | Number(this.#host.level('MOSI'))) & 0xff;
    this.#bits = (this.#bits + 1) % 8;
    if (this.#bits === 0) this.#byte(this.#input);
  }

  #byte(value: number): void {
    this.#output = 0;
    if (this.#address !== null && !(this.#address & 0x80)) {
      this.#write((this.#address >> 1) & 0x3f, value);
      return;
    }
    // En una lectura, cada byte es la dirección del siguiente registro; un 0 la termina.
    this.#address = this.#address === null ? value : value | 0x80;
    if (value & 0x80) this.#output = this.#read((value >> 1) & 0x3f);
  }

  // ───────────────────────── Registros ─────────────────────────

  #settle(): void {
    const p = this.#pending;
    if (!p || this.#host.now() < p.at) return;
    this.#pending = null;
    p.finish();
  }

  #set(reg: number, bits: number): void {
    this.#regs[reg] = (this.#regs[reg] ?? 0) | bits;
  }

  #read(reg: number): number {
    this.#settle();
    if (reg === REG.fifoData) return this.#fifo.shift() ?? 0;
    if (reg === REG.fifoLevel) return this.#fifo.length;
    return this.#regs[reg] ?? 0;
  }

  #write(reg: number, value: number): void {
    this.#settle();
    switch (reg) {
      case REG.command:
        this.#command(value & 0x0f);
        break;
      case REG.comIrq:
      case REG.divIrq: {
        // El bit alto dice si los bits marcados se ponen o se borran.
        const old = this.#regs[reg] ?? 0;
        this.#regs[reg] = value & 0x80 ? old | (value & 0x7f) : old & ~value;
        break;
      }
      case REG.fifoData:
        if (this.#fifo.length < 64) this.#fifo.push(value);
        break;
      case REG.fifoLevel:
        if (value & 0x80) this.#fifo = [];
        break;
      case REG.bitFraming:
        this.#regs[reg] = value & 0x7f;
        if (value & START_SEND && this.#regs[REG.command] === COMMAND.transceive) this.#transceive(value & 7);
        break;
      case REG.status2:
        // El programa puede apagar el cifrado, pero solo la autenticación lo enciende.
        this.#regs[reg] = value & (0xf7 | (this.#regs[reg] ?? 0));
        break;
      case REG.txControl:
        this.#regs[reg] = value;
        if (!this.#antenna()) this.#card()?.powerOff();
        break;
      case REG.version:
      case REG.error:
      case REG.crcHigh:
      case REG.crcLow:
        break;
      default:
        this.#regs[reg] = value;
    }
  }

  #antenna(): boolean {
    return ((this.#regs[REG.txControl] ?? 0) & 3) === 3;
  }

  #command(command: number): void {
    this.#regs[REG.command] = command;
    this.#pending = null;
    switch (command) {
      case COMMAND.softReset:
        this.#reset();
        break;
      case COMMAND.crc: {
        const preset = [0x0000, 0x6363, 0xa671, 0xffff][(this.#regs[REG.mode] ?? 0) & 3];
        const [low, high] = crcA(this.#fifo.splice(0), preset);
        this.#regs[REG.crcLow] = low;
        this.#regs[REG.crcHigh] = high;
        this.#set(REG.divIrq, CRC_IRQ);
        break;
      }
      case COMMAND.authent:
        this.#authenticate();
        break;
      default:
    }
  }

  #after(seconds: number, finish: () => void): void {
    this.#pending = { at: this.#host.now() + seconds, finish };
  }

  /** Nadie contesta: el temporizador, si el programa lo dejó en automático, avisa al agotarse. */
  #timeout(sent: number): void {
    const r = (reg: number): number => this.#regs[reg] ?? 0;
    if (!(r(REG.timerMode) & 0x80)) return;
    const prescaler = ((r(REG.timerMode) & 0x0f) << 8) | r(REG.timerPrescaler);
    const reload = (r(REG.timerReloadHigh) << 8) | r(REG.timerReloadLow);
    this.#after(sent + ((2 * prescaler + 1) * (reload + 1)) / 13.56e6, () => this.#set(REG.comIrq, IRQ.timer));
  }

  #transceive(lastBits: number): void {
    const bytes = this.#fifo.splice(0);
    this.#regs[REG.error] = 0;
    const sent = bytes.length * 9 * BIT_SECONDS;
    const encrypted = ((this.#regs[REG.status2] ?? 0) & CRYPTO_ON) !== 0;
    this.#set(REG.comIrq, IRQ.tx);
    const reply = this.#antenna() ? this.#card()?.receive(bytes, lastBits, encrypted) : null;
    if (!reply) {
      this.#timeout(sent);
      return;
    }
    this.#after(sent + reply.bytes.length * 9 * BIT_SECONDS + 90e-6, () => {
      this.#fifo.push(...reply.bytes);
      this.#regs[REG.control] = ((this.#regs[REG.control] ?? 0) & 0xf8) | (reply.lastBits ?? 0);
      this.#set(REG.comIrq, IRQ.rx);
    });
  }

  #authenticate(): void {
    const [command = 0, block = 0, ...rest] = this.#fifo.splice(0);
    const ok = this.#antenna() && this.#card()?.authenticate(command, block, rest.slice(0, 6), rest.slice(6, 10));
    if (!ok) {
      this.#timeout(1e-3);
      return;
    }
    this.#after(1e-3, () => {
      this.#set(REG.status2, CRYPTO_ON);
      this.#set(REG.comIrq, IRQ.idle);
      this.#regs[REG.command] = COMMAND.idle;
    });
  }

  // ───────────────────────── Circuito ─────────────────────────

  sync(): void {
    const volts = this.#host.volts('VCC') - this.#host.volts('GND');
    let supply: 'off' | 'ok' | 'over' = 'ok';
    if (volts < MIN_VOLTS) supply = 'off';
    else if (volts > MAX_VOLTS) supply = 'over';
    if (supply === this.#supply) return;
    this.#supply = supply;
    this.#reset();
    if (supply !== 'ok') this.#deselect();
  }

  /** Acerca la tarjeta (1), el llavero (2) o nada (0). La que se aparta se apaga. */
  setValue(_part: string | undefined, value: number): void {
    const next = Math.round(value);
    if (next === this.#present) return;
    this.#card()?.powerOff();
    this.#present = next;
    this.#card()?.powerOff();
  }

  state(): DeviceState {
    const card = this.#present;
    if (this.#supply === 'off') return { card, fault: 'no-power' };
    return this.#supply === 'over' ? { card, fault: 'overvoltage' } : { card };
  }
}
