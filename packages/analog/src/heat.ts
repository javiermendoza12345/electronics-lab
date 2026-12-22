import type { AnalogCircuit, AnalogResult, BjtModel, DiodeModel, Element, MosModel } from './ir.js';
import { VT } from './models.js';
import { dissipatedPower, thermalReading, type PackageThermal } from './thermal.js';

/**
 * Realimentación térmica: la pieza que se calienta cambia sus parámetros eléctricos, y con
 * ellos la potencia que disipa. Se busca el equilibrio repitiendo la simulación con las
 * piezas a la temperatura que dio la anterior.
 *
 * Los modelos calientes se expresan con los mismos parámetros que los fríos (IS, N, BF, KP…)
 * y no con la opción TEMP de ngspice: así ngspice, el solver MNA y el cálculo de la potencia
 * resuelven exactamente las mismas ecuaciones.
 */

/** Temperatura a la que están dados los modelos del catálogo (°C), la TNOM de ngspice. */
export const NOMINAL_TEMPERATURE = 27;
/** Un regulador se protege al llegar aquí (°C): 7805 y LM317, valor típico. */
export const SHUTDOWN_TEMPERATURE = 150;

/** Fuera de este margen los modelos no significan nada (°C). */
const MIN_TEMPERATURE = -55;
export const MAX_TEMPERATURE = 250;
const KELVIN = 273.15;
const NOMINAL_KELVIN = NOMINAL_TEMPERATURE + KELVIN;

/** Ancho de banda del silicio (eV) y exponente de la corriente de saturación, los de SPICE. */
const SILICON_GAP = 1.11;
const IS_EXPONENT = 3;
/** Exponentes de la ganancia de un bipolar (XTB) y de la movilidad de un MOSFET. */
const GAIN_EXPONENT = 1.5;
const MOBILITY_EXPONENT = -1.5;
/** Lo que baja la tensión umbral de un MOSFET por cada grado (V/°C). */
const THRESHOLD_DRIFT = 3e-3;
/** Corriente a la que se ajusta el diodo parásito de un MOSFET caliente (A). */
const BODY_DIODE_CURRENT = 0.1;

const clampTemperature = (t: number): number => Math.min(MAX_TEMPERATURE, Math.max(MIN_TEMPERATURE, t));
const ratioOf = (t: number): number => (t + KELVIN) / NOMINAL_KELVIN;

/** Corriente de saturación a otra temperatura (la ecuación de SPICE). */
function saturation(is: number, n: number, gap: number, r: number): number {
  return is * Math.pow(r, IS_EXPONENT / n) * Math.exp((gap * (r - 1)) / (n * VT * r));
}

/** Nombre SPICE del modelo a esa temperatura: dos piezas iguales pueden estar a temperaturas distintas. */
const hotName = (name: string, t: number): string => `${name}_T${Math.round((t + KELVIN) * 100)}`;

export function diodeAt(m: DiodeModel, t: number): DiodeModel {
  if (m.tempStable) return m;
  const r = ratioOf(t);
  return { ...m, name: hotName(m.name, t), is: saturation(m.is, m.n, m.gap ?? SILICON_GAP, r), n: m.n * r };
}

export function bjtAt(m: BjtModel, t: number): BjtModel {
  const r = ratioOf(t);
  const gain = Math.pow(r, GAIN_EXPONENT);
  return { ...m, name: hotName(m.name, t), is: saturation(m.is, 1, SILICON_GAP, r), bf: m.bf * gain, br: m.br * gain, nf: (m.nf ?? 1) * r };
}

export function mosAt(m: MosModel, t: number): MosModel {
  const r = ratioOf(t);
  const drift = THRESHOLD_DRIFT * (t - NOMINAL_TEMPERATURE);
  // El MOSFET de nivel 1 no deja cambiar el coeficiente de emisión de su diodo: se ajusta IS
  // para que su caída a BODY_DIODE_CURRENT sea la de la unión caliente.
  const forward = VT * r * Math.log(BODY_DIODE_CURRENT / saturation(m.is, 1, SILICON_GAP, r));
  return {
    ...m,
    name: hotName(m.name, t),
    kp: m.kp * Math.pow(r, MOBILITY_EXPONENT),
    vto: m.polarity === 'nmos' ? m.vto - drift : m.vto + drift,
    is: BODY_DIODE_CURRENT / Math.exp(forward / VT),
  };
}

/**
 * El circuito con cada pieza a su temperatura (°C, por id de componente; las que faltan
 * siguen a 27 °C) y la referencia de cada regulador multiplicada por su nivel.
 */
