import { R_CLOSED, R_OPEN, RealtimeSolver, controlKey, indicatorValue, sensorResistance, type AnalogCircuit, type Control, type I2cBinding, type McuBinding, type PinDrive } from '@elab/analog';
import { BOARDS } from './boards.js';
import { I2cBus, Lcd1602, Lm75, type I2cDevice } from './i2c.js';
import { createPeripheral, type DeviceState, type Peripheral, type PeripheralHost } from './peripherals.js';
import { Atmega328, type PinMode } from './mcu.js';

/**
 * Modelo eléctrico de un pin del ATmega328P a 5 V (hoja de datos, valores típicos):
 * - salida: unos 25 Ω de resistencia interna hacia 0 V o 5 V;
 * - pull-up interna entre 20 y 50 kΩ (se usa 35 kΩ);
 * - entrada: disparador con histéresis; sube por encima de 2,6 V y baja por debajo de 2,2 V.
 * Una entrada sin nada conectado queda a 0 V (lee LOW); en una placa real «flota».
 */
export const PIN_ELECTRICAL = { vcc: 5, outputOhms: 25, pullupOhms: 35_000, risingVolts: 2.6, fallingVolts: 2.2 } as const;

const DRIVES: Readonly<Record<PinMode, PinDrive>> = {
  low: { g: 1 / PIN_ELECTRICAL.outputOhms, v: 0 },
  high: { g: 1 / PIN_ELECTRICAL.outputOhms, v: PIN_ELECTRICAL.vcc },
  input: { g: 0, v: 0 },
  pullup: { g: 1 / PIN_ELECTRICAL.pullupOhms, v: PIN_ELECTRICAL.vcc },
};

/** Tensión mínima de alimentación del LM75 (hoja de datos: de 3,0 a 5,5 V). */
export const LM75_MIN_SUPPLY = 2.7;

export class CosimError extends Error {
  override readonly name = 'CosimError';
}

export interface CosimOptions {
  /** Intervalo de sincronización entre el MCU y el circuito, en segundos simulados. */
  readonly syncSeconds?: number;
}

/** Medias desde la última instantánea: así un LED con PWM se ve con su brillo medio. */
export interface CosimSnapshot {
  readonly time: number;
  /** `componentId:pin` -> modo actual del pin. */
  readonly pins: Readonly<Record<string, PinMode>>;
  /** componentId del LED o diodo -> corriente media (A). */
  readonly diodeCurrents: Readonly<Record<string, number>>;
  /** Índice de sonda -> valor medio (V o A). */
  readonly probes: readonly number[];
  /** componentId del actuador -> valor medio (rpm de un motor, voltios de un zumbador). */
  readonly indicators: Readonly<Record<string, number>>;
  /** Estado de los periféricos (servo, paso a paso, LCD, tira de LED…) por componentId. */
  readonly devices: Readonly<Record<string, DeviceState>>;
}

interface Mcu {
  readonly binding: McuBinding;
  readonly chip: Atmega328;
  readonly modes: Map<string, PinMode>;
  readonly levels: Map<string, boolean>;
}

/**
 * Co-simulación de uno o varios Arduino con el circuito analógico: cada intervalo de
 * sincronización ejecuta los ciclos de CPU que le corresponden, aplica el estado de los
 * pines al circuito, avanza el solver MNA y devuelve a los pines de entrada y al
 * conversor analógico las tensiones resultantes.
 */
