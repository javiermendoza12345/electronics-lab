import type { Chip } from '../chip.js';

/** Flancos de un pin: instante (s) y nivel que toma, en paralelo. */
export interface PinEdges {
  readonly times: readonly number[];
  readonly levels: readonly number[];
}

export interface LogicEdges {
  readonly pins: Readonly<Record<string, PinEdges>>;
  /** Se perdieron flancos porque llegaban más de los que se pueden guardar. */
  readonly overflow: boolean;
}

/** Flancos que se guardan, como mucho, entre dos lecturas. */
const MAX_EDGES = 100_000;

/**
 * Registro de los niveles de todos los pines de una placa, en el ciclo exacto en que cambian.
 * Los flancos de un mismo pin pueden llegar desordenados: el emulador anuncia de golpe los de
 * un byte entero de un bus por hardware.
 */
export class LogicCapture {
  readonly #chip: Chip;
  readonly #times = new Map<string, number[]>();
  readonly #levels = new Map<string, number[]>();
  readonly #inputs = new Map<string, boolean>();
  #active = true;
  #count = 0;
  #overflow = false;

  constructor(chip: Chip) {
    this.#chip = chip;
    for (const pin of Object.keys(chip.board.pins)) {
      const mode = chip.pinMode(pin);
      if (mode === undefined) continue;
      this.#add(pin, mode === 'high' || mode === 'pullup', chip.cycles);
      chip.watchPin(pin, (m, cycles) => {
        if (!this.#active || chip.exchanging) return;
        const level = m === 'high' || (m !== 'low' && (this.#inputs.get(pin) ?? m === 'pullup'));
        this.#add(pin, level, cycles);
      });
    }
    chip.onEdge = (pin, high, cycles) => {
      if (chip.exchanging) return;
      this.#inputs.set(pin, high);
      this.#add(pin, high, cycles);
    };
  }

  #add(pin: string, high: boolean, cycles: number): void {
    if (this.#count >= MAX_EDGES) {
      this.#overflow = true;
      return;
    }
    let times = this.#times.get(pin);
    let levels = this.#levels.get(pin);
    if (!times || !levels) {
      this.#times.set(pin, (times = []));
      this.#levels.set(pin, (levels = []));
    }
    times.push(cycles / this.#chip.board.clockHz);
    levels.push(high ? 1 : 0);
    this.#count++;
  }

  take(): LogicEdges {
    const pins: Record<string, PinEdges> = {};
    for (const [pin, times] of this.#times) pins[pin] = { times, levels: this.#levels.get(pin) ?? [] };
    const overflow = this.#overflow;
    this.#times.clear();
    this.#levels.clear();
    this.#count = 0;
    this.#overflow = false;
    return { pins, overflow };
  }

  stop(): void {
    this.#active = false;
    this.#chip.onEdge = null;
  }
}
