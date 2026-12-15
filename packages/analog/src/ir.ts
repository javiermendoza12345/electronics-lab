/**
 * Representación intermedia de un circuito analógico, común a ngspice y al solver MNA.
 * Los nodos son ids de red de `@elab/netlist`; `'0'` es la tierra.
 */

export const GROUND = '0';

/** Fuente sinusoidal: offset + amp·sen(2πf·t + fase). */
export interface Sine {
  readonly offset: number;
  readonly amplitude: number;
  readonly frequency: number;
  readonly phaseDeg: number;
}

export interface DiodeModel {
  readonly name: string;
  /** Corriente de saturación (A). */
  readonly is: number;
  /** Coeficiente de emisión. */
  readonly n: number;
  /** Resistencia serie (Ω). */
  readonly rs: number;
}

interface Base {
  /** Nombre único del elemento, derivado de la referencia del componente (R1, R1_a...). */
  readonly name: string;
  /** Componente del esquema del que procede. */
  readonly componentId: string;
}

export type Element =
  | (Base & { readonly kind: 'R'; readonly a: string; readonly b: string; readonly value: number })
  | (Base & { readonly kind: 'C'; readonly a: string; readonly b: string; readonly value: number; readonly ic: number })
  | (Base & { readonly kind: 'L'; readonly a: string; readonly b: string; readonly value: number; readonly ic: number })
  | (Base & {
      readonly kind: 'V';
      readonly p: string;
      readonly n: string;
      readonly dc: number;
      readonly sine?: Sine;
      /** Magnitud y fase para el análisis AC (pequeña señal). */
      readonly ac?: { readonly magnitude: number; readonly phaseDeg: number };
    })
  | (Base & { readonly kind: 'I'; readonly p: string; readonly n: string; readonly dc: number })
  | (Base & { readonly kind: 'D'; readonly a: string; readonly k: string; readonly model: DiodeModel })
  /**
   * Pin de un microcontrolador: equivalente de Norton respecto a tierra cuyo estado
   * (conductancia y tensión) fija el MCU durante la simulación en tiempo real. Solo lo
   * resuelve el solver MNA; ngspice no puede co-simular con un MCU.
   */
  | (Base & { readonly kind: 'P'; readonly node: string; readonly pin: string });

export type ElementKind = Element['kind'];

/** Lectura que el usuario quiere ver: tensión entre dos redes o corriente de un elemento. */
export type Probe =
  | { readonly kind: 'voltage'; readonly componentId: string; readonly label: string; readonly plus: string; readonly minus: string }
  | { readonly kind: 'current'; readonly componentId: string; readonly label: string; readonly element: string };

/**
 * Mando que el usuario acciona mientras la simulación en tiempo real corre: cambia el
 * valor de resistencias ya presentes, sin cambiar la topología del circuito.
 */
export type Control =
  | { readonly kind: 'button' | 'switch'; readonly componentId: string; readonly element: string; readonly closed: boolean }
  | { readonly kind: 'pot'; readonly componentId: string; readonly elements: readonly [string, string]; readonly total: number; readonly position: number };

/** Placa con microcontrolador: red y elemento conductor de cada pin de E/S. */
export interface McuBinding {
  readonly componentId: string;
  readonly ref: string;
  readonly board: string;
  /** Pin de la placa (D2, A0...) -> red. */
  readonly nets: Readonly<Record<string, string>>;
  /** Pin de la placa -> nombre del elemento `P` que lo conduce. */
  readonly drivers: Readonly<Record<string, string>>;
}

export interface AnalogCircuit {
  /** Redes distintas de tierra, en orden estable. */
  readonly nodes: readonly string[];
  readonly elements: readonly Element[];
  readonly probes: readonly Probe[];
  readonly controls?: readonly Control[];
  readonly mcus?: readonly McuBinding[];
}

export type Analysis =
  | { readonly kind: 'op' }
  | { readonly kind: 'tran'; readonly step: number; readonly stop: number }
  | { readonly kind: 'ac'; readonly sweep: 'dec' | 'oct' | 'lin'; readonly points: number; readonly fStart: number; readonly fStop: number };

/**
 * Resultado común. `axis` es el tiempo (tran) o la frecuencia (ac); en `op` no hay eje
 * y cada vector tiene un único valor. En AC, `imag` lleva la parte imaginaria.
 */
export interface AnalogResult {
  readonly analysis: Analysis['kind'];
  readonly axis: Float64Array | null;
  /** Tensión de cada red respecto a tierra. */
  readonly voltages: Readonly<Record<string, Float64Array>>;
  /** Corriente de cada fuente de tensión y bobina: entra por `p`/`a`, atraviesa el elemento. */
  readonly currents: Readonly<Record<string, Float64Array>>;
  readonly imag?: {
    readonly voltages: Readonly<Record<string, Float64Array>>;
    readonly currents: Readonly<Record<string, Float64Array>>;
  };
}
