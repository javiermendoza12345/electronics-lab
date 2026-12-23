import type { Chip } from './chip.js';

/**
 * Señales digitales entre las placas y los periféricos, con el orden exacto en que cambian.
 * El circuito analógico se resuelve cada cierto intervalo (20 µs), demasiado tarde para un
 * reloj de SPI: quien necesita cada flanco lo escucha aquí. Una red que no conduce ninguna
 * placa ni ningún periférico (un pulsador, un 555) se lee de su tensión en cada intervalo.
 */

export interface PinLink {
  readonly chip: Chip;
  readonly pin: string;
}

type Listener = (level: boolean) => void;

interface Signal {
  readonly link: PinLink | undefined;
  readonly listeners: Listener[];
  /** Nivel según la tensión, para cuando nadie conduce la red. */
  read: () => boolean;
  level: boolean;
}

interface Output {
  level: boolean;
  /** Nivel antes del último cambio y flanco durante el que ocurrió. */
  previous: boolean;
  edge: number;
}

export class SignalNets {
  readonly #link: (net: string) => PinLink | undefined;
  readonly #setInput: (link: PinLink, level: boolean) => void;
  readonly #signals = new Map<string, Signal>();
  readonly #outputs = new Map<string, Output>();
  readonly #changed: string[] = [];
  /** Cuenta los flancos repartidos; cada uno es un instante distinto. */
  #edge = 0;
  #busy = false;

  constructor(link: (net: string) => PinLink | undefined, setInput: (link: PinLink, level: boolean) => void) {
    this.#link = link;
    this.#setInput = setInput;
  }

  /** Avisa de cada cambio de nivel de una red. `read` da su nivel a partir de la tensión. */
  watch(net: string, read: () => boolean, listener: Listener): void {
    const known = this.#signals.get(net);
    if (known) {
      known.listeners.push(listener);
      return;
    }
    const link = this.#link(net);
    const signal: Signal = { link, listeners: [listener], read, level: link?.chip.outputLevel(link.pin) ?? false };
    this.#signals.set(net, signal);
    link?.chip.watchPin(link.pin, (mode) => {
      if (mode === 'high' || mode === 'low') this.#dispatch(net, mode === 'high');
    });
  }

  /** Nivel de una red: el que le da una placa o un periférico o, si no, el de su tensión. */
  level(net: string, read: () => boolean): boolean {
    const link = this.#signals.get(net)?.link ?? this.#link(net);
    const driven = link?.chip.outputLevel(link.pin);
    if (driven !== undefined) return driven;
    const out = this.#outputs.get(net);
    if (!out) return read();
    // Durante un flanco, lo que cambia por él aún no ha llegado a los demás (el retardo del
    // chip): así funcionan los registros en cadena que comparten reloj.
    return this.#busy && out.edge === this.#edge ? out.previous : out.level;
  }

  /** Un periférico pone un nivel en una red. */
  output(net: string, level: boolean): void {
    const out = this.#outputs.get(net);
    if (!out) this.#outputs.set(net, { level, previous: false, edge: this.#edge });
    else if (out.level === level) return;
    else {
      if (out.edge !== this.#edge) out.previous = out.level;
      out.level = level;
      out.edge = this.#edge;
    }
    const link = this.#signals.get(net)?.link ?? this.#link(net);
    if (link) this.#setInput(link, level);
    this.#changed.push(net);
    if (!this.#busy) this.#flush();
  }

  /** Un periférico deja de conducir una red. */
  release(net: string): void {
    this.#outputs.delete(net);
  }

  /** Tras cada intervalo: redes que nadie conduce y cambiaron de tensión. */
  poll(): void {
    for (const [net, s] of this.#signals) {
      if (this.#outputs.has(net) || (s.link && s.link.chip.outputLevel(s.link.pin) !== undefined)) continue;
      this.#dispatch(net, s.read());
    }
  }

  #dispatch(net: string, level: boolean): void {
    const signal = this.#signals.get(net);
    if (!signal || signal.level === level) return;
    signal.level = level;
    this.#edge++;
    this.#busy = true;
    for (const l of signal.listeners) l(level);
    this.#busy = false;
    this.#flush();
  }

  #flush(): void {
    for (let net = this.#changed.shift(); net !== undefined; net = this.#changed.shift()) {
      const out = this.#outputs.get(net);
      if (out) this.#dispatch(net, out.level);
    }
  }
}
