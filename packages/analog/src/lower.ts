import type { ComponentDefinition, PropertyValue } from '@elab/component-sdk';
import { pinKey, type Diagnostic, type Netlist } from '@elab/netlist';
import type { ComponentInstance } from '@elab/schema';
import { GROUND, type AnalogCircuit, type Chassis, type Control, type Element, type I2cBinding, type Indicator, type McuBinding, type PeripheralBinding, type Probe, type Protection, type SensorModel, type Supply, type Wave, waveValue } from './ir.js';
import { BJT_MODELS, DIODE_MODELS, LED_MODELS, MOS_MODELS, sensorResistance } from './models.js';
import { EXTRA_LOWERERS } from './lower-extra.js';
import { INSTALLATION_LOWERERS, TRIPPING_KINDS } from './lower-installation.js';
import { POWER_LOWERERS } from './lower-power.js';

/**
 * Elementos analógicos que un componente del catálogo puede declarar en
 * `models.ngspice` / `models.mna` como `{ kind: 'analog', element }`.
 */
export type AnalogElementKind =
  | 'R' | 'POT' | 'C' | 'L' | 'VDC' | 'VSIN' | 'IDC' | 'D' | 'LED' | 'SW' | 'BTN' | 'GND' | 'VM' | 'AM' | 'SCOPE' | 'MCU'
  | 'BJT' | 'MOS' | 'OPAMP' | 'LDR' | 'NTC' | 'MOTOR' | 'BUZZER' | 'BUS' | 'I2C'
  | 'ZENER' | 'BRIDGE' | 'REG' | 'TIMER555' | 'RELAY' | 'XFMR' | 'SEG7' | 'RGB' | 'MATRIX' | 'JOYSTICK' | 'PIR'
  | 'SERVO' | 'STEPPER' | 'A4988' | 'SONAR' | 'DHT' | 'DHT22' | 'NEOPIXEL' | 'LCD_I2C' | 'OLED_I2C'
  | 'L298N' | 'ENCODER' | 'HC595' | 'KEYPAD' | 'MPU6050' | 'DS18B20' | 'DS3231' | 'RC522'
  | 'SCR' | 'TRIAC' | 'OPTO' | 'OPTOTRIAC' | 'BATTERY' | 'SOLAR'
  | 'CVAR' | 'AMANT' | 'FMANT' | 'EARPHONE'
  | 'FGEN' | 'DMM' | 'FUSE'
  | 'SERVICE' | 'BREAKER' | 'RCD' | 'WSWITCH' | 'OUTLET' | 'LAMP' | 'APPLIANCE' | 'CONTACTOR' | 'OVERLOAD' | 'MOTOR3' | 'STATION' | 'PILOT'
  | 'SUBCKT' | 'BLOCK' | 'PORT';

export const ANALOG_ELEMENT_KINDS: ReadonlySet<string> = new Set<AnalogElementKind>([
  'R', 'POT', 'C', 'L', 'VDC', 'VSIN', 'IDC', 'D', 'LED', 'SW', 'BTN', 'GND', 'VM', 'AM', 'SCOPE', 'MCU',
  'BJT', 'MOS', 'OPAMP', 'LDR', 'NTC', 'MOTOR', 'BUZZER', 'BUS', 'I2C',
  'ZENER', 'BRIDGE', 'REG', 'TIMER555', 'RELAY', 'XFMR', 'SEG7', 'RGB', 'MATRIX', 'JOYSTICK', 'PIR',
  'SERVO', 'STEPPER', 'A4988', 'SONAR', 'DHT', 'DHT22', 'NEOPIXEL', 'LCD_I2C', 'OLED_I2C',
  'L298N', 'ENCODER', 'HC595', 'KEYPAD', 'MPU6050', 'DS18B20', 'DS3231', 'RC522',
  'SCR', 'TRIAC', 'OPTO', 'OPTOTRIAC', 'BATTERY', 'SOLAR',
  'CVAR', 'AMANT', 'FMANT', 'EARPHONE',
  'FGEN', 'DMM', 'FUSE',
  'SERVICE', 'BREAKER', 'RCD', 'WSWITCH', 'OUTLET', 'LAMP', 'APPLIANCE', 'CONTACTOR', 'OVERLOAD', 'MOTOR3', 'STATION', 'PILOT',
  'SUBCKT', 'BLOCK', 'PORT',
]);

