import type { BoardSpec } from './boards.js';
import type { Timeline } from './network/tcp.js';
import type { WifiPort } from './network/wifi-port.js';

/** Estado de un pin: salida a 0 o a 1, entrada al aire, con pull-up o con pull-down. */
export type PinMode = 'low' | 'high' | 'input' | 'pullup' | 'pulldown';

/** Cambio de nivel en un pin de la placa, en el ciclo `cycles` de su reloj. */
export type EdgeListener = (pin: string, high: boolean, cycles: number) => void;

/** Órdenes del depurador: seguir, entrar en funciones, línea siguiente, salir de la función y pausar. */
export type DebugCommand = 'continue' | 'into' | 'over' | 'out' | 'pause';

export interface DebugVariable {
  readonly name: string;
  readonly type: string;
  /** Valor como texto, o null si el compilador no lo conserva en este punto del programa. */
  readonly value: string | null;
}

export interface DebugFrame {
  readonly name: string;
  readonly line: number;
}

/** Programa detenido: línea actual, pila de llamadas (la función actual primero) y variables. */
export interface DebugPause {
  readonly line: number;
  readonly stack: readonly DebugFrame[];
  readonly locals: readonly DebugVariable[];
  readonly globals: readonly DebugVariable[];
}

export interface ChipDebugger {
  setBreakpoints(lines: readonly number[]): void;
  /** Sigue ejecutando (o pide una pausa en la próxima línea). */
  command(command: DebugCommand): void;
  /** Dónde está detenido, o null si corre. */
  readonly paused: DebugPause | null;
}

/** Microcontrolador de una placa, visto desde la co-simulación. El tiempo se cuenta en ciclos de `board.clockHz`. */
export interface Chip {
  readonly board: BoardSpec;
  readonly cycles: number;
  readonly debug: ChipDebugger | null;
  /** Ejecuta el programa hasta el ciclo `target`, o hasta que el depurador lo detenga. */
  runUntil(target: number): void;
  /** Deja pasar el tiempo sin ejecutar (sin alimentación o en reinicio) y vuelve a empezar. */
  holdReset(target: number): void;
  /** Estado del pin de la placa (D2, GP15...), o undefined si no es digital. */
  pinMode(pin: string): PinMode | undefined;
  /** Fracción de la alimentación (0 a 1) de una salida que no es ni 0 ni 1: DAC o PWM rápido promediado. */
  pinLevel(pin: string): number | undefined;
  /** Nivel exacto de un pin que la placa conduce (también MOSI durante un byte de SPI), o undefined si no lo conduce. */
  outputLevel(pin: string): boolean | undefined;
  /** Se está moviendo un byte de SPI bit a bit: los cambios de ahora se anuncian después, con su hora, en `onEdge`. */
  readonly exchanging: boolean;
  /** Nivel lógico que ve el MCU en un pin configurado como entrada. */
  setInput(pin: string, high: boolean): void;
  /**
   * Llama a `listener` cada vez que cambia el estado del pin (salida alta o baja, entrada,
   * pull-up), en el ciclo exacto en que el programa lo cambia. Devuelve false si el pin no es
   * digital.
   */
  watchPin(pin: string, listener: (mode: PinMode, cycles: number) => void): boolean;
  /** Programa una acción dentro de `cycles` ciclos (temporización de un periférico). */
  after(cycles: number, action: () => void): void;
  /** Tensión que ve el conversor analógico en un pin con canal ADC. */
  setAnalog(pin: string, volts: number): void;
  /** Bytes recibidos por el puerto serie (del monitor serie al programa). */
  writeSerial(bytes: Iterable<number>): void;
  /** Un byte llega por el pin RX `pin` desde otra placa, a `baud` baudios. */
  receiveUart(pin: string, byte: number): void;
  /** Reintenta la entrega de bytes pendientes (por si el receptor se habilitó después). */
  pump(): void;
  /** Recibe los flancos de las entradas y de los buses por hardware (UART, I2C, SPI), que no pasan por los puertos. */
  onEdge: EdgeListener | null;
}

/** Lo que un chip necesita del circuito. */
export interface ChipHost {
  /** Algún pin cambió de estado: hay que volver a aplicarlos al circuito. */
  pinsChanged(): void;
  /** Byte enviado al monitor serie. */
  serial(byte: number): void;
  /** Dispositivos I2C cuyos SDA y SCL van a esos pines de la placa. */
  i2c(sda: string, scl: string): readonly import('./i2c.js').I2cDevice[];
  /** Byte enviado por el pin TX de un puerto serie: llega a las placas con su RX en la misma red. */
  uart(txPin: string, byte: number): void;
  /** ¿Están esos dos pines de la placa en la misma red del circuito? */
  connected(a: string, b: string): boolean;
  /** Conecta la radio de la placa a la red simulada, si la tiene. */
  wifi?(timeline: Timeline): WifiPort;
}