export class ArduinoSimulation {
  readonly #circuit: AnalogCircuit;
  readonly #solver: RealtimeSolver;
  readonly #mcus: Mcu[];
  readonly #sync: number;
  readonly #controls: ReadonlyMap<string, Control>;
  readonly #serialOut = new Map<string, number[]>();
  readonly #diodes: readonly { name: string; componentId: string; part?: string }[];
  #time = 0;
  /** Algún puerto cambió desde la última vez que se aplicaron los pines. */
  #portsDirty = true;
  /** Solución del circuito con la que se calcularon las lecturas en caché. */
  #seenSolve = -1;
  #diodeNow: number[] = [];
  #probeNow: number[] = [];
  #indicatorNow: number[] = [];
  #accTime = 0;
  readonly #accDiode = new Map<string, number>();
  #accProbe: number[];
  #accIndicator: number[];
  readonly #i2c = new Map<string, I2cDevice>();
  readonly #peripherals: Peripheral[] = [];

  constructor(circuit: AnalogCircuit, programs: ReadonlyMap<string, Uint8Array>, options: CosimOptions = {}) {
    this.#circuit = circuit;
    this.#sync = options.syncSeconds ?? 20e-6;
    this.#solver = new RealtimeSolver(circuit);
    this.#controls = new Map((circuit.controls ?? []).map((c) => [controlKey(c), c]));
    this.#diodes = circuit.elements.flatMap((e) => (e.kind === 'D' ? [{ name: e.name, componentId: e.componentId, ...(e.part === undefined ? {} : { part: e.part }) }] : []));
    this.#accProbe = circuit.probes.map(() => 0);
    this.#accIndicator = (circuit.indicators ?? []).map(() => 0);
    for (const dev of circuit.i2c ?? []) this.#i2c.set(dev.componentId, this.#i2cDevice(dev));
    this.#mcus = (circuit.mcus ?? []).map((binding) => {
      const board = BOARDS[binding.board];
      if (!board) throw new CosimError(`${binding.ref}: la placa «${binding.board}» no está soportada.`);
      const flash = programs.get(binding.componentId);
      if (!flash) throw new CosimError(`${binding.ref}: no tiene programa cargado.`);
      const chip = new Atmega328(board, flash);
      for (const port of Object.values(chip.ports)) port.addListener(() => (this.#portsDirty = true));
      chip.usart.onByteTransmit = (b) => this.#serial(binding.componentId).push(b);
      // Dispositivos I2C cuyos SDA y SCL van a los pines del TWI de esta placa.
      const sda = binding.nets[board.i2c.sda];
      const scl = binding.nets[board.i2c.scl];
      const devices = (circuit.i2c ?? []).filter((d) => d.nets.SDA === sda && d.nets.SCL === scl).flatMap((d) => {
        const dev = this.#i2c.get(d.componentId);
        return dev ? [dev] : [];
      });
      chip.peripherals.twi.eventHandler = new I2cBus(chip.peripherals.twi, devices);
      return { binding, chip, modes: new Map(), levels: new Map() };
    });
    for (const binding of circuit.peripherals ?? []) this.#peripherals.push(createPeripheral(binding, this.#host(binding)));
    this.#applyPins();
  }

