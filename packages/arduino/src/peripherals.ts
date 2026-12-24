import { A4988_MOTOR_OHMS, type PeripheralBinding, type PinDrive, type TripCause } from '@elab/analog';
import type { Chip, PinMode } from './chip.js';
import { Ds18b20 } from './ds18b20.js';
import { Encoder, Keypad, ShiftRegister } from './inputs.js';
import { L298n } from './l298n.js';
import { Rc522 } from './rc522.js';
import type { PinLink } from './signals.js';

/**
 * Periféricos digitales atendidos con la temporización exacta del microcontrolador: miden
 * los pulsos que escribe el programa (en ciclos de CPU) y responden en el ciclo justo, sin
 * esperar al siguiente intervalo de sincronización con el circuito.
 */

/** Imagen de una pantalla monocroma: un bit por punto, por filas, con el bit alto a la izquierda. */
export interface PixelScreen {
  readonly width: number;
  readonly height: number;
  readonly bits: Uint8Array;
  /** Brillo de los puntos encendidos, de 0 a 1. */
  readonly brightness: number;
}

/** Puente H: girando en un sentido o en el otro, frenando, o sin activar (motor suelto). */
export type BridgeState = 'forward' | 'reverse' | 'brake' | 'off';

/** Estado visible de un periférico en cada fotograma. */
export interface DeviceState {
  /** Ángulo del eje (servo, paso a paso), en grados. */
  readonly angle?: number;
  /** Bobinas activas del paso a paso (IN1…IN4). */
  readonly coils?: readonly boolean[];
  /** Micropasos por paso del driver A4988 (1, 2, 4, 8 o 16). */
  readonly microsteps?: number;
  /** Por qué el driver no mueve el motor, si es el caso. */
  readonly idle?: 'vmot' | 'vdd' | 'disabled';
  /** Puntos de una pantalla gráfica. */
  readonly screen?: PixelScreen;
  /** Color de cada LED de una tira WS2812, en #rrggbb. */
  readonly pixels?: readonly string[];
  /** Líneas de texto de una pantalla. */
  readonly lines?: readonly string[];
  readonly backlight?: boolean;
  /** Valor medido (cm, °C…). */
  readonly value?: number;
  /** Qué hace cada puente H de un L298N. */
  readonly bridges?: readonly BridgeState[];
  /** Salidas de un registro (QA…QH). */
  readonly outputs?: readonly boolean[];
  /** Pasos que ha girado un encoder desde el principio (positivos, a la derecha). */
  readonly turns?: number;
  /** Orientación de un acelerómetro, en grados. */
  readonly tilt?: { readonly roll: number; readonly pitch: number };
  /** Fecha y hora de un reloj (AAAA-MM-DD HH:MM:SS), o null si está sin poner en hora. */
  readonly clock?: string | null;
  /** Lo que hay delante de un lector RFID: 0 nada, 1 la tarjeta y 2 el llavero. */
  readonly card?: number;
  /** Interruptor, apagador o clavija: accionado (cerrado, palanca arriba, enchufado). */
  readonly closed?: boolean;
  /** Protección eléctrica: por qué se disparó (o null) y lo cerca que está de dispararse por calor (0 a 1). */
  readonly protection?: { readonly trip: TripCause | null; readonly heat: number };
  /** Tensión eficaz de su carcasa respecto a tierra, si es peligrosa. */
  readonly chassisVolts?: number;
  /** Error de montaje por el que el módulo no responde. */
  readonly fault?: 'no-pullup' | 'no-power' | 'overvoltage';
}