export function heatedCircuit(circuit: AnalogCircuit, temperatures: ReadonlyMap<string, number>, levels: ReadonlyMap<string, number> = new Map()): AnalogCircuit {
  const heat = (e: Element): Element => {
    const level = levels.get(e.componentId) ?? 1;
    if (e.kind === 'V' && e.reference && level !== 1) return { ...e, dc: e.dc * level };
    const t = temperatures.get(e.componentId);
    if (t === undefined || t === NOMINAL_TEMPERATURE) return e;
    if (e.kind === 'D') return { ...e, model: diodeAt(e.model, t) };
    if (e.kind === 'Q') return { ...e, model: bjtAt(e.model, t) };
    if (e.kind === 'M') return { ...e, model: mosAt(e.model, t) };
    if (e.kind === 'V' && e.tempco) return { ...e, dc: e.dc + e.tempco * (t - NOMINAL_TEMPERATURE) };
    return e;
  };
  return { ...circuit, elements: circuit.elements.map(heat) };
}

/** Pieza con datos térmicos y el disipador que lleva (°C/W, 0 = ninguno). */
export interface ThermalPart {
  readonly package: PackageThermal;
  readonly heatsink: number;
}

export interface HeatOutcome {
  /** Temperatura con la que se simuló cada pieza (°C); vacío si ninguna se aparta de 27 °C. */
  readonly temperatures: ReadonlyMap<string, number>;
  /** Lo que se calentaría cada pieza si el calor no la cambiara (°C). */
  readonly cold: ReadonlyMap<string, number>;
  /** Reguladores que se protegen: qué parte de su tensión dan de media y qué disiparían sin protegerse. */
  readonly throttled: ReadonlyMap<string, { readonly level: number; readonly fullWatts: number }>;
  /** false si se dejó de buscar el equilibrio antes de encontrarlo. */
  readonly settled: boolean;
}

export interface HeatOptions {
  readonly ambient: number;
  /** Piezas con datos térmicos; las demás están a la temperatura del aire. */
  readonly parts: ReadonlyMap<string, ThermalPart>;
  /** Equilibrio de un circuito parecido, para empezar cerca (barrido, Monte Carlo). */
  readonly start?: HeatOutcome;
}

/** Si nada se aparta más de esto de 27 °C (°C), no hace falta repetir la simulación. */
const NEGLIGIBLE = 5;
/** El equilibrio se da por bueno con este error (°C). */
const SETTLED = 0.5;
const MAX_RUNS = 30;
/** Precisión con la que se busca el nivel de un regulador que se protege. */
const LEVEL_STEP = 2e-3;

/** Temperatura de una pieza y la que dio, en la vuelta anterior: de ahí sale la pendiente. */
interface Track {
  readonly at: number;
  readonly gives: number;
}

/**
 * Próxima temperatura que probar: la secante de T = f(T). Si la pendiente llega a 1, la
 * pieza se embala (cada grado trae más de un grado) y se la deja subir.
 */
function nextTemperature(now: Track, before: Track | undefined): number {
  const step = now.gives - now.at;
  if (!before || Math.abs(now.at - before.at) < 1e-6) return clampTemperature(now.at + step);
  const slope = (now.gives - before.gives) / (now.at - before.at);
  const gain = slope < 0.9 ? 1 / (1 - slope) : 2;
  return clampTemperature(now.at + gain * step);
}

/** Protección térmica de un regulador: busca el nivel de salida con el que deja de calentarse. */
class Limiter {
  level = 1;
  #lo = 0;
  #hi = 1;
  /** Ni apagado se enfría: la corriente la impone la carga. */
  #useless = false;