  /** Acceso de un periférico a sus redes: pin de placa en la misma red, tensión y conducción. */
  #host(binding: NonNullable<AnalogCircuit['peripherals']>[number]): PeripheralHost {
    return {
      link: (pin) => {
        const net = binding.nets[pin];
        if (net === undefined) return undefined;
        for (const m of this.#mcus) {
          const boardPin = Object.entries(m.binding.nets).find(([, n]) => n === net)?.[0];
          if (boardPin !== undefined && m.chip.pinMode(boardPin) !== undefined) return { chip: m.chip, pin: boardPin };
        }
        return undefined;
      },
      volts: (pin) => {
        const net = binding.nets[pin];
        return net === undefined ? 0 : this.#solver.voltage(net);
      },
      drive: (pin, drive) => {
        const element = binding.drivers[pin];
        if (element !== undefined) this.#solver.setPin(element, drive);
      },
    };
  }

  get time(): number {
    return this.#time;
  }

  get solves(): number {
    return this.#solver.solves;
  }

  /** Avanza `seconds` de tiempo simulado. */
  run(seconds: number): void {
    const end = this.#time + seconds;
    while (this.#time < end - 1e-15) {
      const dt = Math.min(this.#sync, end - this.#time);
      const t = this.#time + dt;
      for (const m of this.#mcus) m.chip.runUntil(Math.round(t * m.chip.board.clockHz));
      const pinsChanged = this.#portsDirty && this.#applyPins();
      this.#solver.advance(dt);
      this.#time = t;
      // Solo hay que releer tensiones si el circuito se volvió a resolver o un pin cambió de modo.
      if (pinsChanged || this.#solver.solves !== this.#seenSolve) {
        this.#seenSolve = this.#solver.solves;
        this.#readBack();
        this.#refreshReadings();
      }
      for (const p of this.#peripherals) p.sync?.();
      for (const m of this.#mcus) m.chip.pump();
      this.#accumulate(dt);
    }
  }

  /** Pulsa o suelta un pulsador; abre o cierra un interruptor. `componentId` puede ser `id:parte`. */
  setClosed(componentId: string, closed: boolean): void {
    const c = this.#controls.get(componentId);
    if (c?.kind !== 'button' && c?.kind !== 'switch') return;
    this.#solver.setResistance(c.element, closed ? R_CLOSED : R_OPEN);
  }

  /** Mueve el cursor de un potenciómetro (0 a 1). */
  setPosition(componentId: string, position: number): void {
    const c = this.#controls.get(componentId);
    if (c?.kind === 'pot') this.#solver.setPot(c.elements, c.total, position);
  }

  /** Cambia la magnitud que mide un sensor: lx de una LDR, °C de un termistor o de un LM75. */
  setSensor(componentId: string, value: number): void {
    const c = this.#controls.get(componentId);
    if (c?.kind !== 'sensor') return;
    const lm75 = this.#i2c.get(c.componentId);
    const device = this.#peripherals.find((p) => p.componentId === c.componentId);
    if (lm75 instanceof Lm75) lm75.temperature = value;
    else if (device?.setValue) device.setValue(c.part, value);
    else if (c.element !== undefined) this.#solver.setResistance(c.element, sensorResistance(c.sensor, value));
  }

  /** Envía bytes al puerto serie de una placa. */
  serialWrite(componentId: string, bytes: Iterable<number>): void {
    this.#mcus.find((m) => m.binding.componentId === componentId)?.chip.writeSerial(bytes);
  }

  /** Bytes que cada placa ha enviado por el puerto serie desde la última llamada. */
  takeSerial(): Map<string, Uint8Array> {
    const out = new Map<string, Uint8Array>();
    for (const [id, bytes] of this.#serialOut) if (bytes.length > 0) out.set(id, Uint8Array.from(bytes.splice(0)));
    return out;
  }

  /** Estado actual y medias desde la instantánea anterior (que se reinician). */
  snapshot(): CosimSnapshot {
    const pins: Record<string, PinMode> = {};
    for (const m of this.#mcus) for (const [pin, mode] of m.modes) pins[`${m.binding.componentId}:${pin}`] = mode;
    const span = this.#accTime;
    const diodeCurrents: Record<string, number> = {};
    for (const d of this.#diodes) {
      const avg = span > 0 ? (this.#accDiode.get(d.name) ?? 0) / span : this.#solver.diodeCurrent(d.name);
      diodeCurrents[d.componentId] = (diodeCurrents[d.componentId] ?? 0) + avg;
      if (d.part !== undefined) diodeCurrents[`${d.componentId}:${d.part}`] = avg;
    }
    const probes = this.#circuit.probes.map((p, i) => (span > 0 ? (this.#accProbe[i] ?? 0) / span : this.#probe(p)));
    const indicators: Record<string, number> = {};
    (this.#circuit.indicators ?? []).forEach((ind, i) => {
      indicators[ind.componentId] = span > 0 ? (this.#accIndicator[i] ?? 0) / span : this.#indicator(ind);
    });
    this.#accTime = 0;
    this.#accDiode.clear();
    this.#accProbe = this.#circuit.probes.map(() => 0);
    this.#accIndicator = this.#accIndicator.map(() => 0);
    const devices: Record<string, DeviceState> = {};
    for (const p of this.#peripherals) devices[p.componentId] = p.state();
    for (const [id, dev] of this.#i2c) if (dev instanceof Lcd1602) devices[id] = dev.view();
    return { time: this.#time, pins, diodeCurrents, probes, indicators, devices };
  }

  /** Tensión instantánea de una red (para pruebas e inspección). */
  voltage(net: string): number {
    return this.#solver.voltage(net);
  }

  #serial(componentId: string): number[] {
    let list = this.#serialOut.get(componentId);
    if (!list) {
      list = [];
      this.#serialOut.set(componentId, list);
    }
    return list;
  }

  /** Aplica al circuito los pines que cambiaron de modo; devuelve si alguno cambió. */
  #applyPins(): boolean {
    this.#portsDirty = false;
    let changed = false;
    for (const m of this.#mcus) {
      for (const [pin, driver] of Object.entries(m.binding.drivers)) {
        const mode = m.chip.pinMode(pin) ?? 'input';
        if (m.modes.get(pin) === mode) continue;
        m.modes.set(pin, mode);
        this.#solver.setPin(driver, DRIVES[mode]);
        changed = true;
      }
    }
    return changed;
  }

  #readBack(): void {
    for (const m of this.#mcus) {
      for (const [pin, net] of Object.entries(m.binding.nets)) {
        const v = this.#solver.voltage(net);
        m.chip.setAnalog(pin, v);
        const mode = m.modes.get(pin);
        if (mode !== 'input' && mode !== 'pullup') continue;
        const was = m.levels.get(pin) ?? false;
        const high = was ? v > PIN_ELECTRICAL.fallingVolts : v > PIN_ELECTRICAL.risingVolts;
        if (high !== was || !m.levels.has(pin)) {
          m.levels.set(pin, high);
          m.chip.setInput(pin, high);
        }
      }
    }
  }

  #probe(p: AnalogCircuit['probes'][number]): number {
    return p.kind === 'current' ? this.#solver.branchCurrent(p.element) : this.#solver.voltage(p.plus) - this.#solver.voltage(p.minus);
  }

  #indicator(ind: NonNullable<AnalogCircuit['indicators']>[number]): number {
    return indicatorValue(ind, this.#solver.voltage(ind.plus) - this.#solver.voltage(ind.minus));
  }

  #i2cDevice(dev: I2cBinding): I2cDevice {
    const powered = () => this.#solver.voltage(dev.nets.VCC) - this.#solver.voltage(dev.nets.GND) >= LM75_MIN_SUPPLY;
    return dev.device === 'lcd1602' ? new Lcd1602(dev.address, powered) : new Lm75(dev.address, dev.temperature, powered);
  }

  #refreshReadings(): void {
    this.#diodeNow = this.#diodes.map((d) => this.#solver.diodeCurrent(d.name));
    this.#probeNow = this.#circuit.probes.map((p) => this.#probe(p));
    this.#indicatorNow = (this.#circuit.indicators ?? []).map((ind) => this.#indicator(ind));
  }

  #accumulate(dt: number): void {
    this.#accTime += dt;
    this.#diodes.forEach((d, i) => this.#accDiode.set(d.name, (this.#accDiode.get(d.name) ?? 0) + (this.#diodeNow[i] ?? 0) * dt));
    for (let i = 0; i < this.#probeNow.length; i++) this.#accProbe[i] = (this.#accProbe[i] ?? 0) + (this.#probeNow[i] ?? 0) * dt;
    for (let i = 0; i < this.#indicatorNow.length; i++) this.#accIndicator[i] = (this.#accIndicator[i] ?? 0) + (this.#indicatorNow[i] ?? 0) * dt;
  }
}
