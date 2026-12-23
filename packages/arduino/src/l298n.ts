import { L298_ON_OHMS, type PeripheralBinding, type PinDrive } from '@elab/analog';
import type { BridgeState, DeviceState, Peripheral, PeripheralHost } from './peripherals.js';
import type { PinLink } from './signals.js';

/** Tensión en la que cambian las entradas (compatibles con TTL). */
const THRESHOLD = 1.8;
/** La lógica necesita 4,5 V, del regulador de la placa (con al menos 6,5 V en VS) o de fuera. */
const LOGIC_MIN_VOLTS = 4.5;
const REGULATOR_MIN_VOLTS = 6.5;
/** Por debajo, los transistores de salida no llegan a conducir. */
const MIN_VS = 4.8;
/** Fuga de un transistor cortado: fija la tensión de una salida suelta. */
const OPEN_OHMS = 100_000;
const RELEASED: PinDrive = { g: 0, v: 0 };
const INPUTS = ['ENA', 'IN1', 'IN2', 'ENB', 'IN3', 'IN4'] as const;

/** Módulo L298N: abre y cierra los transistores de sus dos puentes H según IN1–IN4, ENA y ENB. */
export class L298n implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  readonly #links: ReadonlyMap<string, PinLink | undefined>;
  /** Resto del reparto en el tiempo de una entrada con PWM rápido, del que solo se conoce la media. */
  readonly #carry = new Map<string, number>();
  /** Nivel de cada salida: a VS, a masa o suelta. */
  readonly #outputs: (boolean | null)[] = [null, null, null, null];
  #bridges: readonly BridgeState[] = ['off', 'off'];
  #regulating = false;
  /** Cuándo condujo por última vez cada puente. */
  readonly #enabledAt = new Map<string, number>();

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    this.#links = new Map(INPUTS.map((pin) => [pin, host.link(pin)]));
    host.drive('5V', RELEASED);
  }

  #volts(pin: string): number {
    return this.#host.volts(pin) - this.#host.volts('GND');
  }

  #level(pin: string): boolean {
    const link = this.#links.get(pin);
    const average = link?.chip.pinLevel(link.pin);
    if (average !== undefined) {
      // Conduce la fracción del tiempo que marca el PWM, como haría el puente.
      const sum = (this.#carry.get(pin) ?? 0) + average;
      this.#carry.set(pin, sum >= 1 ? sum - 1 : sum);
      return sum >= 1;
    }
    return link?.chip.outputLevel(link.pin) ?? this.#volts(pin) > THRESHOLD;
  }

  #powered(): boolean {
    return this.#volts('VS') >= MIN_VS && this.#volts('5V') >= LOGIC_MIN_VOLTS;
  }

  #put(index: number, level: boolean | null): void {
    if (this.#outputs[index] === level) return;
    this.#outputs[index] = level;
    this.#host.resist(`H${index + 1}`, level === true ? L298_ON_OHMS : OPEN_OHMS);
    this.#host.resist(`L${index + 1}`, level === false ? L298_ON_OHMS : OPEN_OHMS);
  }

  sync(): void {
    const regulating = this.#volts('VS') >= REGULATOR_MIN_VOLTS;
    if (regulating !== this.#regulating) {
      this.#regulating = regulating;
      this.#host.drive('5V', regulating ? { g: 2, v: this.#host.volts('GND') + 5 } : RELEASED);
    }
    const powered = this.#powered();
    this.#bridges = (['A', 'B'] as const).map((bridge, i) => {
      const first = i * 2;
      const enabled = this.#level(`EN${bridge}`) && powered;
      const [a, b] = [this.#level(`IN${first + 1}`), this.#level(`IN${first + 2}`)];
      this.#put(first, enabled ? a : null);
      this.#put(first + 1, enabled ? b : null);
      // Un ENA con PWM pasa parte del tiempo a 0: se muestra lo que hace cuando conduce.
      if (!powered || !this.#active(`EN${bridge}`)) return 'off';
      if (a === b) return 'brake';
      return a ? 'forward' : 'reverse';
    });
  }

  /** ¿Está activado, contando el periodo de un PWM? */
  #active(pin: string): boolean {
    const now = this.#host.now();
    if (this.#outputs[pin === 'ENA' ? 0 : 2] !== null) this.#enabledAt.set(pin, now);
    return now - (this.#enabledAt.get(pin) ?? Number.NEGATIVE_INFINITY) < 5e-3;
  }

  state(): DeviceState {
    return { bridges: this.#bridges, ...(this.#powered() ? {} : { fault: 'no-power' as const }) };
  }
}
