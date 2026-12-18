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

/**
 * Emisora de AM: amplitude·(1 + depth·sen(2π·audio·t))·sen(2π·carrier·t). La señal de
 * una antena es la suma de las emisoras que recibe.
 */
export interface AmStation {
  /** Amplitud de pico de la portadora sin modular (V). */
  readonly amplitude: number;
  /** Frecuencia de la portadora (Hz). */
  readonly carrier: number;
  /** Frecuencia del tono de audio que transmite (Hz). */
  readonly audio: number;
  /** Índice de modulación, de 0 a 1. */
  readonly depth: number;
}

/**
 * Emisora de FM: amplitude·sen(2π·carrier·t + (deviation/audio)·sen(2π·audio·t)); la
 * frecuencia instantánea oscila entre carrier ± deviation al ritmo del tono de audio.
 */
export interface FmStation {
  readonly amplitude: number;
  readonly carrier: number;
  readonly audio: number;
  /** Desviación máxima de frecuencia (Hz). */
  readonly deviation: number;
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

/** Transistor bipolar: Ebers-Moll (Gummel-Poon sin efecto Early ni alta inyección). */
export interface BjtModel {
  readonly name: string;
  readonly polarity: 'npn' | 'pnp';
  /** Corriente de saturación (A). */
  readonly is: number;
  /** Ganancia de corriente directa e inversa. */
  readonly bf: number;
  readonly br: number;
}

/**
 * MOSFET de nivel 1 (Shichman-Hodges) con W = L y el sustrato unido a la fuente.
 * La unión sustrato-drenador usa IS como un diodo más.
 */
export interface MosModel {
  readonly name: string;
  readonly polarity: 'nmos' | 'pmos';
  /** Tensión umbral (V), negativa en un canal P. */
  readonly vto: number;
  /** Transconductancia (A/V²). */
  readonly kp: number;
  /** Modulación de la longitud del canal (1/V). */
  readonly lambda: number;
  readonly is: number;
}

interface Base {
  /** Nombre único del elemento, derivado de la referencia del componente (R1, R1_a...). */
  readonly name: string;
  /** Componente del esquema del que procede. */
  readonly componentId: string;
  /** Parte del componente que representa (segmento «a» de un display, canal «R» de un LED RGB...). */
  readonly part?: string;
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
      /** Emisoras de AM que se suman a `dc` en el transitorio. */
      readonly am?: readonly AmStation[];
      /** Emisoras de FM que se suman a `dc` en el transitorio. */
      readonly fm?: readonly FmStation[];
      /** Magnitud y fase para el análisis AC (pequeña señal). */
      readonly ac?: { readonly magnitude: number; readonly phaseDeg: number };
    })
  | (Base & { readonly kind: 'I'; readonly p: string; readonly n: string; readonly dc: number })
  | (Base & { readonly kind: 'D'; readonly a: string; readonly k: string; readonly model: DiodeModel })
  | (Base & { readonly kind: 'Q'; readonly c: string; readonly b: string; readonly e: string; readonly model: BjtModel })
  | (Base & { readonly kind: 'M'; readonly d: string; readonly g: string; readonly s: string; readonly model: MosModel })
  /**
   * Amplificador operacional: salida ideal (fuente de tensión) que vale
   * m + h·tanh(A·(v+ − v−)/h), con m el punto medio y h la mitad de la alimentación.
   * Con realimentación negativa se comporta como un operacional de ganancia A; sin ella
   * se satura suavemente en los raíles. Las entradas no consumen corriente.
   */
  | (Base & {
      readonly kind: 'OA';
      readonly p: string;
      readonly n: string;
      readonly out: string;
      readonly vcc: string;
      readonly vee: string;
      readonly gain: number;
    })
  /**
   * Pin de un microcontrolador: equivalente de Norton respecto a tierra cuyo estado
   * (conductancia y tensión) fija el MCU durante la simulación en tiempo real. Solo lo
   * resuelve el solver MNA; ngspice no puede co-simular con un MCU.
   */
  | (Base & { readonly kind: 'P'; readonly node: string; readonly pin: string })
  /**
   * Conductancia controlada por tensión (contacto de relé): entre `a` y `b` circula
   * (V(a) − V(b))·g, con g = gOff + (gOn − gOff)·σ((V(cp) − V(cn) − vth)/width) y σ la
   * sigmoide. Con `width` negativo el contacto se abre al subir el control (contacto NC).
   */
  | (Base & {
      readonly kind: 'G';
      readonly a: string;
      readonly b: string;
      readonly cp: string;
      readonly cn: string;
      readonly gOn: number;
      readonly gOff: number;
      readonly vth: number;
      readonly width: number;
    })
  /**
   * Transformador ideal de relación `ratio` = Vprimario / Vsecundario: V(p2) − V(n2) =
   * (V(p1) − V(n1))/ratio y la potencia se conserva. La corriente de rama es la que entra
   * por p2.
   */
  | (Base & { readonly kind: 'XF'; readonly p1: string; readonly n1: string; readonly p2: string; readonly n2: string; readonly ratio: number });