/** Lo que un periférico necesita de la co-simulación. */
export interface PeripheralHost {
  /** Pin de placa en la misma red que el pin `pin` del periférico, si lo hay. */
  link(pin: string): PinLink | undefined;
  /** Tensión de la red de un pin del periférico. */
  volts(pin: string): number;
  /** Fija el estado eléctrico de un pin de salida del periférico. */
  drive(pin: string, drive: PinDrive): void;
  /** Cambia la resistencia de un contacto del periférico. */
  resist(contact: string, ohms: number): void;
  /** Hora simulada, en segundos, exacta mientras el programa ejecuta. */
  now(): number;
  /** Nivel exacto en un pin de entrada de la placa, sin esperar al circuito. */
  setInput(link: PinLink, level: boolean): void;
  /** Avisa de cada flanco de una entrada, venga de una placa, de otro periférico o del circuito. */
  watch(pin: string, listener: (level: boolean) => void): void;
  /** Nivel exacto de una entrada en este instante. */
  level(pin: string): boolean;
  /** Pone un nivel exacto en una salida (o la suelta, con null); la conducción va aparte, con `drive`. */
  output(pin: string, level: boolean | null): void;
}

export interface Peripheral {
  readonly componentId: string;
  /** Tras cada intervalo de sincronización, con las tensiones ya resueltas. */
  sync?(): void;
  /** Cambia la magnitud que mide (cm, °C, %HR); `part` distingue varias del mismo sensor. */
  setValue?(part: string | undefined, value: number): void;
  /** Se pulsó o soltó una tecla. */
  setClosed?(part: string, closed: boolean): void;
  state(): DeviceState;
}

const LOW: PinDrive = { g: 1 / 25, v: 0 };
const HIGH: PinDrive = { g: 1 / 25, v: 5 };
const RELEASED: PinDrive = { g: 0, v: 0 };

const us = (chip: Chip, micros: number): number => (micros * chip.board.clockHz) / 1e6;

/** Salida del periférico hacia el pin del Arduino: nivel exacto en la CPU y conducción en el circuito. */
function output(host: PeripheralHost, pin: string, link: PinLink | undefined, drive: PinDrive, level: boolean): void {
  host.drive(pin, drive);
  link?.chip.setInput(link.pin, level);
}

// ───────────────────────── Servo ─────────────────────────

/** Límites de pulso de la biblioteca Servo de Arduino. */
const SERVO_MIN_US = 544;
const SERVO_MAX_US = 2400;

class Servo implements Peripheral {
  readonly componentId: string;
  #angle = 90;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    const link = host.link('SIG');
    if (!link) return;
    let rise = -1;
    link.chip.watchPin(link.pin, (mode, cycles) => {
      if (mode === 'high') rise = cycles;
      else if (rise >= 0) {
        const width = ((cycles - rise) * 1e6) / link.chip.board.clockHz;
        rise = -1;
        if (width >= 300 && width <= 3000) this.#angle = Math.min(180, Math.max(0, ((width - SERVO_MIN_US) / (SERVO_MAX_US - SERVO_MIN_US)) * 180));
      }
    });
  }

  state(): DeviceState {
    return { angle: this.#angle };
  }
}

// ───────────────────────── Paso a paso ─────────────────────────

/** Medios pasos del 28BYJ-48 por vuelta del eje (reductora 64:1 y 64 medios pasos por vuelta del rotor). */
export const STEPPER_HALF_STEPS = 4096;

