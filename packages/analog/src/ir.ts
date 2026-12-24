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

/**
 * Ruido de fondo de una antena: ocupa la banda de `fLow` a `fHigh` y su valor eficaz total
 * es `rms`. No es aleatorio de verdad: es una suma fija de portadoras repartidas por la
 * banda cuya frecuencia vaga sin parar (ver {@link noiseTones}). Así los dos motores
 * resuelven exactamente la misma señal, cada simulación se puede repetir y el paso de
 * tiempo no se altera (la fuente TRNOISE de ngspice corta el paso y desafina el circuito).
 */
export interface RadioNoise {
  readonly rms: number;
  readonly fLow: number;
  readonly fHigh: number;
  /** Ritmo del siseo (Hz): del orden de los tonos de audio de las emisoras. */
  readonly audio: number;
}

/** Portadora del ruido: amplitude·sen(2πft + phase + Σ index·sen(2π·rate·t + shift)). */
export interface NoiseTone {
  readonly amplitude: number;
  readonly frequency: number;
  readonly phase: number;
  readonly wander: readonly { readonly index: number; readonly rate: number; readonly shift: number }[];
}

/** Portadoras en que se reparte el ruido de una antena. */
export const NOISE_TONES = 16;
/** Parte de su franja que recorre cada portadora con cada uno de sus dos vaivenes. */
const NOISE_WANDER = 0.35;

/** Las portadoras del ruido: una por franja de la banda, con ritmos y fases sin relación simple. */
export function noiseTones(n: RadioNoise): readonly NoiseTone[] {
  // Partes fraccionarias de múltiplos de irracionales: bien repartidas y siempre iguales.
  const spread = (k: number, irrational: number): number => (k * irrational) % 1;
  const slot = (n.fHigh - n.fLow) / NOISE_TONES;
  return Array.from({ length: NOISE_TONES }, (_, i): NoiseTone => {
    const k = i + 1;
    const wander = [Math.SQRT2, Math.E].map((irr) => {
      const rate = n.audio * (0.3 + 1.7 * spread(k, irr));
      return { index: (NOISE_WANDER * slot) / rate, rate, shift: 2 * Math.PI * spread(k, irr / 2) };
    });
    return { amplitude: n.rms * Math.sqrt(2 / NOISE_TONES), frequency: n.fLow + (i + 0.5) * slot, phase: 2 * Math.PI * spread(k, (1 + Math.sqrt(5)) / 2), wander };
  });
}

/**
 * Forma de onda de un generador de funciones (la senoidal usa {@link Sine}). Cuadrada,
 * triangular y diente de sierra son la fuente PULSE de SPICE con estos tiempos; el
 * barrido es una senoidal cuya frecuencia sube linealmente de `frequency` a `sweepTo`
 * durante `sweepTime` y luego se queda en `sweepTo`.
 */
export interface Wave {
  readonly shape: 'square' | 'triangle' | 'sawtooth' | 'sweep';
  readonly offset: number;
  /** Amplitud de pico (V): la señal va de offset − amplitude a offset + amplitude. */
  readonly amplitude: number;
  readonly frequency: number;
  /** Ciclo de trabajo de la cuadrada, de 0 a 1. */
  readonly duty: number;
  /** Frecuencia final del barrido (Hz). */
  readonly sweepTo: number;
  /** Duración del barrido (s). */
  readonly sweepTime: number;
}

/** Parámetros de una fuente PULSE de SPICE (sin retardo, periódica). */
export interface Pulse {
  readonly v1: number;
  readonly v2: number;
  readonly rise: number;
  readonly fall: number;
  readonly width: number;
  readonly period: number;
}

/** Fracción del periodo que dura cada flanco de la cuadrada y del diente de sierra. */
export const WAVE_EDGE = 1e-3;

/** La cuadrada, triangular o diente de sierra como fuente PULSE; undefined en el barrido. */
export function wavePulse(w: Wave): Pulse | undefined {
  const period = 1 / w.frequency;
  const v1 = w.offset - w.amplitude;
  const v2 = w.offset + w.amplitude;
  const edge = period * WAVE_EDGE;
  switch (w.shape) {
    case 'square': {
      const duty = Math.min(1 - WAVE_EDGE, Math.max(WAVE_EDGE, w.duty));
      return { v1, v2, rise: edge, fall: edge, width: Math.max(0, duty * period - edge), period };
    }
    case 'triangle':
      return { v1, v2, rise: period / 2, fall: period / 2, width: 0, period };
    case 'sawtooth':
      return { v1, v2, rise: period - edge, fall: edge, width: 0, period };
    case 'sweep':
      return undefined;
  }
}