export type ElementKind = Element['kind'];

/** Lectura que el usuario quiere ver: tensión entre dos redes o corriente de un elemento. */
export type Probe =
  | { readonly kind: 'voltage'; readonly componentId: string; readonly label: string; readonly plus: string; readonly minus: string }
  | { readonly kind: 'current'; readonly componentId: string; readonly label: string; readonly element: string };

/**
 * Mando que el usuario acciona mientras la simulación en tiempo real corre: cambia el
 * valor de resistencias ya presentes, sin cambiar la topología del circuito.
 */
export type Control = (
  | { readonly kind: 'button' | 'switch'; readonly componentId: string; readonly element: string; readonly closed: boolean }
  /**
   * Magnitud física de un sensor (iluminación en lx, temperatura en °C). Si el sensor es
   * resistivo, `element` es su resistencia; un sensor I2C no tiene elemento.
   */
  | { readonly kind: 'sensor'; readonly componentId: string; readonly element?: string; readonly sensor: SensorModel; readonly value: number }
  | { readonly kind: 'pot'; readonly componentId: string; readonly elements: readonly [string, string]; readonly total: number; readonly position: number }
) & { readonly part?: string };

/** Clave de un mando: el id del componente, o `id:parte` si tiene varios (ejes de un joystick). */
export const controlKey = (c: { readonly componentId: string; readonly part?: string }): string => (c.part ? `${c.componentId}:${c.part}` : c.componentId);

/** Curva de un sensor resistivo, o un sensor sin resistencia (I2C). */
export type SensorModel =
  | { readonly kind: 'ldr'; readonly r10: number; readonly gamma: number }
  | { readonly kind: 'ntc'; readonly r25: number; readonly beta: number }
  | { readonly kind: 'i2c-temperature' }
  /** Magnitudes de los periféricos de Arduino que no son resistencias. */
  | { readonly kind: 'distance' | 'dht-temperature' | 'dht-humidity' };

/**
 * Actuador cuyo estado se deduce de las tensiones de dos redes: la velocidad de un motor
 * (f.c.e.m. / Ke) o si un zumbador recibe su tensión mínima.
 */
export type Indicator =
  | { readonly kind: 'motor'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly ke: number }
  /** Relé: corriente de la bobina medida en su resistencia (V/R); se activa por encima de `pickup` A. */
  | { readonly kind: 'relay'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly ohms: number; readonly pickup: number }
  | { readonly kind: 'buzzer'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly minVoltage: number };

/** Dispositivo I2C conectado por sus redes; lo atiende la co-simulación con el MCU. */
export interface I2cBinding {
  readonly componentId: string;
  readonly ref: string;
  readonly device: 'lm75' | 'lcd1602';
  readonly address: number;
  readonly nets: { readonly SDA: string; readonly SCL: string; readonly VCC: string; readonly GND: string };
  readonly temperature: number;
}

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

/**
 * Periférico digital de un Arduino que la co-simulación atiende por tiempos de los pines
 * (servo, motor paso a paso, sensor de distancia, DHT11, tira de LED direccionables).
 */
export interface PeripheralBinding {
  readonly componentId: string;
  readonly ref: string;
  readonly device: 'servo' | 'stepper' | 'sonar' | 'dht11' | 'ws2812';
  /** Pin del periférico -> red. */
  readonly nets: Readonly<Record<string, string>>;
  /** Pin de salida del periférico -> elemento `P` que lo conduce. */
  readonly drivers: Readonly<Record<string, string>>;
  /** Parámetros iniciales (distancia en cm, °C, %HR, número de LED…). */
  readonly params: Readonly<Record<string, number>>;
}

export interface AnalogCircuit {
  /** Redes distintas de tierra, en orden estable. */
  readonly nodes: readonly string[];
  readonly elements: readonly Element[];
  readonly probes: readonly Probe[];
  readonly controls?: readonly Control[];
  readonly mcus?: readonly McuBinding[];
  readonly indicators?: readonly Indicator[];
  readonly i2c?: readonly I2cBinding[];
  readonly peripherals?: readonly PeripheralBinding[];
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
  /** Corriente de cada fuente de tensión, bobina y salida de operacional: entra por `p`/`a`, atraviesa el elemento. */
  readonly currents: Readonly<Record<string, Float64Array>>;
  readonly imag?: {
    readonly voltages: Readonly<Record<string, Float64Array>>;
    readonly currents: Readonly<Record<string, Float64Array>>;
  };
}
