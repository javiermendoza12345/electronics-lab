import type { AnalogCircuit } from '@elab/analog';

/** Sin fuentes alternas en el circuito: se mide como si la red fuera de 60 Hz. */
const DEFAULT_HERTZ = 60;
/** Por debajo solo queda la corriente que se escapa por los aislamientos del modelo: se lee cero. */
const FLOOR = 1e-8;

/**
 * Media y valor eficaz de unas señales por ciclos completos de la fuente más lenta, para que
 * la lectura de un multímetro en alterna o la potencia de un foco no bailen con el instante en
 * que se dibuja cada fotograma. Solo mira las posiciones `indices` de cada lista de valores.
 */
export class MainsMeter {
  readonly #indices: readonly number[];
  readonly #period: number;
  #time = 0;
  #sum: number[];
  #squares: number[];
  readonly #mean: number[];
  readonly #rms: number[];

  constructor(circuit: AnalogCircuit, indices: readonly number[]) {
    this.#indices = indices;
    const hertz = circuit.elements.flatMap((e) => (e.kind === 'V' ? [e.sine?.frequency ?? e.wave?.frequency ?? 0] : [])).filter((f) => f > 0);
    // Más de 0,1 s no se espera nunca, aunque la fuente sea más lenta.
    this.#period = Math.min(0.1, 1 / (hertz.length > 0 ? Math.min(...hertz) : DEFAULT_HERTZ));
    const zeros = (): number[] => indices.map(() => 0);
    [this.#sum, this.#squares, this.#mean, this.#rms] = [zeros(), zeros(), zeros(), zeros()];
  }

  /** Suma `dt` segundos con esos valores. */
  add(dt: number, values: readonly number[]): void {
    if (this.#indices.length === 0) return;
    this.#time += dt;
    this.#indices.forEach((index, i) => {
      const v = values[index] ?? 0;
      this.#sum[i] = (this.#sum[i] ?? 0) + v * dt;
      this.#squares[i] = (this.#squares[i] ?? 0) + v * v * dt;
    });
    if (this.#time < this.#period - 1e-9) return;
    this.#indices.forEach((_index, i) => {
      const mean = (this.#sum[i] ?? 0) / this.#time;
      const rms = Math.sqrt(Math.max(0, (this.#squares[i] ?? 0) / this.#time - mean * mean));
      this.#mean[i] = mean;
      this.#rms[i] = rms < FLOOR ? 0 : rms;
    });
    this.#time = 0;
    this.#sum = this.#sum.map(() => 0);
    this.#squares = this.#squares.map(() => 0);
  }

  /** Valor eficaz de la componente alterna en el último ciclo completo. */
  rms(index: number): number {
    return this.#rms[this.#indices.indexOf(index)] ?? 0;
  }

  /** Valor medio en el último ciclo completo. */
  mean(index: number): number {
    return this.#mean[this.#indices.indexOf(index)] ?? 0;
  }
}
