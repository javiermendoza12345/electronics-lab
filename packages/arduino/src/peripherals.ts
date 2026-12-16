import type { PeripheralBinding, PinDrive } from '@elab/analog';
import type { Atmega328, PinMode } from './mcu.js';

/**
 * Periféricos digitales atendidos con la temporización exacta del microcontrolador: miden
 * los pulsos que escribe el programa (en ciclos de CPU) y responden en el ciclo justo, sin
 * esperar al siguiente intervalo de sincronización con el circuito.
 */

/** Estado visible de un periférico en cada fotograma. */
export interface DeviceState {
  /** Ángulo del eje (servo, paso a paso), en grados. */
  readonly angle?: number;
  /** Bobinas activas del paso a paso (IN1…IN4). */
  readonly coils?: readonly boolean[];
  /** Color de cada LED de una tira WS2812, en #rrggbb. */
  readonly pixels?: readonly string[];
  /** Líneas de texto de una pantalla. */
  readonly lines?: readonly string[];
  readonly backlight?: boolean;
  /** Valor medido (cm, °C…). */
  readonly value?: number;
}

/** Pin de un Arduino al que va un pin del periférico. */
export interface PinLink {
  readonly chip: Atmega328;
  readonly pin: string;
}

/** Lo que un periférico necesita de la co-simulación. */
export interface PeripheralHost {
  /** Pin de placa en la misma red que el pin `pin` del periférico, si lo hay. */
  link(pin: string): PinLink | undefined;
  /** Tensión de la red de un pin del periférico. */
  volts(pin: string): number;
  /** Fija el estado eléctrico de un pin de salida del periférico. */
  drive(pin: string, drive: PinDrive): void;
}

export interface Peripheral {
  readonly componentId: string;
  /** Tras cada intervalo de sincronización, con las tensiones ya resueltas. */
  sync?(): void;
  /** Cambia la magnitud que mide (cm, °C, %HR); `part` distingue varias del mismo sensor. */
  setValue?(part: string | undefined, value: number): void;
  state(): DeviceState;
}

const LOW: PinDrive = { g: 1 / 25, v: 0 };
const HIGH: PinDrive = { g: 1 / 25, v: 5 };
const RELEASED: PinDrive = { g: 0, v: 0 };

const us = (chip: Atmega328, micros: number): number => (micros * chip.board.clockHz) / 1e6;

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

// ───────────────────────── DHT11 ─────────────────────────

/** Duración mínima del pulso de inicio que reconoce el sensor (la hoja pide 18 ms). */
const DHT_START_US = 800;

class Dht11 implements Peripheral {
  readonly componentId: string;
  #temperature: number;
  #humidity: number;

  constructor(binding: PeripheralBinding, host: PeripheralHost) {
    this.componentId = binding.componentId;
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

  /** Humedad entera y decimal, temperatura entera y decimal, y suma de comprobación. */
  #frame(): number[] {
    const h = Math.round(Math.min(100, Math.max(0, this.#humidity)));
    const t = Math.max(0, this.#temperature);
    const ti = Math.floor(t);
    const td = Math.min(9, Math.round((t - ti) * 10));
    const bytes = [h, 0, ti & 0xff, td];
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
  sonar: Sonar,
  dht11: Dht11,
  ws2812: Ws2812,
};

export function createPeripheral(binding: PeripheralBinding, host: PeripheralHost): Peripheral {
  return new FACTORIES[binding.device](binding, host);
}
