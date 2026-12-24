import { FULL_SUN, ProtectionMonitor, R_CLOSED, R_OPEN, RealtimeSolver, controlKey, indicatorValue, sensorResistance, type AnalogCircuit, type Control, type I2cBinding, type McuBinding, type PinDrive, type Protection } from '@elab/analog';
import { AvrChip } from './avr-chip.js';
import { BOARDS, type BoardSpec } from './boards.js';
import type { Chip, ChipHost, DebugCommand, DebugPause, PinMode } from './chip.js';
import type { DebugInfo } from './debug-info.js';
import { Ds3231 } from './ds3231.js';
import { Lcd1602, Lm75, type I2cDevice } from './i2c.js';
import { Mpu6050 } from './mpu6050.js';
import { SignalNets, type PinLink } from './signals.js';
import { Ssd1306 } from './ssd1306.js';
import { LogicCapture, type LogicEdges } from './logic/capture.js';
import { MicroPythonChip } from './micropython/chip.js';
import type { MicroPythonVm } from './micropython/vm.js';
import { WifiNetwork } from './network/wifi.js';
import { WifiPort } from './network/wifi-port.js';
import { MainsMeter } from './mains-meter.js';
import { createPeripheral, type DeviceState, type Peripheral, type PeripheralHost } from './peripherals.js';

/** Estado eléctrico de un pin según su modo y la alimentación de su placa. */
function pinDrive(board: BoardSpec, mode: PinMode, level: number | undefined, vcc: number): PinDrive {
  const { outputOhms, pullupOhms } = board.electrical;
  if (level !== undefined) return { g: 1 / outputOhms, v: level * vcc };
  switch (mode) {
    case 'low':
      return { g: 1 / outputOhms, v: 0 };
    case 'high':
      return { g: 1 / outputOhms, v: vcc };
    case 'pullup':
      return { g: 1 / pullupOhms, v: vcc };
    case 'pulldown':
      return { g: 1 / pullupOhms, v: 0 };
    default:
      // Una entrada sin nada conectado queda a 0 V (lee LOW); en una placa real «flota».
      return { g: 0, v: 0 };
  }
}

/** Cambio de alimentación (V) a partir del cual se recalculan las salidas de un chip suelto. */
const SUPPLY_STEP = 0.02;

/** Tensión mínima de alimentación del LM75 (hoja de datos: de 3,0 a 5,5 V). */
export const LM75_MIN_SUPPLY = 2.7;

/** Tensión de contacto que ya se considera peligrosa (V eficaces). */
export const TOUCH_VOLTS = 50;

export class CosimError extends Error {
  override readonly name = 'CosimError';
}

export interface CosimOptions {
  /** Intervalo de sincronización entre el MCU y el circuito, en segundos simulados. */
  readonly syncSeconds?: number;
  /** Intérprete de MicroPython de cada placa que lo usa (Pico, ESP32), por componentId. */
  readonly micropython?: ReadonlyMap<string, MicroPythonVm>;
  /** Placas con depurador: las de Arduino necesitan la información de su compilación. */
  readonly debug?: ReadonlyMap<string, DebugInfo | true>;
  /** Fecha y hora con la que empiezan los relojes (por defecto, la del ordenador). */
  readonly date?: Date;
}

/** Sin placas no hay flancos que respetar: 100 µs son 167 puntos por ciclo de 60 Hz. */
const MAINS_SYNC_SECONDS = 100e-6;
const DEFAULT_SYNC_SECONDS = 20e-6;
const MAINS_INDICATORS: ReadonlySet<string> = new Set(['load', 'motor3', 'contactor']);

/** Instalación eléctrica sin placas; los demás circuitos conservan el paso fino. */
const isInstallation = (circuit: AnalogCircuit): boolean =>
  (circuit.mcus ?? []).length === 0 && ((circuit.protections ?? []).length > 0 || (circuit.indicators ?? []).some((i) => MAINS_INDICATORS.has(i.kind)));