/** Consumo de un LM75 alimentado (hoja de datos: 0,25 mA típicos), como resistencia a 5 V. */
const LM75_SUPPLY_OHMS = 20_000;

/** Resistencia de un interruptor cerrado y mínima de cada mitad del potenciómetro. */
export const R_CLOSED = 1e-3;
/** Resistencia de un interruptor abierto en tiempo real (la topología no cambia al pulsar). */
export const R_OPEN = 1e12;

/** Tensiones de los pines de alimentación de una placa. */
const BOARD_SUPPLIES: Readonly<Record<string, number>> = { '5V': 5, VBUS: 5, VIN: 5, '3V3': 3.3 };
/** Consumo de un microcontrolador suelto (ATtiny85), como resistencia entre VCC y GND: unos 5 mA a 5 V. */
const CHIP_SUPPLY_OHMS = 1000;

export interface LowerOptions {
  /**
   * Simulación en tiempo real (co-simulación con microcontroladores): los pulsadores,
   * interruptores y potenciómetros quedan como mandos y las placas se admiten.
   */
  readonly realtime?: boolean;
  /**
   * Componentes dañados en una simulación anterior (LED quemado, fusible fundido...): se
   * simulan como un circuito abierto hasta que el usuario los cambia.
   */
  readonly damaged?: ReadonlySet<string>;
}

export interface LowerResult {
  readonly circuit: AnalogCircuit;
  readonly diagnostics: readonly Diagnostic[];
}

/** Tipo de elemento analógico de un componente, o undefined si no tiene modelo. */
export function analogKind(def: ComponentDefinition): AnalogElementKind | undefined {
  const binding = def.models.ngspice ?? def.models.mna;
  const element = binding?.kind === 'analog' ? binding['element'] : undefined;
  return typeof element === 'string' && ANALOG_ELEMENT_KINDS.has(element) ? (element as AnalogElementKind) : undefined;
}

/** Lo que necesita la traducción de un componente concreto. */
export interface LowerContext {
  readonly inst: Netlist['components'][number];
  readonly def: ComponentDefinition;
  readonly kind: AnalogElementKind;
  readonly realtime: boolean;
  /** Protección que se disparó en una simulación anterior y nadie ha rearmado. */
  readonly tripped: boolean;
  readonly base: { readonly componentId: string };
  readonly net: (pin: string) => string;
  readonly num: (key: string) => number;
  readonly name: (letter: string, ref: string) => string;
  /** Diagnóstico de valor imposible en la propiedad indicada. */
  readonly bad: (prop: string) => void;
  readonly out: {
    readonly elements: Element[];
    readonly probes: Probe[];
    readonly controls: Control[];
    readonly mcus: McuBinding[];
    readonly indicators: Indicator[];
    readonly i2c: I2cBinding[];
    readonly peripherals: PeripheralBinding[];
    readonly supplies: Supply[];
    readonly protections: Protection[];
    readonly chassis: Chassis[];
    readonly diagnostics: Diagnostic[];
  };
}

export function lowerPot(c: LowerContext): void {
  const r = c.num('resistance');
  const pos = Math.min(100, Math.max(0, c.num('position'))) / 100;
  if (!(r > 0)) c.bad('resistencia');
  const a = c.name('R', `${c.inst.ref}_a`);
  const b = c.name('R', `${c.inst.ref}_b`);
  c.out.elements.push(
    { ...c.base, kind: 'R', name: a, a: c.net('1'), b: c.net('W'), value: Math.max(R_CLOSED, r * pos) },
    { ...c.base, kind: 'R', name: b, a: c.net('W'), b: c.net('2'), value: Math.max(R_CLOSED, r * (1 - pos)) },
  );
  if (c.realtime) c.out.controls.push({ kind: 'pot', componentId: c.inst.id, elements: [a, b], total: r, position: pos });
}

/** Declara que la pieza alimenta el circuito entre + y − y devuelve el nombre de su fuente. */
function supply(c: LowerContext, kind: Supply['kind']): string {
  const element = c.name('V', c.inst.ref);
  c.out.supplies.push({ componentId: c.inst.id, kind, plus: c.net('+'), minus: c.net('-'), element });
  return element;
}

