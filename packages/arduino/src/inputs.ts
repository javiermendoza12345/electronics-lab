import type { PeripheralBinding, PinDrive } from '@elab/analog';
import type { DeviceState, Peripheral, PeripheralHost } from './peripherals.js';
import type { PinLink } from './signals.js';

/** Encoder rotativo, teclado matricial y registro de desplazamiento 74HC595. */

// ───────────────────────── Encoder rotativo ─────────────────────────

/** Lo que tarda cada una de las cuatro fases de un paso al girar el eje a mano. */
const ENCODER_PHASE_SECONDS = 1.5e-3;
/** Contactos cerrados (CLK, DT) en cada fase de un paso a la derecha. En reposo, los dos abiertos. */
const ENCODER_PHASES = [
  [false, false],
  [true, false],
  [true, true],
  [false, true],
] as const;
/** El elemento conductor gobierna un contacto a masa: con 5 V se cierra. */
const CLOSED: PinDrive = { g: 1, v: 5 };
const OPEN: PinDrive = { g: 1, v: 0 };

/** KY-040: 20 pasos por vuelta y un ciclo completo de los dos contactos en cada paso. */
export class Encoder implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  /** Posición del eje y la que se le ha pedido, en cuartos de paso. */
  #position = 0;
  #target = 0;
  #moved = Number.NEGATIVE_INFINITY;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    this.#apply();
  }

  #apply(): void {
    const [clk, dt] = ENCODER_PHASES[((this.#position % 4) + 4) % 4] ?? [false, false];
    this.#host.drive('CLK', clk ? CLOSED : OPEN);
    this.#host.drive('DT', dt ? CLOSED : OPEN);
  }

  sync(): void {
    if (this.#position === this.#target || this.#host.now() - this.#moved < ENCODER_PHASE_SECONDS) return;
    this.#moved = this.#host.now();
    this.#position += Math.sign(this.#target - this.#position);
    this.#apply();
  }

  /** `value` son los pasos girados desde el principio; negativos, a la izquierda. */
  setValue(_part: string | undefined, value: number): void {
    this.#target = Math.round(value) * 4;
  }

  state(): DeviceState {
    return { turns: this.#position / 4 };
  }
}

// ───────────────────────── Teclado matricial ─────────────────────────

const KEYPAD_PINS = ['F1', 'F2', 'F3', 'F4', 'C1', 'C2', 'C3', 'C4'];

/**
 * Teclado 4×4. Los contactos son resistencias del circuito, pero un programa activa una
 * columna y lee las filas en unos pocos microsegundos: el nivel pasa de un pin a otro por las
 * teclas pulsadas en el mismo instante en que el programa cambia la columna.
 */
export class Keypad implements Peripheral {
  readonly componentId: string;
  readonly #links: ReadonlyMap<string, PinLink>;
  readonly #host: PeripheralHost;
  readonly #closed = new Set<string>();

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    this.#links = new Map(
      KEYPAD_PINS.flatMap((pin) => {
        const link = host.link(pin);
        return link ? [[pin, link] as const] : [];
      }),
    );
    for (const { chip, pin } of this.#links.values()) chip.watchPin(pin, () => this.#propagate());
  }

  setClosed(part: string, closed: boolean): void {
    if (closed) this.#closed.add(part);
    else this.#closed.delete(part);
    this.#propagate();
  }

  /** Grupos de filas y columnas unidas por las teclas pulsadas. */
  #groups(): Set<Set<string>> {
    const group = new Map<string, Set<string>>();
    for (const key of this.#closed) {
      const [row, col] = key.split('-');
      const joined = new Set([`F${row}`, `C${col}`].flatMap((pin) => [pin, ...(group.get(pin) ?? [])]));
      for (const pin of joined) group.set(pin, joined);
    }
    return new Set(group.values());
  }

  #propagate(): void {
    if (this.#closed.size === 0) return;
    for (const group of this.#groups()) {
      const links = [...group].flatMap((pin) => this.#links.get(pin) ?? []);
      const modes = links.map((l) => l.chip.pinMode(l.pin));
      const level = ['low', 'high', 'pullup', 'pulldown'].find((m) => modes.some((mode) => mode === m));
      // Sin nadie que fije el nivel desde la placa, decide el circuito (resistencias externas).
      if (level === undefined) continue;
      links.forEach((link, i) => {
        if (modes[i] !== 'low' && modes[i] !== 'high') this.#host.setInput(link, level === 'high' || level === 'pullup');
      });
    }
  }

  state(): DeviceState {
    return {};
  }
}

// ───────────────────────── 74HC595 ─────────────────────────

const PARALLEL = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'] as const;
/** Alimentación mínima (hoja de datos: de 2 a 6 V). */
const HC595_MIN_VOLTS = 2;
/** Resistencia de salida: unos 0,25 V de caída a 6 mA. */
const HC595_SIEMENS = 1 / 42;
const RELEASED: PinDrive = { g: 0, v: 0 };

/** Registro de desplazamiento de 8 bits con registro de salida y salidas de tres estados. */
export class ShiftRegister implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  /** QA es el bit 0: el último que entró. */
  #shift = 0;
  #stored = 0;
  #vcc = 0;
  /** Lo que hay puesto en cada salida (null, sin conducir), para tocar solo las que cambian. */
  readonly #driven = new Map<string, boolean | null>();

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    // RCLK antes que SRCLK: con los dos relojes unidos, la salida va un pulso por detrás.
    host.watch('RCLK', (high) => {
      if (!high || !this.#powered()) return;
      this.#stored = this.#shift;
      this.#apply();
    });
    host.watch('SRCLK', (high) => {
      if (!high || !this.#powered() || !host.level('SRCLR')) return;
      this.#shift = ((this.#shift << 1) | Number(host.level('SER'))) & 0xff;
      this.#apply();
    });
    host.watch('SRCLR', (high) => {
      if (high || !this.#powered()) return;
      this.#shift = 0;
      this.#apply();
    });
    host.watch('OE', () => this.#apply());
  }

  #powered(): boolean {
    return this.#vcc >= HC595_MIN_VOLTS;
  }

  #put(pin: string, level: boolean | null): void {
    if (this.#driven.get(pin) === level) return;
    this.#driven.set(pin, level);
    const gnd = this.#host.volts('GND');
    this.#host.drive(pin, level === null ? RELEASED : { g: HC595_SIEMENS, v: level ? gnd + this.#vcc : gnd });
    this.#host.output(pin, level);
  }

  #apply(): void {
    const powered = this.#powered();
    const enabled = powered && !this.#host.level('OE');
    PARALLEL.forEach((pin, i) => this.#put(pin, enabled ? ((this.#stored >> i) & 1) === 1 : null));
    this.#put('QHS', powered ? (this.#shift & 0x80) !== 0 : null);
  }

  sync(): void {
    const vcc = this.#host.volts('VCC') - this.#host.volts('GND');
    if (Math.abs(vcc - this.#vcc) < 0.05) return;
    this.#vcc = vcc;
    if (!this.#powered()) this.#shift = this.#stored = 0;
    this.#driven.clear();
    this.#apply();
  }

  state(): DeviceState {
    return { outputs: PARALLEL.map((_, i) => ((this.#stored >> i) & 1) === 1), ...(this.#powered() ? {} : { fault: 'no-power' as const }) };
  }
}