  /** Ajusta el nivel según la temperatura que dio; true si ya no hay que cambiarlo. */
  update(junction: number): boolean {
    if (this.#useless) return true;
    const over = junction - SHUTDOWN_TEMPERATURE;
    if (this.level === 1 && over <= 0) return true;
    if (this.level === 1) {
      this.level = 0;
      return false;
    }
    if (this.level === 0 && over > 0) {
      this.giveUp();
      return false;
    }
    if (Math.abs(over) < 1 || this.#hi - this.#lo < LEVEL_STEP) return true;
    if (over > 0) this.#hi = this.level;
    else this.#lo = this.level;
    this.level = (this.#lo + this.#hi) / 2;
    return false;
  }

  giveUp(): void {
    this.#useless = true;
    this.level = 1;
  }
}

/** Temperatura y nivel con los que se simula cada pieza, corregidos tras cada simulación. */
class Search {
  readonly #limiters: ReadonlyMap<string, Limiter>;
  readonly #before = new Map<string, Track>();
  temperatures: Map<string, number>;

  constructor(start: ReadonlyMap<string, number>, regulators: readonly string[]) {
    this.temperatures = new Map(start);
    this.#limiters = new Map(regulators.map((id) => [id, new Limiter()]));
  }

  get levels(): Map<string, number> {
    return new Map([...this.#limiters].map(([id, l]) => [id, l.level]));
  }

  /** Corrige las temperaturas con las que dio la última simulación; true si ya coincidían. */
  update(junctions: ReadonlyMap<string, number>): boolean {
    let settled = true;
    const next = new Map<string, number>();
    for (const [id, gives] of junctions) {
      const now: Track = { at: this.temperatures.get(id) ?? NOMINAL_TEMPERATURE, gives };
      const limiter = this.#limiters.get(id);
      const steady = limiter?.update(gives) ?? true;
      const target = clampTemperature(limiter ? Math.min(gives, SHUTDOWN_TEMPERATURE) : gives);
      if (!steady || Math.abs(target - now.at) > SETTLED) settled = false;
      next.set(id, limiter ? target : nextTemperature(now, this.#before.get(id)));
      this.#before.set(id, now);
    }
    if (!settled) this.temperatures = next;
    return settled;
  }

  /** Apagar un regulador puede dejar el circuito sin solución: se renuncia a protegerlo. */
  giveUpLimiting(): boolean {
    const off = [...this.#limiters.values()].filter((l) => l.level === 0);
    for (const l of off) l.giveUp();
    return off.length > 0;
  }
}

/** Temperatura de la unión de cada pieza sensible al calor y potencia de las que tienen datos térmicos. */
function measure(circuit: AnalogCircuit, result: AnalogResult, { ambient, parts }: HeatOptions): { readonly junctions: Map<string, number>; readonly power: Map<string, number> } {
  const sensitive = new Set(circuit.elements.filter((e) => e.kind === 'D' || e.kind === 'Q' || e.kind === 'M').map((e) => e.componentId));
  const power = dissipatedPower(circuit, result, new Set([...parts.keys()].filter((id) => sensitive.has(id))));
  const junctions = new Map([...sensitive].map((id) => [id, clampTemperature(ambient)]));
  for (const [id, watts] of power) {
    const p = parts.get(id);
    if (p) junctions.set(id, thermalReading(p.package, Math.max(0, watts), ambient, p.heatsink).junction);
  }
  return { junctions, power };
}

/** Un equilibrio anterior sirve de partida si ninguna pieza se embaló ni se protegió en él. */
const usableStart = (h: HeatOutcome | undefined): h is HeatOutcome => h !== undefined && h.temperatures.size > 0 && h.throttled.size === 0 && [...h.temperatures.values()].every((t) => t < MAX_TEMPERATURE);

/**
 * Simula el circuito y lo repite hasta que la temperatura de cada pieza y su comportamiento
 * eléctrico se corresponden. Empieza en frío, así que encuentra el equilibrio al que de
 * verdad llegaría el circuito al encenderlo. Si una repetición falla, se queda con la última
 * buena y `settled` es false; `cancelled` dice que el fallo fue una parada del usuario.
 */
export async function settleHeat<R extends { readonly result: AnalogResult }>(
  circuit: AnalogCircuit,
  run: (circuit: AnalogCircuit) => Promise<R>,
  options: HeatOptions,
  cancelled: () => boolean = () => false,
): Promise<{ readonly circuit: AnalogCircuit; readonly run: R; readonly heat: HeatOutcome }> {
  const warm = usableStart(options.start) ? options.start : undefined;
  let temperatures: ReadonlyMap<string, number> = warm?.temperatures ?? new Map();
  let levels: ReadonlyMap<string, number> = new Map();
  let current = warm ? heatedCircuit(circuit, temperatures) : circuit;
  let out = await run(current);
  const first = measure(current, out.result, options);
  const cold = warm?.cold ?? first.junctions;
  if (!warm && [...cold.values()].every((t) => Math.abs(t - NOMINAL_TEMPERATURE) < NEGLIGIBLE)) {
    return { circuit, run: out, heat: { temperatures, cold, throttled: new Map(), settled: true } };
  }

  const search = new Search(temperatures, [...options.parts].filter(([, p]) => p.package.selfProtected).map(([id]) => id));
  let { junctions } = first;
  let settled = search.update(junctions);
  for (let i = 1; !settled && i < MAX_RUNS; i++) {
    const candidate = heatedCircuit(circuit, search.temperatures, search.levels);
    try {
      out = await run(candidate);
    } catch (e) {
      if (cancelled()) throw e;
      if (!search.giveUpLimiting()) break;
      continue;
    }
    [current, temperatures, levels] = [candidate, search.temperatures, search.levels];
    ({ junctions } = measure(current, out.result, options));
    settled = search.update(junctions);
  }
  const throttled = new Map([...levels].filter(([, level]) => level < 1).map(([id, level]) => [id, { level, fullWatts: first.power.get(id) ?? 0 }]));
  return { circuit: current, run: out, heat: { temperatures, cold, throttled, settled } };
}