function lowerSine(c: LowerContext): void {
  const sine = { offset: c.num('offset'), amplitude: c.num('amplitude'), frequency: c.num('frequency'), phaseDeg: c.num('phase') };
  if (!(sine.frequency > 0)) c.bad('frecuencia');
  c.out.elements.push({
    ...c.base,
    kind: 'V',
    name: supply(c, 'ac'),
    p: c.net('+'),
    n: c.net('-'),
    dc: sine.offset + sine.amplitude * Math.sin((sine.phaseDeg * Math.PI) / 180),
    sine,
    ac: { magnitude: sine.amplitude, phaseDeg: sine.phaseDeg },
  });
}

/** Forma de onda de cada opción del generador de funciones. */
const WAVE_SHAPES: Readonly<Record<string, Wave['shape'] | 'sine'>> = {
  senoidal: 'sine',
  cuadrada: 'square',
  triangular: 'triangle',
  'diente de sierra': 'sawtooth',
  barrido: 'sweep',
};

function lowerFunctionGenerator(c: LowerContext): void {
  const shape = WAVE_SHAPES[String(prop(c.def, c.inst, 'shape'))];
  const [frequency, amplitude, offset, duty, sweepTo, sweepTime] = ['frequency', 'amplitude', 'offset', 'duty', 'sweepTo', 'sweepTime'].map((k) => c.num(k)) as [number, number, number, number, number, number];
  if (!shape) return c.bad('forma de onda');
  if (!(frequency > 0)) return c.bad('frecuencia');
  if (!Number.isFinite(amplitude) || !Number.isFinite(offset)) return c.bad('amplitud');
  const base = { ...c.base, kind: 'V' as const, name: supply(c, 'ac'), p: c.net('+'), n: c.net('-'), ac: { magnitude: 1, phaseDeg: 0 } };
  if (shape === 'sine') {
    c.out.elements.push({ ...base, dc: offset, sine: { offset, amplitude, frequency, phaseDeg: 0 } });
    return;
  }
  if (shape === 'square' && !(duty > 0 && duty < 100)) return c.bad('ciclo de trabajo');
  if (shape === 'sweep' && !(sweepTo > 0 && sweepTime > 0)) return c.bad('barrido');
  const wave: Wave = { shape, offset, amplitude, frequency, duty: duty / 100, sweepTo, sweepTime };
  c.out.elements.push({ ...base, dc: waveValue(wave, 0), wave });
}

/** Multímetro: sonda de tensión en paralelo o amperímetro (0 V en serie), con su acoplamiento. */
function lowerMultimeter(c: LowerContext): void {
  const mode = String(prop(c.def, c.inst, 'mode'));
  const meter = mode.includes('alterna') ? 'ac' : 'dc';
  if (mode.startsWith('A')) {
    const name = c.name('V', c.inst.ref);
    c.out.elements.push({ ...c.base, kind: 'V', name, p: c.net('+'), n: c.net('-'), dc: 0 });
    c.out.probes.push({ kind: 'current', componentId: c.inst.id, label: c.inst.ref, element: name, meter });
  } else {
    c.out.probes.push({ kind: 'voltage', componentId: c.inst.id, label: c.inst.ref, plus: c.net('+'), minus: c.net('-'), meter });
  }
}

function lowerDiode(c: LowerContext): void {
  const isLed = c.kind === 'LED';
  const key = String(prop(c.def, c.inst, isLed ? 'color' : 'model'));
  const model = isLed ? LED_MODELS[key] : DIODE_MODELS[key];
  if (!model) {
    c.bad(isLed ? 'color' : 'modelo');
    return;
  }
  c.out.elements.push({ ...c.base, kind: 'D', name: c.name('D', c.inst.ref), a: c.net('A'), k: c.net('K'), model });
}

function lowerSwitch(c: LowerContext): void {
  const closed = c.kind === 'SW' && prop(c.def, c.inst, 'closed') === true;
  if (c.realtime) {
    const name = c.name('R', c.inst.ref);
    c.out.elements.push({ ...c.base, kind: 'R', name, a: c.net('1'), b: c.net('2'), value: closed ? R_CLOSED : R_OPEN });
    c.out.controls.push({ kind: c.kind === 'SW' ? 'switch' : 'button', componentId: c.inst.id, element: name, closed });
  } else if (closed) {
    c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', c.inst.ref), a: c.net('1'), b: c.net('2'), value: R_CLOSED });
  }
}

