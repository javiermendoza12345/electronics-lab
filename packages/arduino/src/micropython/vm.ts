// Declaración ambiental: así la ven también los paquetes que compilan este archivo.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./raw.d.ts" />
import type { DebugCommand, DebugPause } from '../chip.js';
import { BOARD_TIMINGS, costTable, type BoardTiming } from './costs.js';
import asyncioInit from './lib/asyncio/__init__.py?raw';
import asyncioCore from './lib/asyncio/core.py?raw';
import asyncioEvent from './lib/asyncio/event.py?raw';
import asyncioFuncs from './lib/asyncio/funcs.py?raw';
import asyncioLock from './lib/asyncio/lock.py?raw';
import asyncioStream from './lib/asyncio/stream.py?raw';
import boardEsp32 from './lib/board_esp32.py?raw';
import boardPico from './lib/board_pico.py?raw';
import dht from './lib/dht.py?raw';
import ds18x20 from './lib/ds18x20.py?raw';
import ds3231 from './lib/ds3231.py?raw';
import lcdI2c from './lib/lcd_i2c.py?raw';
import machine from './lib/machine.py?raw';
import mfrc522 from './lib/mfrc522.py?raw';
import mpu6050 from './lib/mpu6050.py?raw';
import neopixel from './lib/neopixel.py?raw';
import network from './lib/network.py?raw';
import onewire from './lib/onewire.py?raw';
import requests from './lib/requests.py?raw';
import socket from './lib/socket.py?raw';
import ssd1306 from './lib/ssd1306.py?raw';
import ssl from './lib/ssl.py?raw';
import tls from './lib/tls.py?raw';
import umqttRobust from './lib/umqtt/robust.py?raw';
import umqttSimple from './lib/umqtt/simple.py?raw';
import urequests from './lib/urequests.py?raw';
import usocket from './lib/usocket.py?raw';

/** Módulos de Python de la placa: el hardware (`machine`) y asyncio, que es el de MicroPython sin cambios. */
const MODULES: Readonly<Record<string, string>> = {
  machine,
  network,
  'asyncio/__init__': asyncioInit,
  'asyncio/core': asyncioCore,
  'asyncio/event': asyncioEvent,
  'asyncio/funcs': asyncioFuncs,
  'asyncio/lock': asyncioLock,
};

/** Módulos de los periféricos del catálogo. Solo se cargan los que nombra el programa: todos juntos no caben. */
const PERIPHERAL_MODULES: Readonly<Record<string, string>> = {
  neopixel,
  dht,
  lcd_i2c: lcdI2c,
  ssd1306,
  onewire,
  ds18x20,
  mpu6050,
  ds3231,
  mfrc522,
};

/** Módulos de red, solo en las placas con WiFi. `requests` y `umqtt` son los de micropython-lib. */
const WIFI_MODULES: Readonly<Record<string, string>> = {
  socket,
  usocket,
  tls,
  ssl,
  requests,
  urequests,
  'asyncio/stream': asyncioStream,
  'umqtt/simple': umqttSimple,
  'umqtt/robust': umqttRobust,
};

/** Archivos que caben en el intérprete (engines-build/micropython/port/main.c). */
const MAX_FILES = 24;

/** Operación del módulo `machine` sobre el hardware simulado: `w` son los datos que salen y `r` los que llegan. */
export type HostCall = (op: number, a: number, b: number, c: number, d: number, w: Uint8Array, r: Uint8Array) => number;

export interface VmHost {
  readonly call: HostCall;
  stdout(bytes: Uint8Array): void;
}

interface EmscriptenBridge {
  suspended(wakeUp: () => void): void;
  call(op: number, a: number, b: number, c: number, d: number, wptr: number, wlen: number, rptr: number, rlen: number): number;
  stdout(ptr: number, len: number): void;
  paused(ptr: number, len: number): void;
}