/** Protección que vigila la co-simulación, con sus contactos cerrados o abiertos. */
interface Guard {
  readonly protection: Protection;
  readonly monitor: ProtectionMonitor;
  closed: boolean;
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
  /** Lo que entrega cada alimentación, en el orden de `circuit.supplies`, y después lo que dan los pines de cada placa. */
  readonly supplies: readonly SupplySample[];
}

/** Medias de una alimentación desde la última instantánea y acumulado desde el arranque. */
export interface SupplySample {
  readonly componentId: string;
  /** Salida de la placa (5V, 3V3); `pins` para la suma de sus pines. */
  readonly pin?: string;
  readonly volts: number;
  /** Negativa si la batería se está cargando. */
  readonly amps: number;
  readonly watts: number;
  /** Energía entregada desde el arranque (J). */
  readonly joules: number;
  /** Carga que le queda a una batería (0 a 1). */
  readonly charge?: number;
}

/** Contador de una alimentación: lo que entrega ahora y lo sumado desde la última instantánea. */
interface SupplyMeter {
  now: { readonly volts: number; readonly amps: number };
  volts: number;
  coulombs: number;
  joules: number;
  /** Energía de las instantáneas anteriores (J). */
  total: number;
}

interface Mcu {
  readonly binding: McuBinding;
  readonly chip: Chip;
  readonly modes: Map<string, PinMode>;
  readonly analog: Map<string, number>;
  readonly levels: Map<string, boolean>;
  /** Alimentación con la que se calcularon las salidas. */
  vcc: number;
}