function lowerMcu(c: LowerContext): void {
  const { inst, def } = c;
  if (!c.realtime) {
    c.out.diagnostics.push({
      source: 'circuit',
      severity: 'error',
      code: 'REALTIME_ONLY',
      message: `${inst.ref}: ${def.name} solo se simula en tiempo real, junto con su programa.`,
      hint: 'Carga un programa en la placa y pulsa Ejecutar.',
      targets: [{ componentId: inst.id }],
    });
    return;
  }
  const nets: Record<string, string> = {};
  const drivers: Record<string, string> = {};
  for (const pin of def.pins.filter((p) => p.ground !== true)) {
    nets[pin.id] = c.net(pin.id);
    const supply = BOARD_SUPPLIES[pin.id];
    if (supply !== undefined) {
      const element = c.name('V', `${inst.ref}_${pin.id}`);
      c.out.elements.push({ ...c.base, kind: 'V', name: element, p: c.net(pin.id), n: GROUND, dc: supply });
      c.out.supplies.push({ componentId: inst.id, kind: 'board', pin: pin.id, plus: c.net(pin.id), minus: GROUND, element });
    } else if (pin.kind === 'power') {
      c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', `${inst.ref}_consumo`), a: c.net(pin.id), b: GROUND, value: CHIP_SUPPLY_OHMS });
    } else {
      const name = c.name('P', `${inst.ref}_${pin.id}`);
      drivers[pin.id] = name;
      c.out.elements.push({ ...c.base, kind: 'P', name, node: c.net(pin.id), pin: pin.id });
    }
  }
  const board = def.models.avr?.['board'];
  c.out.mcus.push({ componentId: inst.id, ref: inst.ref, board: typeof board === 'string' ? board : def.typeId, nets, drivers });
}

function lowerBjt(c: LowerContext): void {
  const model = BJT_MODELS[String(prop(c.def, c.inst, 'model'))];
  if (!model) {
    c.bad('modelo');
    return;
  }
  c.out.elements.push({ ...c.base, kind: 'Q', name: c.name('Q', c.inst.ref), c: c.net('C'), b: c.net('B'), e: c.net('E'), model });
}

function lowerMos(c: LowerContext): void {
  const model = MOS_MODELS[String(prop(c.def, c.inst, 'model'))];
  if (!model) {
    c.bad('modelo');
    return;
  }
  c.out.elements.push({ ...c.base, kind: 'M', name: c.name('M', c.inst.ref), d: c.net('D'), g: c.net('G'), s: c.net('S'), model });
}

function lowerOpamp(c: LowerContext): void {
  const gain = c.num('gain');
  if (!(gain > 0)) c.bad('ganancia');
  c.out.elements.push({
    ...c.base,
    kind: 'OA',
    name: c.name('B', c.inst.ref),
    p: c.net('IN+'),
    n: c.net('IN-'),
    out: c.net('OUT'),
    vcc: c.net('V+'),
    vee: c.net('V-'),
    gain,
  });
}

/** LDR y NTC: una resistencia que depende de la magnitud medida; en tiempo real, con mando. */
function lowerSensor(c: LowerContext): void {
  const ldr = c.kind === 'LDR';
  const sensor: SensorModel = ldr ? { kind: 'ldr', r10: c.num('r10'), gamma: c.num('gamma') } : { kind: 'ntc', r25: c.num('r25'), beta: c.num('beta') };
  const value = c.num(ldr ? 'lux' : 'temperature');
  const r = sensorResistance(sensor, value);
  if (!(r > 0) || !Number.isFinite(r)) {
    c.bad(ldr ? 'iluminación' : 'temperatura');
    return;
  }
  const name = c.name('R', c.inst.ref);
  c.out.elements.push({ ...c.base, kind: 'R', name, a: c.net('1'), b: c.net('2'), value: r });
  if (c.realtime) c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, element: name, sensor, value });
}