class Stepper implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  #coils: boolean[] = [false, false, false, false];
  /** Ángulo eléctrico acumulado, en medios pasos (45° eléctricos). */
  #halfSteps = 0;
  #phase: number | null = null;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
  }

  sync(): void {
    const coils = ['IN1', 'IN2', 'IN3', 'IN4'].map((p) => this.#host.volts(p) > 2.5);
    this.#coils = coils;
    // Campo resultante: bobinas A, B, C y D a 0°, 90°, 180° y 270° eléctricos.
    let x = 0;
    let y = 0;
    coils.forEach((on, i) => {
      if (!on) return;
      x += Math.cos((i * Math.PI) / 2);
      y += Math.sin((i * Math.PI) / 2);
    });
    if (Math.hypot(x, y) < 0.5) return;
    const phase = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) / 45) % 8;
    if (this.#phase !== null) {
      let d = phase - this.#phase;
      if (d > 4) d -= 8;
      if (d < -4) d += 8;
      // Un salto de 180° eléctricos no tiene sentido de giro definido: el rotor no se mueve.
      if (Math.abs(d) < 4) this.#halfSteps += d;
    }
    this.#phase = phase;
  }

  state(): DeviceState {
    return { angle: (this.#halfSteps * 360) / STEPPER_HALF_STEPS, coils: this.#coils };
  }
}

// ───────────────────────── NEMA 17 con A4988 ─────────────────────────

/** Pasos completos por vuelta de un NEMA 17 (1,8° por paso). */
export const NEMA17_STEPS = 200;
/** Tensiones mínimas del A4988 (hoja de datos: VBB de 8 a 35 V y VDD de 3 a 5,5 V). */
const A4988_MIN_VMOT = 8;
const A4988_MIN_VDD = 3;
/** Pulso mínimo de STEP que reconoce el A4988. */
const A4988_PULSE_US = 1;
/** Micropasos por paso según MS1, MS2 y MS3. Las combinaciones que la hoja no define cuentan como paso completo. */
const A4988_MICROSTEPS: Readonly<Record<string, number>> = { '000': 1, '100': 2, '010': 4, '110': 8, '111': 16 };

class A4988 implements Peripheral {
  readonly componentId: string;
  readonly #host: PeripheralHost;
  readonly #links = new Map<string, PinLink>();
  #turns = 0;
  /** Nivel anterior de STEP cuando no lo mueve una placa (un 555, un pulsador). */
  #step: boolean | null = null;
  #consuming = false;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#host = host;
    host.drive('VMOT', RELEASED);
    for (const pin of ['STEP', 'DIR', 'EN', 'MS1', 'MS2', 'MS3']) {
      const link = host.link(pin);
      if (link) this.#links.set(pin, link);
    }
    const step = this.#links.get('STEP');
    if (!step) return;
    let fall = Number.NEGATIVE_INFINITY;
    let high = step.chip.pinMode(step.pin) === 'high';
    step.chip.watchPin(step.pin, (mode, cycles) => {
      const now = mode === 'high';
      if (now === high) return;
      high = now;
      if (!now) fall = cycles;
      else if (cycles - fall >= us(step.chip, A4988_PULSE_US)) this.#advance();
    });
  }

  /** Nivel de una entrada: el que escribe la placa, exacto en el ciclo, o el de su red. */
  #level(pin: string): boolean {
    const link = this.#links.get(pin);
    const mode = link?.chip.pinMode(link.pin);
    if (mode === 'high' || mode === 'low') return mode === 'high';
    return this.#host.volts(pin) - this.#host.volts('GND') > (this.#host.volts('VCC') - this.#host.volts('GND')) / 2;
  }

  #microsteps(): number {
    return A4988_MICROSTEPS[['MS1', 'MS2', 'MS3'].map((p) => (this.#level(p) ? '1' : '0')).join('')] ?? 1;
  }

  #idle(): DeviceState['idle'] {
    const gnd = this.#host.volts('GND');
    if (this.#host.volts('VCC') - gnd < A4988_MIN_VDD) return 'vdd';
    if (this.#host.volts('VMOT') - gnd < A4988_MIN_VMOT) return 'vmot';
    return this.#level('EN') ? 'disabled' : undefined;
  }

  #advance(): void {
    if (this.#idle() !== undefined) return;
    this.#turns += (this.#level('DIR') ? 1 : -1) / (NEMA17_STEPS * this.#microsteps());
  }

  sync(): void {
    const on = this.#idle() === undefined;
    if (on !== this.#consuming) {
      this.#consuming = on;
      this.#host.drive('VMOT', on ? { g: 1 / A4988_MOTOR_OHMS, v: 0 } : RELEASED);
    }
    if (this.#links.has('STEP')) return;
    const step = this.#level('STEP');
    if (step && this.#step === false) this.#advance();
    this.#step = step;
  }

  state(): DeviceState {
    const idle = this.#idle();
    return { angle: this.#turns * 360, microsteps: this.#microsteps(), ...(idle === undefined ? {} : { idle }) };
  }
}

// ───────────────────────── HC-SR04 ─────────────────────────

/** Ida y vuelta del sonido a 343 m/s: microsegundos de eco por centímetro. */
export const ECHO_US_PER_CM = 58.3;
/** Retardo entre el fin del disparo y el inicio del eco (ráfaga de 8 ciclos a 40 kHz). */
const SONAR_BURST_US = 200;

class Sonar implements Peripheral {
  readonly componentId: string;
  #distance: number;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#distance = binding.params['distance'] ?? 50;
    const trig = host.link('TRIG');
    const echo = host.link('ECHO');
    host.drive('ECHO', LOW);
    if (!trig) return;
    let rise = -1;
    let busy = false;
    trig.chip.watchPin(trig.pin, (mode, cycles) => {
      if (mode === 'high') {
        rise = cycles;
        return;
      }
      const chip = trig.chip;
      const wide = rise >= 0 && cycles - rise >= us(chip, 8);
      rise = -1;
      if (!wide || busy) return;
      busy = true;
      const width = Math.min(this.#distance, 400) * ECHO_US_PER_CM;
      chip.after(us(chip, SONAR_BURST_US), () => {
        output(host, 'ECHO', echo, HIGH, true);
        chip.after(us(chip, width), () => {
          output(host, 'ECHO', echo, LOW, false);
          busy = false;
        });
      });
    });
  }

  setValue(_part: string | undefined, value: number): void {
    this.#distance = Math.min(400, Math.max(2, value));
  }

  state(): DeviceState {
    return { value: this.#distance };
  }
}

// ───────────────────────── DHT11 y DHT22 ─────────────────────────

/** Duración mínima del pulso de inicio que reconoce el sensor (la hoja pide 18 ms). */
const DHT_START_US = 800;

/** DHT11: humedad entera y decimal, y temperatura entera y decimal. */
function dht11Bytes(temperature: number, humidity: number): number[] {
  const h = Math.round(Math.min(100, Math.max(0, humidity)));
  const t = Math.max(0, temperature);
  const ti = Math.floor(t);
  return [h, 0, ti & 0xff, Math.min(9, Math.round((t - ti) * 10))];
}

/** DHT22: décimas en 16 bits; el bit alto de la temperatura es el signo (no es complemento a dos). */
function dht22Bytes(temperature: number, humidity: number): number[] {
  const h = Math.round(Math.min(100, Math.max(0, humidity)) * 10);
  const t = Math.round(Math.min(80, Math.max(-40, temperature)) * 10);
  const word = Math.abs(t) | (t < 0 ? 0x8000 : 0);
  return [h >> 8, h & 0xff, word >> 8, word & 0xff];
}

class Dht implements Peripheral {
  readonly componentId: string;
  readonly #encode: (temperature: number, humidity: number) => number[];
  #temperature: number;
  #humidity: number;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#encode = binding.device === 'dht22' ? dht22Bytes : dht11Bytes;
    this.#temperature = binding.params['temperature'] ?? 25;
    this.#humidity = binding.params['humidity'] ?? 50;
    const link = host.link('DATA');
    host.drive('DATA', RELEASED);
    if (!link) return;
    const chip = link.chip;
    let fall = -1;
    let busy = false;
    chip.watchPin(link.pin, (mode: PinMode, cycles) => {
      if (mode === 'low') {
        fall = cycles;
        return;
      }
      const started = fall >= 0 && cycles - fall >= us(chip, DHT_START_US);
      fall = -1;
      if (!started || busy) return;
      busy = true;
      // Respuesta: 80 µs a 0 y 80 µs a 1; luego cada bit es 50 µs a 0 y 26 µs (0) o 70 µs (1) a 1.
      const pulses: [boolean, number][] = [[false, 80], [true, 80]];
      for (const byte of this.#frame()) {
        for (let b = 7; b >= 0; b--) pulses.push([false, 50], [true, (byte >> b) & 1 ? 70 : 26]);
      }
      pulses.push([false, 50]);
      let at = us(chip, 30);
      for (const [high, length] of pulses) {
        chip.after(at, () => output(host, 'DATA', link, high ? RELEASED : LOW, high));
        at += us(chip, length);
      }
      chip.after(at, () => {
        output(host, 'DATA', link, RELEASED, true);
        busy = false;
      });
    });
  }

  /** Cuatro bytes de datos y su suma de comprobación. */
  #frame(): number[] {
    const bytes = this.#encode(this.#temperature, this.#humidity);
    return [...bytes, bytes.reduce((a, b) => a + b, 0) & 0xff];
  }

  setValue(part: string | undefined, value: number): void {
    if (part === 'h') this.#humidity = value;
    else this.#temperature = value;
  }

  state(): DeviceState {
    return { value: this.#temperature };
  }
}

// ───────────────────────── WS2812 ─────────────────────────

/** Ancho de pulso alto (ns) por encima del cual el bit es un 1 (T0H ≈ 400 ns, T1H ≈ 800 ns). */
const WS_THRESHOLD_NS = 600;
/** Tiempo a nivel bajo que da por terminada una trama (la hoja pide más de 50 µs). */
const WS_RESET_US = 50;

class Ws2812 implements Peripheral {
  readonly componentId: string;
  readonly #count: number;
  #pixels: string[];
  #bits: number[] = [];
  #rise = -1;
  #lastFall = -1;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
    this.#count = Math.max(1, Math.round(binding.params['count'] ?? 8));
    this.#pixels = Array.from({ length: this.#count }, () => '#000000');
    const link = host.link('DIN');
    if (!link) return;
    const chip = link.chip;
    const ns = (cycles: number): number => (cycles * 1e9) / chip.board.clockHz;
    chip.watchPin(link.pin, (mode, cycles) => {
      if (mode === 'high') {
        if (this.#lastFall >= 0 && ns(cycles - this.#lastFall) > WS_RESET_US * 1000) this.#latch();
        this.#rise = cycles;
      } else if (this.#rise >= 0) {
        this.#bits.push(ns(cycles - this.#rise) > WS_THRESHOLD_NS ? 1 : 0);
        this.#rise = -1;
        this.#lastFall = cycles;
        chip.after(us(chip, WS_RESET_US + 5), () => {
          if (this.#lastFall === cycles) this.#latch();
        });
      }
    });
  }

  /** Reparte los bits recibidos: 24 por LED, en orden verde, rojo, azul. */
  #latch(): void {
    const bits = this.#bits;
    this.#bits = [];
    this.#lastFall = -1;
    const hex = (v: number): string => v.toString(16).padStart(2, '0');
    for (let i = 0; i < this.#count && (i + 1) * 24 <= bits.length; i++) {
      const byte = (k: number): number => bits.slice(i * 24 + k * 8, i * 24 + k * 8 + 8).reduce((a, b) => (a << 1) | b, 0);
      this.#pixels[i] = `#${hex(byte(1))}${hex(byte(0))}${hex(byte(2))}`;
    }
  }

  state(): DeviceState {
    return { pixels: [...this.#pixels] };
  }
}

const FACTORIES: Readonly<Record<PeripheralBinding['device'], new (b: PeripheralBinding, h: PeripheralHost) => Peripheral>> = {
  servo: Servo,
  stepper: Stepper,
  a4988: A4988,
  sonar: Sonar,
  dht11: Dht,
  dht22: Dht,
  ws2812: Ws2812,
  l298n: L298n,
  encoder: Encoder,
  'shift-register': ShiftRegister,
  keypad: Keypad,
  ds18b20: Ds18b20,
  rc522: Rc522,
};

export function createPeripheral(binding: PeripheralBinding, host: PeripheralHost): Peripheral {
  return new FACTORIES[binding.device](binding, host);
}