/**
 * Co-simulación de una o varias placas con el circuito analógico: cada intervalo de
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
  /** Lecturas por ciclos completos: multímetros en alterna y aparatos de la instalación. */
  readonly #acProbes: MainsMeter;
  readonly #loads: MainsMeter;
  /** Suma de V² de cada carcasa desde la última instantánea. */
  #chassis: number[];
  readonly #guards: ReadonlyMap<string, Guard>;
  /** Mandos de dos posiciones y cómo están. */
  readonly #toggles = new Map<string, boolean>();
  readonly #meters: SupplyMeter[];
  readonly #i2c = new Map<string, I2cDevice>();
  readonly #peripherals: Peripheral[] = [];
  readonly #links = new Map<string, PinLink | undefined>();
  readonly #signals = new SignalNets(
    (net) => this.#linkOf(net),
    (link, level) => this.#setInput(link, level),
  );
  /** Red WiFi simulada, si alguna placa tiene WiFi. */
  readonly network: WifiNetwork | null;
  #capture: { readonly componentId: string; readonly logic: LogicCapture } | null = null;

  constructor(circuit: AnalogCircuit, programs: ReadonlyMap<string, Uint8Array>, options: CosimOptions = {}) {
    this.#circuit = circuit;
    this.#sync = options.syncSeconds ?? (isInstallation(circuit) ? MAINS_SYNC_SECONDS : DEFAULT_SYNC_SECONDS);
    this.#solver = new RealtimeSolver(circuit);
    this.#controls = new Map((circuit.controls ?? []).map((c) => [controlKey(c), c]));
    this.#diodes = circuit.elements.flatMap((e) => (e.kind === 'D' ? [{ name: e.name, componentId: e.componentId, ...(e.part === undefined ? {} : { part: e.part }) }] : []));
    this.#accProbe = circuit.probes.map(() => 0);
    this.#accIndicator = (circuit.indicators ?? []).map(() => 0);
    this.#acProbes = new MainsMeter(circuit, circuit.probes.flatMap((p, i) => (p.meter === 'ac' ? [i] : [])));
    this.#loads = new MainsMeter(circuit, (circuit.indicators ?? []).flatMap((ind, i) => (ind.kind === 'load' ? [i] : [])));
    this.#chassis = (circuit.chassis ?? []).map(() => 0);
    this.#guards = new Map((circuit.protections ?? []).map((protection) => [protection.componentId, { protection, monitor: new ProtectionMonitor(protection), closed: protection.closed }]));
    for (const c of this.#controls.values()) if (c.kind === 'switch' && c.part === undefined) this.#toggles.set(c.componentId, c.closed);
    this.#meters = [...(circuit.supplies ?? []), ...(circuit.mcus ?? [])].map(() => ({ now: { volts: 0, amps: 0 }, volts: 0, coulombs: 0, joules: 0, total: 0 }));
    for (const dev of circuit.i2c ?? []) this.#i2c.set(dev.componentId, this.#i2cDevice(dev, options.date ?? new Date()));
    this.network = (circuit.mcus ?? []).some((m) => BOARDS[m.board]?.wifi) ? new WifiNetwork() : null;
    this.#mcus = (circuit.mcus ?? []).map((binding) => {
      const board = BOARDS[binding.board];
      if (!board) throw new CosimError(`${binding.ref}: la placa «${binding.board}» no está soportada.`);
      const program = programs.get(binding.componentId);
      if (!program) throw new CosimError(`${binding.ref}: no tiene programa cargado.`);
      const chip = this.#createChip(board, binding, program, options);
      return { binding, chip, modes: new Map(), analog: new Map(), levels: new Map(), vcc: board.supply ? 0 : board.electrical.vcc };
    });
    for (const binding of circuit.peripherals ?? []) this.#peripherals.push(createPeripheral(binding, this.#host(binding)));
    this.#applyPins();
  }

  #createChip(board: BoardSpec, binding: McuBinding, program: Uint8Array, options: CosimOptions): Chip {
    const net = (pin: string): string | undefined => binding.nets[pin];
    const { network } = this;
    const host: ChipHost = {
      pinsChanged: () => (this.#portsDirty = true),
      serial: (byte) => this.#serial(binding.componentId).push(byte),
      i2c: (sda, scl) =>
        (this.#circuit.i2c ?? []).flatMap((d) => {
          const device = d.nets.SDA === net(sda) && d.nets.SCL === net(scl) ? this.#i2c.get(d.componentId) : undefined;
          return device ? [device] : [];
        }),
      uart: (tx, byte) => {
        const line = net(tx);
        for (const m of this.#mcus) {
          for (const [pin, n] of Object.entries(m.binding.nets)) {
            if (n === line && !(m.binding === binding && pin === tx)) m.chip.receiveUart(pin, byte);
          }
        }
      },
      connected: (a, b) => net(a) !== undefined && net(a) === net(b),
      ...(network && board.wifi ? { wifi: (timeline) => new WifiPort(network, network.addRadio(binding.componentId, timeline)) } : {}),
    };
    const debug = options.debug?.get(binding.componentId);
    if (board.language === 'arduino') return new AvrChip(board, program, host, debug === true ? undefined : debug);
    const vm = options.micropython?.get(binding.componentId);
    if (!vm) throw new CosimError(`${binding.ref}: falta el intérprete de MicroPython.`);
    return new MicroPythonChip(board, program, host, vm, debug !== undefined);
  }

  /** Pin de placa que está en una red, si lo hay. No cambia durante la ejecución y se pregunta en cada flanco. */
  #linkOf(net: string): PinLink | undefined {
    if (!this.#links.has(net)) this.#links.set(net, this.#findLink(net));
    return this.#links.get(net);
  }

  #findLink(net: string): PinLink | undefined {
    for (const m of this.#mcus) {
      const pin = Object.entries(m.binding.nets).find(([, n]) => n === net)?.[0];
      if (pin !== undefined && m.chip.pinMode(pin) !== undefined) return { chip: m.chip, pin };
    }
    return undefined;
  }

  /** Nivel exacto en un pin de entrada, sin esperar a que se resuelva el circuito. */
  #setInput(link: PinLink, level: boolean): void {
    this.#mcus.find((m) => m.chip === link.chip)?.levels.set(link.pin, level);
    link.chip.setInput(link.pin, level);
  }

  /** Hora exacta: la de la placa que ejecuta su programa, dentro del intervalo en curso. */
  #now(): number {
    const chip = this.#mcus[0]?.chip;
    return chip ? chip.cycles / chip.board.clockHz : this.#time;
  }

  /** Acceso de un periférico a sus redes: pin de placa en la misma red, tensión y conducción. */
  #host(binding: NonNullable<AnalogCircuit['peripherals']>[number]): PeripheralHost {
    const volts = (pin: string): number => {
      const net = binding.nets[pin];
      return net === undefined ? 0 : this.#solver.voltage(net);
    };
    const read = (pin: string) => (): boolean => volts(pin) - volts('GND') > (volts('VCC') - volts('GND')) / 2;
    return {
      link: (pin) => {
        const net = binding.nets[pin];
        return net === undefined ? undefined : this.#linkOf(net);
      },
      volts,
      drive: (pin, drive) => {
        const element = binding.drivers[pin];
        if (element !== undefined) this.#solver.setPin(element, drive);
      },
      resist: (contact, ohms) => {
        const element = binding.drivers[contact];
        if (element !== undefined) this.#solver.setResistance(element, ohms);
      },
      now: () => this.#now(),
      setInput: (link, level) => this.#setInput(link, level),
      watch: (pin, listener) => {
        const net = binding.nets[pin];
        if (net !== undefined) this.#signals.watch(net, read(pin), listener);
      },
      level: (pin) => {
        const net = binding.nets[pin];
        return net !== undefined && this.#signals.level(net, read(pin));
      },
      output: (pin, level) => {
        const net = binding.nets[pin];
        if (net === undefined) return;
        if (level === null) this.#signals.release(net);
        else this.#signals.output(net, level);
      },
    };
  }

  get time(): number {
    return this.#time;
  }

  get solves(): number {
    return this.#solver.solves;
  }

  /** Avanza `seconds` de tiempo simulado, o hasta que el depurador detenga un programa. */
  run(seconds: number): void {
    const end = this.#time + seconds;
    while (this.#time < end - 1e-15) {
      const dt = Math.min(this.#sync, end - this.#time);
      const t = this.#time + dt;
      for (const m of this.#mcus) this.#runChip(m, Math.round(t * m.chip.board.clockHz));
      // Con un programa detenido se para todo: al seguir, se repite este mismo intervalo.
      if (this.#mcus.some((m) => m.chip.debug?.paused)) return;
      const pinsChanged = this.#portsDirty && this.#applyPins();
      this.#solver.advance(dt);
      this.#time = t;
      // Solo hay que releer tensiones si el circuito se volvió a resolver o un pin cambió de modo.
      if (pinsChanged || this.#solver.solves !== this.#seenSolve) {
        this.#seenSolve = this.#solver.solves;
        this.#readBack();
        this.#refreshReadings();
      }
      this.#guard(dt);
      this.#signals.poll();
      for (const p of this.#peripherals) p.sync?.();
      for (const d of this.#i2c.values()) d.sync?.();
      for (const m of this.#mcus) m.chip.pump();
      this.#accumulate(dt);
    }
  }

  #runChip(m: Mcu, target: number): void {
    const { supply } = m.chip.board;
    if (supply && this.#solver.voltage(m.binding.nets[supply.pin] ?? '') < supply.minVolts) m.chip.holdReset(target);
    else m.chip.runUntil(target);
  }

  // ───────────────────────── Depurador ─────────────────────────

  #debugger(componentId: string): Chip['debug'] {
    return this.#mcus.find((m) => m.binding.componentId === componentId)?.chip.debug ?? null;
  }

  setBreakpoints(componentId: string, lines: readonly number[]): void {
    this.#debugger(componentId)?.setBreakpoints(lines);
  }

  debugCommand(componentId: string, command: DebugCommand): void {
    this.#debugger(componentId)?.command(command);
  }

  /** Placa cuyo programa está detenido y dónde, o null si todas corren. */
  get paused(): (DebugPause & { readonly componentId: string }) | null {
    for (const m of this.#mcus) {
      const pause = m.chip.debug?.paused;
      if (pause) return { ...pause, componentId: m.binding.componentId };
    }
    return null;
  }

  // ───────────────────────── Analizador lógico ─────────────────────────

  /** Empieza a registrar los flancos de los pines de una placa (o deja de hacerlo, con null). */
  captureLogic(componentId: string | null): void {
    if (this.#capture?.componentId === componentId) return;
    this.#capture?.logic.stop();
    const chip = this.#mcus.find((m) => m.binding.componentId === componentId)?.chip;
    this.#capture = chip && componentId !== null ? { componentId, logic: new LogicCapture(chip) } : null;
  }

  /** Flancos registrados desde la última llamada. */
  takeLogic(): (LogicEdges & { readonly componentId: string }) | null {
    return this.#capture && { componentId: this.#capture.componentId, ...this.#capture.logic.take() };
  }

  /** Pulsa o suelta un pulsador; abre o cierra un interruptor. `componentId` puede ser `id:parte`. */
  setClosed(componentId: string, closed: boolean): void {
    const c = this.#controls.get(componentId);
    if (c?.kind !== 'button' && c?.kind !== 'switch') return;
    const guard = this.#guards.get(componentId);
    if (guard) {
      // Un relé de sobrecarga solo tiene botón de rearme; los demás se abren y cierran a mano.
      if (closed || guard.protection.kind !== 'overload') this.#setGuard(guard, closed);
      return;
    }
    if (this.#toggles.has(componentId)) this.#toggles.set(componentId, closed);
    for (const contact of [c, ...(c.also ?? [])]) this.#solver.setResistance(contact.element, closed !== (contact.inverted === true) ? R_CLOSED : R_OPEN);
    if (c.part !== undefined) this.#peripherals.find((p) => p.componentId === c.componentId)?.setClosed?.(c.part, closed);
  }

  /** Cierra (rearmando) o abre los contactos de una protección. */
  #setGuard(guard: Guard, closed: boolean): void {
    const { protection, monitor } = guard;
    if (closed) monitor.reset();
    guard.closed = closed;
    const ohms = protection.kind === 'overload' ? R_CLOSED : (protection.poles[0]?.ohms ?? R_CLOSED);
    for (const e of protection.opens) this.#solver.setResistance(e, closed ? ohms : R_OPEN);
    for (const e of protection.closes) this.#solver.setResistance(e, closed ? R_OPEN : ohms);
  }

  /** Corriente de cada protección en este paso; la que se pasa, se dispara. */
  #guard(dt: number): void {
    for (const g of this.#guards.values()) {
      if (!g.closed) continue;
      const amps = g.protection.poles.map((p) => (this.#solver.voltage(p.a) - this.#solver.voltage(p.b)) / p.ohms);
      if (g.monitor.step(dt, amps)) this.#setGuard(g, false);
    }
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
    const i2c = this.#i2c.get(c.componentId);
    const device = this.#peripherals.find((p) => p.componentId === c.componentId);
    if (i2c?.setValue) i2c.setValue(c.part, value);
    else if (device?.setValue) device.setValue(c.part, value);
    else if (c.element !== undefined && c.sensor.kind === 'solar') this.#solver.setCurrent(c.element, (c.sensor.isc * value) / FULL_SUN);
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
    for (const m of this.#mcus) {
      for (const [pin, mode] of m.modes) pins[`${m.binding.componentId}:${pin}`] = mode;
      // El LED de la Pico va a un pin que no sale al borde de la placa.
      const led = m.chip.board.ledPin;
      if (led !== undefined) pins[`${m.binding.componentId}:${led}`] = m.chip.pinMode(led) ?? 'input';
    }
    const span = this.#accTime;
    const diodeCurrents: Record<string, number> = {};
    for (const d of this.#diodes) {
      const avg = span > 0 ? (this.#accDiode.get(d.name) ?? 0) / span : this.#solver.diodeCurrent(d.name);
      diodeCurrents[d.componentId] = (diodeCurrents[d.componentId] ?? 0) + avg;
      if (d.part !== undefined) diodeCurrents[`${d.componentId}:${d.part}`] = avg;
    }
    const probes = this.#circuit.probes.map((p, i) => (p.meter === 'ac' ? this.#acProbes.rms(i) : span > 0 ? (this.#accProbe[i] ?? 0) / span : this.#probe(p)));
    const indicators: Record<string, number> = {};
    (this.#circuit.indicators ?? []).forEach((ind, i) => {
      const average = span > 0 ? (this.#accIndicator[i] ?? 0) / span : this.#indicator(ind);
      indicators[ind.componentId] = ind.kind === 'load' ? this.#loads.mean(i) : average;
    });
    this.#accTime = 0;
    this.#accDiode.clear();
    this.#accProbe = this.#circuit.probes.map(() => 0);
    this.#accIndicator = this.#accIndicator.map(() => 0);
    const devices: Record<string, DeviceState> = {};
    for (const p of this.#peripherals) devices[p.componentId] = p.state();
    for (const [id, dev] of this.#i2c) if (dev.view) devices[id] = dev.view();
    for (const [id, closed] of this.#toggles) devices[id] = { ...devices[id], closed };
    for (const [id, g] of this.#guards) devices[id] = { closed: g.closed, protection: { trip: g.monitor.trip, heat: g.monitor.heat } };
    (this.#circuit.chassis ?? []).forEach((c, i) => {
      const volts = span > 0 ? Math.sqrt((this.#chassis[i] ?? 0) / span) : 0;
      if (volts > TOUCH_VOLTS) devices[c.componentId] = { ...devices[c.componentId], chassisVolts: volts };
    });
    this.#chassis = this.#chassis.map(() => 0);
    return { time: this.#time, pins, diodeCurrents, probes, indicators, devices, supplies: this.#takeSupplies(span) };
  }

  #takeSupplies(span: number): SupplySample[] {
    const { supplies = [], mcus = [] } = this.#circuit;
    return this.#meters.map((m, i): SupplySample => {
      const supply = supplies[i];
      const sample = {
        componentId: supply?.componentId ?? mcus[i - supplies.length]?.componentId ?? '',
        ...(supply ? (supply.pin === undefined ? {} : { pin: supply.pin }) : { pin: 'pins' }),
        volts: span > 0 ? m.volts / span : m.now.volts,
        amps: span > 0 ? m.coulombs / span : m.now.amps,
        watts: span > 0 ? m.joules / span : m.now.volts * m.now.amps,
        joules: m.total + m.joules,
        ...(supply?.battery ? { charge: Math.min(1, Math.max(0, this.#solver.voltage(supply.battery.charge))) } : {}),
      };
      m.total += m.joules;
      m.volts = m.coulombs = m.joules = 0;
      return sample;
    });
  }

  /** Corriente que sacan de la alimentación de la placa sus pines en alto (y sus pull-up). */
  #pinSupply(m: Mcu): { volts: number; amps: number } {
    let amps = 0;
    for (const pin of Object.keys(m.binding.drivers)) {
      const mode = m.modes.get(pin);
      const level = m.analog.get(pin);
      if (level === undefined && mode !== 'high' && mode !== 'pullup') continue;
      const drive = pinDrive(m.chip.board, mode ?? 'input', level, m.vcc);
      amps += Math.max(0, drive.g * (drive.v - this.#solver.voltage(m.binding.nets[pin] ?? '')));
    }
    return { volts: m.vcc, amps };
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

  /** Aplica al circuito los pines que cambiaron de estado; devuelve si alguno cambió. */
  #applyPins(): boolean {
    this.#portsDirty = false;
    let changed = false;
    for (const m of this.#mcus) {
      for (const [pin, driver] of Object.entries(m.binding.drivers)) {
        const mode = m.chip.pinMode(pin) ?? 'input';
        const level = m.chip.pinLevel(pin);
        if (m.modes.get(pin) === mode && m.analog.get(pin) === level) continue;
        m.modes.set(pin, mode);
        if (level === undefined) m.analog.delete(pin);
        else m.analog.set(pin, level);
        this.#solver.setPin(driver, pinDrive(m.chip.board, mode, level, m.vcc));
        changed = true;
      }
    }
    return changed;
  }

  /** Las salidas de un chip suelto siguen a su alimentación (una pila, un regulador...). */
  #followSupply(m: Mcu): void {
    const { supply } = m.chip.board;
    if (!supply) return;
    const vcc = Math.max(0, this.#solver.voltage(m.binding.nets[supply.pin] ?? ''));
    if (Math.abs(vcc - m.vcc) < SUPPLY_STEP) return;
    m.vcc = vcc;
    m.modes.clear();
    this.#portsDirty = true;
  }

  #readBack(): void {
    for (const m of this.#mcus) {
      this.#followSupply(m);
      const { rising, falling } = m.chip.board.electrical;
      for (const [pin, net] of Object.entries(m.binding.nets)) {
        const v = this.#solver.voltage(net);
        m.chip.setAnalog(pin, v);
        const mode = m.modes.get(pin);
        if (mode === 'low' || mode === 'high' || mode === undefined) continue;
        const was = m.levels.get(pin) ?? false;
        const high = v > (was ? falling : rising) * m.vcc;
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

  #i2cDevice(dev: I2cBinding, date: Date): I2cDevice {
    const powered = () => this.#solver.voltage(dev.nets.VCC) - this.#solver.voltage(dev.nets.GND) >= LM75_MIN_SUPPLY;
    switch (dev.device) {
      case 'lcd1602':
        return new Lcd1602(dev.address, powered);
      case 'ssd1306':
        return new Ssd1306(dev.address, powered);
      case 'mpu6050': {
        const { AD0 } = dev.nets;
        const alternate = () => AD0 !== undefined && this.#solver.voltage(AD0) - this.#solver.voltage(dev.nets.GND) > 1.6;
        return new Mpu6050({ roll: dev.params?.['roll'] ?? 0, pitch: dev.params?.['pitch'] ?? 0 }, { powered, alternate, now: () => this.#now() });
      }
      case 'ds3231': {
        const sqw = dev.drivers?.['SQW'];
        return new Ds3231(dev.params?.['set'] === 0 ? null : date, dev.temperature, {
          powered,
          now: () => this.#now(),
          sqw: (low) => {
            if (sqw !== undefined) this.#solver.setPin(sqw, low ? { g: 1 / 50, v: 0 } : { g: 0, v: 0 });
          },
        });
      }
      default:
        return new Lm75(dev.address, dev.temperature, powered);
    }
  }

  #refreshReadings(): void {
    this.#diodeNow = this.#diodes.map((d) => this.#solver.diodeCurrent(d.name));
    this.#probeNow = this.#circuit.probes.map((p) => this.#probe(p));
    this.#indicatorNow = (this.#circuit.indicators ?? []).map((ind) => this.#indicator(ind));
    const supplies = this.#circuit.supplies ?? [];
    this.#meters.forEach((meter, i) => {
      const s = supplies[i];
      const mcu = this.#mcus[i - supplies.length];
      if (s) meter.now = { volts: this.#solver.voltage(s.plus) - this.#solver.voltage(s.minus), amps: -this.#solver.branchCurrent(s.element) };
      else if (mcu) meter.now = this.#pinSupply(mcu);
    });
  }

  #accumulate(dt: number): void {
    this.#accTime += dt;
    this.#diodes.forEach((d, i) => this.#accDiode.set(d.name, (this.#accDiode.get(d.name) ?? 0) + (this.#diodeNow[i] ?? 0) * dt));
    this.#acProbes.add(dt, this.#probeNow);
    this.#loads.add(dt, this.#indicatorNow);
    (this.#circuit.chassis ?? []).forEach((c, i) => (this.#chassis[i] = (this.#chassis[i] ?? 0) + this.#solver.voltage(c.net) ** 2 * dt));
    for (let i = 0; i < this.#probeNow.length; i++) this.#accProbe[i] = (this.#accProbe[i] ?? 0) + (this.#probeNow[i] ?? 0) * dt;
    for (let i = 0; i < this.#indicatorNow.length; i++) this.#accIndicator[i] = (this.#accIndicator[i] ?? 0) + (this.#indicatorNow[i] ?? 0) * dt;
    for (const m of this.#meters) {
      m.volts += m.now.volts * dt;
      m.coulombs += m.now.amps * dt;
      m.joules += m.now.volts * m.now.amps * dt;
    }
  }
}