/** Valor de una fuente PULSE en el instante t (la misma definición que ngspice con TD = 0). */
export function pulseValue(p: Pulse, t: number): number {
  const u = t - Math.floor(t / p.period) * p.period;
  if (u < p.rise) return p.v1 + ((p.v2 - p.v1) * u) / p.rise;
  if (u < p.rise + p.width) return p.v2;
  if (u < p.rise + p.width + p.fall) return p.v2 - ((p.v2 - p.v1) * (u - p.rise - p.width)) / p.fall;
  return p.v1;
}

/** Fase (rad) del barrido lineal en el instante t. */
export function sweepPhase(w: Wave, t: number): number {
  const T = w.sweepTime;
  const k = (w.sweepTo - w.frequency) / T;
  if (t < T) return 2 * Math.PI * (w.frequency * t + (k * t * t) / 2);
  return 2 * Math.PI * (w.frequency * T + (k * T * T) / 2 + w.sweepTo * (t - T));
}

/** Valor del generador en el instante t. */
export function waveValue(w: Wave, t: number): number {
  const pulse = wavePulse(w);
  return pulse ? pulseValue(pulse, t) : w.offset + w.amplitude * Math.sin(sweepPhase(w, t));
}

export interface DiodeModel {
  readonly name: string;
  /** Corriente de saturación (A). */
  readonly is: number;
  /** Coeficiente de emisión. */
  readonly n: number;
  /** Resistencia serie (Ω). */
  readonly rs: number;
  /** Ancho de banda (eV): cuánto cambia con la temperatura; el del silicio si falta. */
  readonly gap?: number;
  /** No cambia con la temperatura (la ruptura de un Zener, cuya deriva lleva su fuente). */
  readonly tempStable?: true;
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
  /** Coeficiente de emisión de las dos uniones; 1 si falta. */
  readonly nf?: number;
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
  | (Base & {
      readonly kind: 'C';
      readonly a: string;
      readonly b: string;
      readonly value: number;
      readonly ic: number;
      /** Memoria con dos estados estables (un tiristor): el punto de operación se busca partiendo de descargada. */
      readonly latch?: true;
    })
  | (Base & { readonly kind: 'L'; readonly a: string; readonly b: string; readonly value: number; readonly ic: number })
  | (Base & {
      readonly kind: 'V';
      readonly p: string;
      readonly n: string;
      readonly dc: number;
      readonly sine?: Sine;
      /** Forma de onda de un generador de funciones (cuadrada, triangular, sierra, barrido). */
      readonly wave?: Wave;
      /** Emisoras de AM que se suman a `dc` en el transitorio. */
      readonly am?: readonly AmStation[];
      /** Emisoras de FM que se suman a `dc` en el transitorio. */
      readonly fm?: readonly FmStation[];
      /** Ruido de fondo que se suma a las emisoras en el transitorio. */
      readonly noise?: RadioNoise;
      /** Magnitud y fase para el análisis AC (pequeña señal). */
      readonly ac?: { readonly magnitude: number; readonly phaseDeg: number };
      /** Deriva de `dc` con la temperatura de la pieza (V/°C). */
      readonly tempco?: number;
      /** Referencia de un regulador: baja cuando se protege del calor. */
      readonly reference?: true;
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
  | (Base & { readonly kind: 'XF'; readonly p1: string; readonly n1: string; readonly p2: string; readonly n2: string; readonly ratio: number })
  /**
   * Fuente de corriente controlada por corriente (F de SPICE): de `a` a `b` circula `gain`
   * veces la corriente de la fuente de tensión `source` (0 V en serie con lo que se mide).
   * Es lineal; la usan la luz de un optoacoplador y la carga que pierde una batería.
   */
  | (Base & { readonly kind: 'F'; readonly a: string; readonly b: string; readonly source: string; readonly gain: number })
  /**
   * Fuente de tensión que sigue una tabla: V(p) − V(n) = f(V(cp) − V(cn)), con f lineal entre
   * los puntos (x crecientes) y constante fuera de ellos. Es la curva de descarga de una batería.
   */
  | (Base & {
      readonly kind: 'T';
      readonly p: string;
      readonly n: string;
      readonly cp: string;
      readonly cn: string;
      readonly points: readonly (readonly [number, number])[];
    })
  /**
   * Instancia de un subcircuito SPICE (pieza propia o modelo de fabricante). Solo lo
   * resuelve ngspice: `definition` es el texto `.subckt … .ends` que se añade a la netlist.
   */
  | (Base & {
      readonly kind: 'X';
      readonly nodes: readonly string[];
      readonly subckt: string;
      readonly definition: string;
      readonly params: Readonly<Record<string, number>>;
    });

export type ElementKind = Element['kind'];

/** Lectura que el usuario quiere ver: tensión entre dos redes o corriente de un elemento. */
export type Probe = (
  | { readonly kind: 'voltage'; readonly componentId: string; readonly label: string; readonly plus: string; readonly minus: string }
  | { readonly kind: 'current'; readonly componentId: string; readonly label: string; readonly element: string }
) & {
  /**
   * Lectura de multímetro: valor medio (`dc`) o eficaz de la componente alterna (`ac`)
   * en un transitorio. Sin él, la sonda solo da lectura en un punto de operación.
   */
  readonly meter?: 'dc' | 'ac';
};

/**
 * Mando que el usuario acciona mientras la simulación en tiempo real corre: cambia el
 * valor de resistencias ya presentes, sin cambiar la topología del circuito.
 */
export type Control = (
  | {
      readonly kind: 'button' | 'switch';
      readonly componentId: string;
      readonly element: string;
      readonly closed: boolean;
      /** El contacto se abre al accionar el mando: un botón de paro. */
      readonly inverted?: true;
      /** Los demás contactos que se mueven con el mando: un apagador de escalera, los polos de un interruptor. */
      readonly also?: readonly LinkedContact[];
    }
  /**
   * Magnitud física de un sensor (iluminación en lx, temperatura en °C). Si el sensor es
   * resistivo, `element` es su resistencia; un sensor I2C no tiene elemento.
   */
  | { readonly kind: 'sensor'; readonly componentId: string; readonly element?: string; readonly sensor: SensorModel; readonly value: number }
  | { readonly kind: 'pot'; readonly componentId: string; readonly elements: readonly [string, string]; readonly total: number; readonly position: number }
) & { readonly part?: string };

/** Contacto que acompaña a un mando; `inverted`, si se abre cuando el mando se cierra. */
export interface LinkedContact {
  readonly element: string;
  readonly inverted?: true;
}

/** Clave de un mando: el id del componente, o `id:parte` si tiene varios (ejes de un joystick). */
export const controlKey = (c: { readonly componentId: string; readonly part?: string }): string => (c.part ? `${c.componentId}:${c.part}` : c.componentId);

/** Curva de un sensor resistivo, o un sensor sin resistencia (I2C). */
export type SensorModel =
  | { readonly kind: 'ldr'; readonly r10: number; readonly gamma: number }
  | { readonly kind: 'ntc'; readonly r25: number; readonly beta: number }
  /** Panel solar: su corriente es proporcional a la luz (W/m²); `isc` es la de cortocircuito a 1000 W/m². */
  | { readonly kind: 'solar'; readonly isc: number }
  | { readonly kind: 'i2c-temperature' }
  /** Magnitudes de los periféricos de Arduino que no son resistencias. */
  | { readonly kind: 'distance' | 'dht-temperature' | 'dht-humidity' | 'module' };

/**
 * Actuador cuyo estado se deduce de las tensiones de dos redes: la velocidad de un motor
 * (f.c.e.m. / Ke) o si un zumbador recibe su tensión mínima.
 */
export type Indicator =
  | { readonly kind: 'motor'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly ke: number }
  /** Relé: corriente de la bobina medida en su resistencia (V/R); se activa por encima de `pickup` A. */
  | { readonly kind: 'relay'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly ohms: number; readonly pickup: number }
  | { readonly kind: 'buzzer'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly minVoltage: number }
  /** Lámpara o aparato de alterna: parte de su potencia nominal que recibe, (V/`volts`)²; su media es la de verdad. */
  | { readonly kind: 'load'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly volts: number }
  /** Motor trifásico: la velocidad (−1 a 1, con el sentido de giro) es la tensión entre dos nodos internos. */
  | { readonly kind: 'motor3'; readonly componentId: string; readonly plus: string; readonly minus: string; readonly rpm: number }
  /** Contactor: 1 con la armadura atraída y 0 suelta; los contactos cambian en 0,5. */
  | { readonly kind: 'contactor'; readonly componentId: string; readonly plus: string; readonly minus: string };

/** Polo por el que pasa la corriente que vigila una protección, medida en su propia resistencia. */
export interface ProtectionPole {
  readonly element: string;
  readonly a: string;
  readonly b: string;
  readonly ohms: number;
}

/**
 * Protección que se dispara sola: interruptor termomagnético, diferencial (ICFT) o relé de
 * sobrecarga. Vigila la corriente de sus polos y, al dispararse, abre y cierra contactos.
 */
export interface Protection {
  readonly componentId: string;
  readonly kind: 'breaker' | 'residual' | 'overload';
  readonly poles: readonly ProtectionPole[];
  /** Corriente nominal, ajuste del relé o sensibilidad del diferencial (A eficaces). */
  readonly rating: number;
  /** Constante de tiempo térmica (s), ya dividida por la rapidez pedida. */
  readonly heatSeconds: number;
  /** Corriente instantánea (A) del disparo magnético. */
  readonly magnetic?: number;
  /** Contactos que abre y que cierra al dispararse. */
  readonly opens: readonly string[];
  readonly closes: readonly string[];
  /** false si el usuario lo dejó abierto. */
  readonly closed: boolean;
}

/** Dispositivo I2C conectado por sus redes; lo atiende la co-simulación con el MCU. */
export interface I2cBinding {
  readonly componentId: string;
  readonly ref: string;
  readonly device: 'lm75' | 'lcd1602' | 'ssd1306' | 'mpu6050' | 'ds3231';
  /** Dirección con los pines de selección a 0. */
  readonly address: number;
  /** `AD0` elige entre dos direcciones, en los dispositivos que lo tienen. */
  readonly nets: { readonly SDA: string; readonly SCL: string; readonly VCC: string; readonly GND: string; readonly AD0?: string };
  readonly temperature: number;
  /** Pin de salida (la onda cuadrada de un reloj) -> elemento `P` que lo conduce. */
  readonly drivers?: Readonly<Record<string, string>>;
  readonly params?: Readonly<Record<string, number>>;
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
 * (servo, motores paso a paso, sensor de distancia, DHT11 y DHT22, tira de LED direccionables,
 * encoder, registro de desplazamiento, teclado, DS18B20 y lector RFID).
 */
export interface PeripheralBinding {
  readonly componentId: string;
  readonly ref: string;
  readonly device: 'servo' | 'stepper' | 'a4988' | 'sonar' | 'dht11' | 'dht22' | 'ws2812' | 'l298n' | 'encoder' | 'shift-register' | 'keypad' | 'ds18b20' | 'rc522';
  /** Pin del periférico -> red. */
  readonly nets: Readonly<Record<string, string>>;
  /** Pin de salida del periférico -> elemento `P` que lo conduce. */
  readonly drivers: Readonly<Record<string, string>>;
  /** Parámetros iniciales (distancia en cm, °C, %HR, número de LED…). */
  readonly params: Readonly<Record<string, number>>;
}

/**
 * Pieza que alimenta el circuito: por dónde sale su corriente y, si es una batería, su carga.
 * De aquí salen el consumo y la autonomía.
 */
export interface Supply {
  readonly componentId: string;
  readonly kind: 'dc' | 'ac' | 'solar' | 'battery' | 'board';
  /** Salida de una placa con varias (5V, 3V3). */
  readonly pin?: string;
  readonly plus: string;
  readonly minus: string;
  /** Fuente de tensión por la que pasa su corriente (entra por el + interno cuando se carga). */
  readonly element: string;
  readonly battery?: BatteryState;
}

export interface BatteryState {
  /** Red interna cuya tensión respecto a tierra es la carga que queda (1 = llena). */
  readonly charge: string;
  /** Capacidad (Ah). */
  readonly capacity: number;
  /** Resistencia interna (Ω). */
  readonly resistance: number;
  /** Tensión en vacío según la carga (0 a 1). */
  readonly curve: readonly (readonly [number, number])[];
  /** Tensión en la que se da por agotada (V). */
  readonly cutoff: number;
  /** Corriente que aguanta sin sufrir (A). */
  readonly maxCurrent: number;
  readonly rechargeable: boolean;
}

export interface Chassis {
  readonly componentId: string;
  readonly net: string;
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
  readonly supplies?: readonly Supply[];
  readonly protections?: readonly Protection[];
  /** Red de la carcasa de cada aparato: con tensión, daría toque. */
  readonly chassis?: readonly Chassis[];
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