/**
 * Motor de CC por su circuito equivalente: R y L del bobinado en serie con la f.c.e.m.,
 * que se modela como un condensador J/Ke² (la inercia) en paralelo con Ke²/b (el
 * rozamiento). Es exacto para un motor lineal: la tensión de ese paralelo es Ke·ω.
 */
function lowerMotor(c: LowerContext): void {
  const [r, l, ke, j, b] = ['resistance', 'inductance', 'ke', 'inertia', 'friction'].map((k) => c.num(k)) as [number, number, number, number, number];
  if (![r, l, ke, j, b].every((v) => v > 0)) {
    c.bad('los parámetros del motor');
    return;
  }
  const coil = `${c.inst.id}~bobinado`;
  const emf = `${c.inst.id}~fcem`;
  const ref = c.inst.ref;
  c.out.elements.push(
    { ...c.base, kind: 'R', name: c.name('R', `${ref}_bobinado`), a: c.net('+'), b: coil, value: r },
    { ...c.base, kind: 'L', name: c.name('L', ref), a: coil, b: emf, value: l, ic: 0 },
    { ...c.base, kind: 'C', name: c.name('C', `${ref}_inercia`), a: emf, b: c.net('-'), value: j / (ke * ke), ic: 0 },
    { ...c.base, kind: 'R', name: c.name('R', `${ref}_rozamiento`), a: emf, b: c.net('-'), value: (ke * ke) / b },
  );
  c.out.indicators.push({ kind: 'motor', componentId: c.inst.id, plus: emf, minus: c.net('-'), ke });
}

function lowerBuzzer(c: LowerContext): void {
  const r = c.num('resistance');
  if (!(r > 0)) c.bad('resistencia');
  c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', c.inst.ref), a: c.net('+'), b: c.net('-'), value: r });
  c.out.indicators.push({ kind: 'buzzer', componentId: c.inst.id, plus: c.net('+'), minus: c.net('-'), minVoltage: c.num('minVoltage') });
}

function lowerI2c(c: LowerContext): void {
  const address = Number.parseInt(String(prop(c.def, c.inst, 'address')), 16);
  const temperature = c.num('temperature');
  if (!Number.isInteger(address)) c.bad('dirección');
  if (!Number.isFinite(temperature)) c.bad('temperatura');
  c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', `${c.inst.ref}_consumo`), a: c.net('VCC'), b: c.net('GND'), value: LM75_SUPPLY_OHMS });
  c.out.i2c.push({
    componentId: c.inst.id,
    ref: c.inst.ref,
    device: 'lm75',
    address,
    nets: { SDA: c.net('SDA'), SCL: c.net('SCL'), VCC: c.net('VCC'), GND: c.net('GND') },
    temperature,
  });
  if (c.realtime) c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, sensor: { kind: 'i2c-temperature' }, value: temperature });
}

/** Pieza con modelo SPICE propio: un subcircuito que solo simula ngspice. */
function lowerSubckt(c: LowerContext): void {
  const binding = c.def.models.ngspice;
  const subckt = binding?.['subckt'];
  const definition = binding?.['definition'];
  const ports = binding?.['ports'];
  if (typeof subckt !== 'string' || typeof definition !== 'string' || !Array.isArray(ports)) {
    c.bad('su modelo SPICE');
    return;
  }
  if (c.realtime) {
    c.out.diagnostics.push({
      source: 'circuit',
      severity: 'error',
      code: 'SPICE_ONLY',
      message: `${c.inst.ref}: ${c.def.name} tiene un modelo SPICE propio y solo se simula con ngspice, no en tiempo real.`,
      hint: 'Usa el punto de operación, el transitorio o la respuesta en frecuencia.',
      targets: [{ componentId: c.inst.id }],
    });
    return;
  }
  const params: Record<string, number> = {};
  for (const p of c.def.properties) {
    const v = c.num(p.key);
    if (!Number.isFinite(v)) c.bad(p.label);
    params[p.key] = v;
  }
  c.out.elements.push({ ...c.base, kind: 'X', name: c.name('X', c.inst.ref), nodes: ports.map((p) => c.net(String(p))), subckt, definition, params });
}