/** Lo que exporta engines-build/micropython (Emscripten). */
export interface MicroPythonExports {
  readonly HEAPU8: Uint8Array;
  _malloc(bytes: number): number;
  _elab_init(heapBytes: number, platform: number, consoleCharUs: number, consoleBuffer: number, sleepOverheadUs: number): void;
  /** Dirección de la tabla de costes (costs.ts), de enteros de 32 bits. */
  _elab_cost_table(): number;
  _elab_run(): void;
  _elab_file(name: number, data: number, length: number): void;
  _elab_now(): number;
  _elab_wake(): number;
  _elab_is_halted(): number;
  _elab_set_target(us: number): void;
  _elab_event(id: number, at: number): void;
  _elab_stdin(char: number, at: number): void;
  _elab_debug_mode(mode: number): void;
  _elab_breakpoint(line: number): void;
  _elab_breakpoints_clear(): void;
}

export type MicroPythonFactory = (options: { readonly elab: EmscriptenBridge; readonly instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => object }) => Promise<MicroPythonExports>;

interface VmBoard {
  /** Texto de `sys.platform`. */
  readonly platform: string;
  /** Módulo `_board`: los pines que ofrece `machine`. */
  readonly module: string;
  readonly heapBytes: number;
  readonly timing: BoardTiming;
  readonly wifi: boolean;
}

/** Memoria libre (la de la placa más lo que ocupa aquí `machine`) y tiempos de cada placa. */
const VM_BOARDS: Readonly<Record<string, VmBoard>> = {
  pico: { platform: 'rp2', module: boardPico, heapBytes: 265_600, timing: BOARD_TIMINGS.pico, wifi: false },
  esp32: { platform: 'esp32', module: boardEsp32, heapBytes: 181_600, timing: BOARD_TIMINGS.esp32, wifi: true },
};

const DEBUG_MODES: Readonly<Record<DebugCommand, number>> = { continue: 0, into: 1, over: 2, out: 3, pause: 4 };
const NO_HOST: VmHost = { call: () => 0, stdout: () => undefined };

/**
 * Intérprete de MicroPython compilado a WebAssembly. Corre como una corrutina: `run(objetivo)`
 * ejecuta el programa hasta que su reloj simulado alcanza el objetivo, y ahí queda suspendido.
 */
export class MicroPythonVm {
  readonly #module: MicroPythonExports;
  readonly #bridge: { host: VmHost; resume: (() => void) | null; paused: DebugPause | null };
  #started = false;
  #signalled = false;
  #running = false;
  #target = 0;
  #files = 0;

  private constructor(module: MicroPythonExports, bridge: { host: VmHost; resume: (() => void) | null; paused: DebugPause | null }) {
    this.#module = module;
    this.#bridge = bridge;
  }

  /** Crea un intérprete nuevo (una placa recién encendida) con su propia memoria. */
  static async create(factory: MicroPythonFactory, wasm: WebAssembly.Module, board: string): Promise<MicroPythonVm> {
    const options = VM_BOARDS[board];
    if (!options) throw new Error(`La placa «${board}» no usa MicroPython.`);
    const bridge: { host: VmHost; resume: (() => void) | null; paused: DebugPause | null } = { host: NO_HOST, resume: null, paused: null };
    const decoder = new TextDecoder();
    // La memoria puede crecer: la vista se pide en cada llamada.
    const bytes = (ptr: number, len: number): Uint8Array => module.HEAPU8.subarray(ptr, ptr + len);
    const module: MicroPythonExports = await factory({
      elab: {
        suspended: (wakeUp) => (bridge.resume = wakeUp),
        call: (op, a, b, c, d, wptr, wlen, rptr, rlen) => bridge.host.call(op, a, b, c, d, bytes(wptr, wlen), bytes(rptr, rlen)),
        stdout: (ptr, len) => bridge.host.stdout(bytes(ptr, len).slice()),
        paused: (ptr, len) => (bridge.paused = JSON.parse(decoder.decode(bytes(ptr, len))) as DebugPause),
      },
      instantiateWasm: (imports, done) => {
        void WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
        return {};
      },
    });
    const vm = new MicroPythonVm(module, bridge);
    const { timing } = options;
    module._elab_init(options.heapBytes, vm.#text(options.platform), timing.console.charUs, timing.console.buffer, timing.sleepOverheadUs);
    const costs = costTable(timing);
    module.HEAPU8.set(new Uint8Array(costs.buffer), module._elab_cost_table());
    for (const [name, source] of Object.entries({ ...MODULES, ...(options.wifi ? WIFI_MODULES : {}) })) vm.addFile(`${name}.py`, source);
    vm.addFile('_board.py', options.module);
    return vm;
  }

  set host(host: VmHost) {
    this.#bridge.host = host;
  }

  /** Copia un texto a la memoria del intérprete, terminado en cero. */
  #text(text: string): number {
    const data = new TextEncoder().encode(text);
    const ptr = this.#module._malloc(data.length + 1);
    this.#module.HEAPU8.set(data, ptr);
    this.#module.HEAPU8[ptr + data.length] = 0;
    return ptr;
  }

