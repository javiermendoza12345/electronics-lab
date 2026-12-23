import { ENGINE_COSTS } from './engine-costs.js';
import { OP } from './ops.js';

/**
 * Tiempo que tarda cada cosa en la placa real, en nanosegundos. Los costes del intérprete
 * (engine-costs.ts) salen de medir el firmware oficial; los del hardware son los de esta tabla,
 * medidos igual. Cómo se miden: engines-build/micropython/calibration/README.md.
 */
export interface BoardTiming {
  /** Cada bytecode (0-255) y cada operación interna del intérprete. */
  readonly engine: readonly number[];
  /** Llamar a una función de `machine` o de la red. */
  readonly libraryCall: number;
  /** Además, cada operación de hardware, por su número (ops.ts). */
  readonly host: Readonly<Record<number, number>>;
  /** Operación que no está en `host` (las de red). */
  readonly otherHost: number;
  /** Consola: cada escritura, cada carácter, lo que tarda en salir (µs) y cuántos esperan en el búfer. */
  readonly console: { readonly write: number; readonly char: number; readonly charUs: number; readonly buffer: number };
  /** Microsegundos que `sleep_us` descuenta por el tiempo de su propia llamada. */
  readonly sleepOverheadUs: number;
}

/** El 1-Wire se hace a mano en los dos firmwares: lo que tarda es la propia trama, que ya espera onewire.py. */
const ONE_WIRE = { [OP.oneWireReset]: 0, [OP.oneWireBits]: 0, [OP.oneWireResult]: 0 } as const;

export const BOARD_TIMINGS = {
  pico: {
    engine: ENGINE_COSTS.pico,
    libraryCall: 0,
    host: {
      [OP.reset]: 0,
      [OP.pinInit]: 7_000,
      [OP.pinSet]: 0,
      [OP.pinGet]: 0,
      [OP.pinIrq]: 11_000,
      [OP.adc]: 2_000,
      [OP.pwm]: 2_000,
      [OP.timer]: 19_000,
      // Sin medir (el emulador no tiene un esclavo I2C): como el SPI.
      [OP.i2c]: 15_000,
      [OP.spi]: 15_000,
      [OP.bitstream]: 30_000,
      ...ONE_WIRE,
      [OP.irqSoft]: 7_000,
    },
    otherHost: 1_000,
    // La consola va por el USB.
    console: { write: 60_000, char: 200, charUs: 2, buffer: 256 },
    sleepOverheadUs: 0,
  },
  esp32: {
    engine: ENGINE_COSTS.esp32,
    libraryCall: 600,
    host: {
      [OP.reset]: 0,
      [OP.pinInit]: 6_000,
      [OP.pinSet]: 0,
      [OP.pinGet]: 0,
      [OP.pinIrq]: 3_000,
      // Sin medir (QEMU no tiene el conversor ni el SPI): lo habitual con los controladores de ESP-IDF.
      [OP.adc]: 40_000,
      [OP.spi]: 40_000,
      [OP.pwm]: 1_500,
      [OP.dac]: 1_500,
      [OP.timer]: 1_500,
      [OP.i2c]: 90_000,
      [OP.uartWrite]: 37_000,
      [OP.bitstream]: 10_000,
      ...ONE_WIRE,
      [OP.irqSoft]: 8_000,
      [OP.irqHard]: 8_000,
    },
    otherHost: 1_000,
    // La consola es la UART0 a 115200 baudios.
    console: { write: 3_000, char: 400, charUs: 86.8, buffer: 128 },
    sleepOverheadUs: 5,
  },
} as const satisfies Readonly<Record<string, BoardTiming>>;

const HOST_OPS = 64;

/** Tabla que lee el intérprete, en el orden de engines-build/micropython/port/mpconfigport.h. */
export function costTable(timing: BoardTiming): Int32Array {
  const host = Array.from({ length: HOST_OPS }, (_, op) => timing.host[op] ?? timing.otherHost);
  return Int32Array.from([...timing.engine, timing.libraryCall, ...host, timing.console.write, timing.console.char]);
}