/** Traducción de cada tipo de elemento analógico. */
const LOWERERS: Readonly<Record<AnalogElementKind, (c: LowerContext) => void>> = {
  R: (c) => {
    const r = c.num('resistance');
    if (!(r > 0)) c.bad('resistencia');
    c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', c.inst.ref), a: c.net('1'), b: c.net('2'), value: r });
  },
  POT: lowerPot,
  C: (c) => {
    const value = c.num('capacitance');
    if (!(value > 0)) c.bad('capacidad');
    const [a, b] = c.def.pins.some((p) => p.id === '+') ? ['+', '-'] : ['1', '2'];
    c.out.elements.push({ ...c.base, kind: 'C', name: c.name('C', c.inst.ref), a: c.net(a), b: c.net(b), value, ic: c.num('initialVoltage') });
  },
  L: (c) => {
    const value = c.num('inductance');
    if (!(value > 0)) c.bad('inductancia');
    c.out.elements.push({ ...c.base, kind: 'L', name: c.name('L', c.inst.ref), a: c.net('1'), b: c.net('2'), value, ic: c.num('initialCurrent') });
  },
  VDC: (c) => {
    c.out.elements.push({ ...c.base, kind: 'V', name: supply(c, 'dc'), p: c.net('+'), n: c.net('-'), dc: c.num('voltage') });
  },
  VSIN: lowerSine,
  IDC: (c) => {
    c.out.elements.push({ ...c.base, kind: 'I', name: c.name('I', c.inst.ref), p: c.net('+'), n: c.net('-'), dc: c.num('current') });
  },
  D: lowerDiode,
  LED: lowerDiode,
  SW: lowerSwitch,
  BTN: lowerSwitch,
  MCU: lowerMcu,
  AM: (c) => {
    const name = c.name('V', c.inst.ref);
    c.out.elements.push({ ...c.base, kind: 'V', name, p: c.net('+'), n: c.net('-'), dc: 0 });
    c.out.probes.push({ kind: 'current', componentId: c.inst.id, label: c.inst.ref, element: name });
  },
  VM: (c) => {
    c.out.probes.push({ kind: 'voltage', componentId: c.inst.id, label: c.inst.ref, plus: c.net('+'), minus: c.net('-') });
  },
  SCOPE: (c) => {
    for (const ch of ['CH1', 'CH2']) c.out.probes.push({ kind: 'voltage', componentId: c.inst.id, label: `${c.inst.ref} ${ch}`, plus: c.net(ch), minus: c.net('REF') });
  },
  GND: () => undefined,
  // Las tiras de la protoboard ya las une la netlist; no añaden ningún elemento.
  BUS: () => undefined,
  BJT: lowerBjt,
  MOS: lowerMos,
  OPAMP: lowerOpamp,
  LDR: lowerSensor,
  NTC: lowerSensor,
  MOTOR: lowerMotor,
  BUZZER: lowerBuzzer,
  I2C: lowerI2c,
  SUBCKT: lowerSubckt,
  // Un bloque se sustituye por su circuito antes de simular; el bloque y sus puertos no añaden nada.
  BLOCK: () => undefined,
  PORT: () => undefined,
  FGEN: lowerFunctionGenerator,
  DMM: lowerMultimeter,
  FUSE: (c) => {
    const r = c.num('resistance');
    if (!(r > 0)) c.bad('resistencia');
    if (!(c.num('rating') > 0)) c.bad('corriente nominal');
    c.out.elements.push({ ...c.base, kind: 'R', name: c.name('R', c.inst.ref), a: c.net('1'), b: c.net('2'), value: r });
  },
  ...EXTRA_LOWERERS,
  ...POWER_LOWERERS,
  ...INSTALLATION_LOWERERS,
};