  addFile(name: string, source: string): void {
    // El intérprete descarta sin avisar los que no caben.
    if (++this.#files > MAX_FILES) throw new Error(`Demasiados módulos de Python: no cabe «${name}».`);
    this.#module._elab_file(this.#text(name), this.#text(source), new TextEncoder().encode(source).length);
  }

  /** Carga el programa y los módulos de periféricos que usa. */
  addProgram(source: string): void {
    for (const [name, module] of Object.entries(PERIPHERAL_MODULES)) if (new RegExp(`\\b${name}\\b`).test(source)) this.addFile(`${name}.py`, module);
    this.addFile('main.py', source);
  }

  /** Reloj del intérprete, en microsegundos simulados. */
  get now(): number {
    return this.#module._elab_now();
  }

  /** ¿Está ejecutando Python ahora mismo (y por tanto llamando al anfitrión)? */
  get running(): boolean {
    return this.#running;
  }

  /** Ejecuta hasta `target` (µs). Si el programa duerme y nada lo despierta antes, no hace nada. */
  run(target: number): void {
    const { _elab_set_target: setTarget } = this.#module;
    if (!this.#started) {
      this.#started = true;
      this.#target = target;
      setTarget(target);
      this.#enter(() => this.#module._elab_run());
      return;
    }
    const resume = this.#bridge.resume;
    if (!resume || this.halted) return;
    // Un programa detenido por el depurador vuelve con su propio reloj, sin mirar la hora.
    if (!this.#signalled && this.#module._elab_wake() > target) return;
    this.#signalled = false;
    this.#bridge.resume = null;
    this.#target = target;
    setTarget(target);
    this.#enter(resume);
  }

  #enter(run: () => void): void {
    this.#running = true;
    try {
      run();
    } finally {
      this.#running = false;
    }
  }

  /** Durante una llamada del programa: que no pase de `target`, porque ahí ocurre algo. */
  limit(target: number): void {
    if (target >= this.#target) return;
    this.#target = target;
    this.#module._elab_set_target(target);
  }

  /** Avisa de un evento del hardware (interrupción de pin, temporizador) a la hora `at`: despierta al programa. */
  event(id: number, at: number): void {
    this.#module._elab_event(id, at);
    this.#signalled = true;
  }

  /** Un carácter llega por la consola. */
  stdin(char: number, at: number): void {
    this.#module._elab_stdin(char, at);
    this.#signalled = true;
  }

  enableDebugger(): void {
    this.#module._elab_debug_mode(DEBUG_MODES.continue);
  }

  setBreakpoints(lines: readonly number[]): void {
    this.#module._elab_breakpoints_clear();
    for (const line of lines) this.#module._elab_breakpoint(line);
  }

  command(command: DebugCommand): void {
    this.#module._elab_debug_mode(DEBUG_MODES[command]);
    if (!this.halted) this.#bridge.paused = null;
  }

  get halted(): boolean {
    return this.#module._elab_is_halted() !== 0;
  }

  get paused(): DebugPause | null {
    return this.halted ? this.#bridge.paused : null;
  }
}