/** Generador de nombres de elemento únicos (sin distinguir mayúsculas, como SPICE). */
function nameAllocator(): (letter: string, ref: string) => string {
  const used = new Set<string>();
  return (letter, ref) => {
    const base = `${letter}_${ref.replace(/[^A-Za-z0-9_]/g, '_')}`;
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base}_${i}`;
    used.add(name.toLowerCase());
    return name;
  };
}

/**
 * Traduce la netlist del esquema a elementos analógicos. Un componente sin modelo o
 * con valores imposibles produce un diagnóstico de error; nunca se omite en silencio.
 */
export function lowerToAnalog(netlist: Netlist, resolve: (typeId: string) => ComponentDefinition | undefined, options: LowerOptions = {}): LowerResult {
  const realtime = options.realtime === true;
  const out: LowerContext['out'] = { elements: [], probes: [], controls: [], mcus: [], indicators: [], i2c: [], peripherals: [], supplies: [], protections: [], chassis: [], diagnostics: netlist.diagnostics.filter((d) => d.severity === 'error') };
  const name = nameAllocator();

  for (const inst of netlist.components) {
    const def = resolve(inst.typeId);
    const kind = def ? analogKind(def) : undefined;
    if (!def || !kind) {
      out.diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'NO_ANALOG_MODEL',
        message: `${inst.ref}: ${def?.name ?? inst.typeId} no tiene modelo para la simulación analógica.`,
        hint: 'Quítalo del circuito para simular.',
        targets: [{ componentId: inst.id }],
      });
      continue;
    }
    // Pieza dañada: circuito abierto (sus redes siguen existiendo por las demás piezas). Una
    // protección disparada no está rota: ella decide qué contactos quedan abiertos.
    const damaged = options.damaged?.has(inst.id) === true;
    if (damaged && !TRIPPING_KINDS.has(kind)) continue;
    LOWERERS[kind]({
      inst,
      def,
      kind,
      realtime,
      tripped: damaged,
      base: { componentId: inst.id },
      net: (pin) => netlist.netOfPin.get(pinKey(inst.id, pin)) ?? GROUND,
      num: (key) => numberProp(def, inst, key),
      name,
      bad: (prop) =>
        out.diagnostics.push({
          source: 'circuit',
          severity: 'error',
          code: 'INVALID_VALUE',
          message: `${inst.ref}: el valor de ${prop} no es válido para simular.`,
          targets: [{ componentId: inst.id }],
        }),
      out,
    });
  }

  const { elements, probes, controls, mcus, indicators, i2c, peripherals, supplies, protections, chassis, diagnostics } = out;
  if (elements.length === 0 && diagnostics.length === 0) {
    diagnostics.push({ source: 'circuit', severity: 'error', code: 'EMPTY_CIRCUIT', message: 'No hay nada que simular: añade fuentes y componentes.', targets: [] });
  }

  const nodes = new Set<string>();
  for (const e of elements) for (const n of elementNodes(e)) if (n !== GROUND) nodes.add(n);
  for (const p of probes) if (p.kind === 'voltage') for (const n of [p.plus, p.minus]) if (n !== GROUND) nodes.add(n);
  const circuit: AnalogCircuit = {
    nodes: [...nodes],
    elements,
    probes,
    ...(controls.length > 0 ? { controls } : {}),
    ...(mcus.length > 0 ? { mcus } : {}),
    ...(indicators.length > 0 ? { indicators } : {}),
    ...(i2c.length > 0 ? { i2c } : {}),
    ...(peripherals.length > 0 ? { peripherals } : {}),
    ...(supplies.length > 0 ? { supplies } : {}),
    ...(protections.length > 0 ? { protections } : {}),
    ...(chassis.length > 0 ? { chassis } : {}),
  };
  return { circuit, diagnostics };
}

export function elementNodes(e: Element): readonly string[] {
  switch (e.kind) {
    case 'V':
    case 'I':
      return [e.p, e.n];
    case 'D':
      return [e.a, e.k];
    case 'Q':
      return [e.c, e.b, e.e];
    case 'M':
      return [e.d, e.g, e.s];
    case 'OA':
      return [e.p, e.n, e.out, e.vcc, e.vee];
    case 'P':
      return [e.node];
    case 'G':
      return [e.a, e.b, e.cp, e.cn];
    case 'T':
      return [e.p, e.n, e.cp, e.cn];
    case 'XF':
      return [e.p1, e.n1, e.p2, e.n2];
    case 'X':
      return e.nodes;
    default:
      return [e.a, e.b];
  }
}

export function prop(def: ComponentDefinition, inst: ComponentInstance, key: string): PropertyValue | undefined {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

function numberProp(def: ComponentDefinition, inst: ComponentInstance, key: string): number {
  const v = prop(def, inst, key);
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}
