import type { AmStation, DiodeModel, FmStation, Element, PeripheralBinding, RadioNoise } from './ir.js';
import { prop, R_CLOSED, R_OPEN, type AnalogElementKind, type LowerContext } from './lower.js';
import { A4988_MOTOR_OHMS, BJT_MODELS, DIODE_MODELS, LED_MODELS, MOS_MODELS, VT } from './models.js';

/**
 * Traducción de los componentes compuestos (reguladores, 555, relés, transformador,
 * displays...). Cada uno se descompone en elementos que ngspice y el solver MNA ya
 * resuelven igual; los nodos internos se nombran `idComponente~parte`.
 */

type Body = Element extends infer E ? (E extends Element ? Omit<E, 'componentId' | 'name'> : never) : never;

/** Añade un elemento con nombre único derivado de la referencia y, opcionalmente, una parte. */
function add(c: LowerContext, letter: string, suffix: string, body: Body, part?: string): string {
  const name = c.name(letter, suffix ? `${c.inst.ref}_${suffix}` : c.inst.ref);
  c.out.elements.push({ ...c.base, ...(part === undefined ? {} : { part }), name, ...body } as Element);
  return name;
}

const inner = (c: LowerContext, part: string): string => `${c.inst.id}~${part}`;

// ───────────────────────── Zener y puente ─────────────────────────

/** Unión de ruptura del Zener: abrupta y con unos ohmios de resistencia dinámica. */
const ZENER_BREAKDOWN: DiodeModel = { name: 'DZ_RUPTURA', is: 1e-12, n: 1, rs: 2, tempStable: true };
const ZENER_FORWARD: DiodeModel = { name: 'DZ_DIRECTA', is: 2.5e-9, n: 1.7, rs: 0.5 };
/** Corriente a la que se especifica la tensión Zener. */
const ZENER_TEST_CURRENT = 5e-3;
/**
 * Deriva de la tensión Zener (V/°C): negativa en los de menos de 5 V (efecto Zener) y
 * positiva en los demás (avalancha). Recta ajustada a los valores típicos de la serie BZX79.
 */
const zenerDrift = (vz: number): number => 1.1e-3 * (vz - 5.1);

/**
 * Zener: diodo directo de A a K y, en paralelo, una rama inversa con otro diodo y una
 * fuente que hace que, a 5 mA, la tensión K − A valga exactamente la tensión Zener.
 */
function lowerZener(c: LowerContext): void {
  const vz = c.num('voltage');
  if (!(vz > 0)) c.bad('tensión Zener');
  const m = ZENER_BREAKDOWN;
  const vd = m.n * VT * Math.log(ZENER_TEST_CURRENT / m.is + 1) + ZENER_TEST_CURRENT * m.rs;
  const z = inner(c, 'zener');
  add(c, 'D', '', { kind: 'D', a: c.net('A'), k: c.net('K'), model: ZENER_FORWARD });
  add(c, 'D', 'z', { kind: 'D', a: c.net('K'), k: z, model: m });
  add(c, 'V', 'z', { kind: 'V', p: z, n: c.net('A'), dc: vz - vd, tempco: zenerDrift(vz) });
}

function lowerBridge(c: LowerContext): void {
  const model = DIODE_MODELS[String(prop(c.def, c.inst, 'model'))];
  if (!model) {
    c.bad('modelo');
    return;
  }
  const [ac1, ac2, plus, minus] = [c.net('AC1'), c.net('AC2'), c.net('+'), c.net('-')];
  add(c, 'D', '1', { kind: 'D', a: ac1, k: plus, model });
  add(c, 'D', '2', { kind: 'D', a: ac2, k: plus, model });
  add(c, 'D', '3', { kind: 'D', a: minus, k: ac1, model });
  add(c, 'D', '4', { kind: 'D', a: minus, k: ac2, model });
}

// ───────────────────────── Reguladores ─────────────────────────

/** Ganancia del amplificador de error y consumo propio de los reguladores. */
const REG_GAIN = 1e4;
const REG_QUIESCENT_OHMS = 2_000;

/**
 * Regulador lineal: amplificador de error (operacional alimentado de la entrada) que
 * compara la salida con la referencia y gobierna un Darlington de paso desde IN; la
 * caída mínima resultante es de unos 1,5 a 2 V, como en el 7805 y el LM317.
 */
function lowerRegulator(c: LowerContext): void {
  const lm317 = c.def.models.mna?.['variant'] === 'LM317';
  const q = BJT_MODELS['2N2222'];
  if (!q) return;
  const [vin, vout] = [c.net('IN'), c.net('OUT')];
  const low = lm317 ? c.net('ADJ') : c.net('GND');
  const ref = inner(c, 'ref');
  const drive = inner(c, 'error');
  const base = inner(c, 'base');
  const mid = inner(c, 'darlington');
  add(c, 'V', 'ref', { kind: 'V', p: ref, n: low, dc: lm317 ? 1.25 : 5, reference: true });
  add(c, 'B', 'error', { kind: 'OA', p: ref, n: vout, out: drive, vcc: vin, vee: low, gain: REG_GAIN });
  add(c, 'R', 'base', { kind: 'R', a: drive, b: base, value: 1_000 });
  add(c, 'Q', 'driver', { kind: 'Q', c: vin, b: base, e: mid, model: q });
  add(c, 'Q', 'paso', { kind: 'Q', c: vin, b: mid, e: vout, model: q });
  add(c, 'R', 'darlington', { kind: 'R', a: mid, b: vout, value: 10_000 });
  if (!lm317) add(c, 'R', 'consumo', { kind: 'R', a: vin, b: low, value: REG_QUIESCENT_OHMS });
}

// ───────────────────────── 555 ─────────────────────────

/** Ganancia de los comparadores internos del 555 (suave para que Newton converja). */
const TIMER_GAIN = 2_000;

/**
 * 555: divisor de tres resistencias de 5 kΩ, comparador de disparo (TRIG < VCC/3) y de
 * umbral (THR > 2/3·VCC), biestable hecho con un comparador realimentado (la red de tres
 * resistencias suma Q, S y R̅) cuya alimentación positiva es RST, etapa de salida y
 * transistor de descarga gobernado por Q̅.
 */
function lowerTimer(c: LowerContext): void {
  const mos = MOS_MODELS['2N7000'];
  if (!mos) return;
  const [vcc, gnd, trig, thr, ctrl, rst, out, dis] = ['VCC', 'GND', 'TRIG', 'THR', 'CTRL', 'RST', 'OUT', 'DIS'].map((p) => c.net(p)) as [string, string, string, string, string, string, string, string];
  const [third, half, set, notReset, sum, q, notQ, drive] = ['tercio', 'mitad', 's', 'r', 'suma', 'q', 'nq', 'salida'].map((p) => inner(c, p)) as [string, string, string, string, string, string, string, string];
  const oa = (suffix: string, p: string, n: string, o: string, top = vcc) => add(c, 'B', suffix, { kind: 'OA', p, n, out: o, vcc: top, vee: gnd, gain: TIMER_GAIN });
  add(c, 'R', 'div1', { kind: 'R', a: vcc, b: ctrl, value: 5_000 });
  add(c, 'R', 'div2', { kind: 'R', a: ctrl, b: third, value: 5_000 });
  add(c, 'R', 'div3', { kind: 'R', a: third, b: gnd, value: 5_000 });
  add(c, 'R', 'mitad1', { kind: 'R', a: vcc, b: half, value: 100_000 });
  add(c, 'R', 'mitad2', { kind: 'R', a: half, b: gnd, value: 100_000 });
  add(c, 'R', 'reset', { kind: 'R', a: vcc, b: rst, value: 10_000 });
  add(c, 'R', 'consumo', { kind: 'R', a: vcc, b: gnd, value: 1_500 });
  oa('disparo', third, trig, set);
  oa('umbral', ctrl, thr, notReset);
  add(c, 'R', 'q', { kind: 'R', a: q, b: sum, value: 30_000 });
  add(c, 'R', 's', { kind: 'R', a: set, b: sum, value: 30_000 });
  add(c, 'R', 'r', { kind: 'R', a: notReset, b: sum, value: 30_000 });
  add(c, 'C', 'suma', { kind: 'C', a: sum, b: gnd, value: 10e-12, ic: 0 });
  oa('biestable', sum, half, q, rst);
  oa('salida', q, half, drive);
  add(c, 'R', 'salida', { kind: 'R', a: drive, b: out, value: 10 });
  oa('nq', half, q, notQ);
  add(c, 'M', 'descarga', { kind: 'M', d: dis, g: notQ, s: gnd, model: mos });
}

// ───────────────────────── Relés y transformador ─────────────────────────

/** Constante de tiempo eléctrica de la bobina de un relé pequeño (L/R). */
const RELAY_TAU = 5e-3;
const CONTACT_OHMS = 0.05;
/** Fracción de la corriente nominal a la que cierra el contacto. */
const PICKUP = 0.75;

function lowerRelay(c: LowerContext): void {
  const vn = c.num('coilVoltage');
  const r = c.num('coilResistance');
  if (!(vn > 0)) c.bad('tensión de la bobina');
  if (!(r > 0)) c.bad('resistencia de la bobina');
  const module = c.def.models.mna?.['variant'] === 'module';
  let a1: string;
  let a2: string;
  if (module) {
    const npn = BJT_MODELS['2N2222'];
    const diode = DIODE_MODELS['1N4148'];
    if (!npn || !diode) return;
    a1 = c.net('VCC');
    a2 = inner(c, 'colector');
    const base = inner(c, 'base');
    add(c, 'R', 'base', { kind: 'R', a: c.net('IN'), b: base, value: 1_000 });
    add(c, 'R', 'pulldown', { kind: 'R', a: base, b: c.net('GND'), value: 10_000 });
    add(c, 'Q', 'driver', { kind: 'Q', c: a2, b: base, e: c.net('GND'), model: npn });
    add(c, 'D', 'proteccion', { kind: 'D', a: a2, k: a1, model: diode });
  } else {
    a1 = c.net('A1');
    a2 = c.net('A2');
  }
  const coil = inner(c, 'bobina');
  add(c, 'R', 'bobina', { kind: 'R', a: a1, b: coil, value: r });
  add(c, 'L', 'bobina', { kind: 'L', a: coil, b: a2, value: r * RELAY_TAU, ic: 0 });
  const vth = PICKUP * vn;
  const contact = { kind: 'G', gOn: 1 / CONTACT_OHMS, gOff: 1 / R_OPEN, vth, cp: a1, cn: coil } as const;
  add(c, 'B', 'na', { ...contact, a: c.net('COM'), b: c.net('NO'), width: 0.02 * vn });
  add(c, 'B', 'nc', { ...contact, a: c.net('COM'), b: c.net('NC'), width: -0.02 * vn });
  c.out.indicators.push({ kind: 'relay', componentId: c.inst.id, plus: a1, minus: coil, ohms: r, pickup: vth / r });
}

/** Dispersión: fracción de la inductancia magnetizante (vista desde el secundario). */
const LEAKAGE_FRACTION = 1e-3;

function lowerTransformer(c: LowerContext): void {
  const [ratio, lm, rp, rs] = ['ratio', 'magnetizing', 'primaryResistance', 'secondaryResistance'].map((k) => c.num(k)) as [number, number, number, number];
  if (![ratio, lm, rp, rs].every((v) => v > 0)) {
    c.bad('los parámetros del transformador');
    return;
  }
  const p = inner(c, 'primario');
  const s = inner(c, 'secundario');
  add(c, 'R', 'primario', { kind: 'R', a: c.net('P1'), b: p, value: rp });
  add(c, 'L', 'magnetizante', { kind: 'L', a: p, b: c.net('P2'), value: lm, ic: 0 });
  add(c, 'X', '', { kind: 'XF', p1: p, n1: c.net('P2'), p2: s, n2: c.net('S2'), ratio });
  // Inductancia de dispersión del secundario: suaviza la conmutación de los rectificadores.
  const leak = inner(c, 'dispersion');
  add(c, 'R', 'secundario', { kind: 'R', a: s, b: leak, value: rs });
  add(c, 'L', 'dispersion', { kind: 'L', a: leak, b: c.net('S1'), value: lm * LEAKAGE_FRACTION / (ratio * ratio), ic: 0 });
}

// ───────────────────────── Displays y LED ─────────────────────────

function ledModel(c: LowerContext, color: string): DiodeModel | undefined {
  const model = LED_MODELS[color];
  if (!model) c.bad('color');
  return model;
}

/** LED de un componente compuesto entre el pin de señal y el común, según el tipo de común. */
function commonLed(c: LowerContext, part: string, signal: string, common: string, model: DiodeModel): void {
  const anodeCommon = prop(c.def, c.inst, 'common') === 'ánodo';
  add(c, 'D', part, { kind: 'D', a: anodeCommon ? common : signal, k: anodeCommon ? signal : common, model }, part);
}

const SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

function lowerSevenSegment(c: LowerContext): void {
  const model = ledModel(c, String(prop(c.def, c.inst, 'color')));
  if (!model) return;
  for (const seg of SEGMENTS) commonLed(c, seg, c.net(seg), c.net('COM'), model);
}

function lowerRgb(c: LowerContext): void {
  const colors = { R: 'rojo', G: 'verde', B: 'azul' } as const;
  for (const [ch, color] of Object.entries(colors)) {
    const model = ledModel(c, color);
    if (model) commonLed(c, ch, c.net(ch), c.net('COM'), model);
  }
}

function lowerMatrix(c: LowerContext): void {
  const model = ledModel(c, String(prop(c.def, c.inst, 'color')));
  if (!model) return;
  for (let r = 1; r <= 8; r++) {
    for (let col = 1; col <= 8; col++) add(c, 'D', `${r}_${col}`, { kind: 'D', a: c.net(`R${r}`), k: c.net(`C${col}`), model }, `${r},${col}`);
  }
}

// ───────────────────────── Entradas ─────────────────────────

const JOYSTICK_OHMS = 10_000;

/** Eje de un joystick: potenciómetro GND–cursor–VCC (el cursor sube con la posición). */
function axis(c: LowerContext, part: 'x' | 'y', wiper: string): void {
  const pos = Math.min(100, Math.max(0, c.num(part))) / 100;
  const low = add(c, 'R', `${part}_a`, { kind: 'R', a: c.net('GND'), b: wiper, value: Math.max(R_CLOSED, JOYSTICK_OHMS * pos) });
  const high = add(c, 'R', `${part}_b`, { kind: 'R', a: wiper, b: c.net('VCC'), value: Math.max(R_CLOSED, JOYSTICK_OHMS * (1 - pos)) });
  if (c.realtime) c.out.controls.push({ kind: 'pot', componentId: c.inst.id, part, elements: [low, high], total: JOYSTICK_OHMS, position: pos });
}

function lowerJoystick(c: LowerContext): void {
  axis(c, 'x', c.net('VRX'));
  axis(c, 'y', c.net('VRY'));
  const pressed = prop(c.def, c.inst, 'pressed') === true;
  if (c.realtime) {
    const name = add(c, 'R', 'sw', { kind: 'R', a: c.net('SW'), b: c.net('GND'), value: pressed ? R_CLOSED : R_OPEN });
    c.out.controls.push({ kind: 'button', componentId: c.inst.id, part: 'sw', element: name, closed: pressed });
  } else if (pressed) {
    add(c, 'R', 'sw', { kind: 'R', a: c.net('SW'), b: c.net('GND'), value: R_CLOSED });
  }
}

/** PIR: interruptor (el movimiento) de VCC a OUT con 100 Ω, y 10 kΩ de OUT a masa. */
function lowerPir(c: LowerContext): void {
  const motion = prop(c.def, c.inst, 'motion') === true;
  const [vcc, out, gnd] = [c.net('VCC'), c.net('OUT'), c.net('GND')];
  const sw = inner(c, 'salida');
  const name = add(c, 'R', 'deteccion', { kind: 'R', a: vcc, b: sw, value: motion ? R_CLOSED : R_OPEN });
  add(c, 'R', 'salida', { kind: 'R', a: sw, b: out, value: 100 });
  add(c, 'R', 'pulldown', { kind: 'R', a: out, b: gnd, value: 10_000 });
  add(c, 'R', 'consumo', { kind: 'R', a: vcc, b: gnd, value: 50_000 });
  if (c.realtime) c.out.controls.push({ kind: 'switch', componentId: c.inst.id, element: name, closed: motion });
}

// ───────────────────────── Periféricos de Arduino ─────────────────────────

/**
 * Periférico atendido por la co-simulación: su consumo como resistencias y, en tiempo
 * real, un elemento `P` por cada pin que el periférico conduce (eco, datos del DHT).
 */
function peripheral(c: LowerContext, device: PeripheralBinding['device'], pins: readonly string[], outputs: readonly string[], supplyOhms: number, params: Readonly<Record<string, number>>): void {
  add(c, 'R', 'consumo', { kind: 'R', a: c.net('VCC'), b: c.net('GND'), value: supplyOhms });
  if (!c.realtime) return;
  const nets: Record<string, string> = {};
  for (const pin of pins) nets[pin] = c.net(pin);
  const drivers: Record<string, string> = {};
  for (const pin of outputs) drivers[pin] = add(c, 'P', pin, { kind: 'P', node: c.net(pin), pin });
  c.out.peripherals.push({ componentId: c.inst.id, ref: c.inst.ref, device, nets, drivers, params });
}

function lowerServo(c: LowerContext): void {
  peripheral(c, 'servo', ['SIG'], [], 1_000, {});
}

function lowerStepper(c: LowerContext): void {
  // Entradas del ULN2003: unos 10 kΩ a masa (resistencia de base y la de 7,2 kΩ interna).
  for (const pin of ['IN1', 'IN2', 'IN3', 'IN4']) add(c, 'R', pin, { kind: 'R', a: c.net(pin), b: c.net('GND'), value: 10_000 });
  peripheral(c, 'stepper', ['IN1', 'IN2', 'IN3', 'IN4'], [], 100, {});
}

/** Lógica del A4988: unos 5 mA de VDD. */
const A4988_LOGIC_OHMS = 1_000;

/** Driver A4988 con un NEMA 17. En tiempo real, el motor solo consume mientras el driver está activado. */
function lowerA4988(c: LowerContext): void {
  const inputs = ['STEP', 'DIR', 'EN', 'MS1', 'MS2', 'MS3'];
  // Resistencias a masa de la placa: una entrada al aire queda a 0 (y EN a 0 activa el driver).
  for (const pin of inputs) add(c, 'R', pin, { kind: 'R', a: c.net(pin), b: c.net('GND'), value: 100_000 });
  if (!c.realtime) add(c, 'R', 'motor', { kind: 'R', a: c.net('VMOT'), b: c.net('GND'), value: A4988_MOTOR_OHMS });
  peripheral(c, 'a4988', [...inputs, 'VCC', 'VMOT', 'GND'], ['VMOT'], A4988_LOGIC_OHMS, {});
}

function lowerSonar(c: LowerContext): void {
  const distance = c.num('distance');
  if (!(distance > 0)) c.bad('distancia');
  peripheral(c, 'sonar', ['TRIG', 'ECHO'], ['ECHO'], 2_500, { distance });
  if (c.realtime) c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, sensor: { kind: 'distance' }, value: distance });
}

function lowerDht(c: LowerContext): void {
  const temperature = c.num('temperature');
  const humidity = c.num('humidity');
  if (!Number.isFinite(temperature)) c.bad('temperatura');
  if (!(humidity >= 0 && humidity <= 100)) c.bad('humedad');
  // El módulo lleva la resistencia de pull-up de la línea de datos.
  add(c, 'R', 'pullup', { kind: 'R', a: c.net('DATA'), b: c.net('VCC'), value: 10_000 });
  peripheral(c, c.kind === 'DHT22' ? 'dht22' : 'dht11', ['DATA'], ['DATA'], 50_000, { temperature, humidity });
  if (c.realtime) {
    c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, part: 't', sensor: { kind: 'dht-temperature' }, value: temperature });
    c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, part: 'h', sensor: { kind: 'dht-humidity' }, value: humidity });
  }
}

function lowerNeopixel(c: LowerContext): void {
  const count = Math.round(c.num('count'));
  if (!(count >= 1 && count <= 64)) c.bad('número de LED');
  peripheral(c, 'ws2812', ['DIN'], [], 5_000, { count });
}

/** Pantalla I2C: el bus lo atiende la co-simulación como al LM75. */
function i2cDisplay(c: LowerContext, device: 'lcd1602' | 'ssd1306', supplyOhms: number): void {
  const address = Number.parseInt(String(prop(c.def, c.inst, 'address')), 16);
  if (!Number.isInteger(address)) c.bad('dirección');
  add(c, 'R', 'consumo', { kind: 'R', a: c.net('VCC'), b: c.net('GND'), value: supplyOhms });
  c.out.i2c.push({ componentId: c.inst.id, ref: c.inst.ref, device, address, nets: { SDA: c.net('SDA'), SCL: c.net('SCL'), VCC: c.net('VCC'), GND: c.net('GND') }, temperature: 0 });
}

/** LCD 16×2 con adaptador I2C (PCF8574). */
const lowerLcd = (c: LowerContext): void => i2cDisplay(c, 'lcd1602', 2_000);
/** OLED 128×64 (SSD1306): unos 10 mA a 5 V. */
const lowerOled = (c: LowerContext): void => i2cDisplay(c, 'ssd1306', 500);

// ───────────────────────── Radio ─────────────────────────

/** Condensador variable: capacidad mínima + (máxima − mínima)·posición. */
function lowerVariableCapacitor(c: LowerContext): void {
  const min = c.num('minCapacitance');
  const max = c.num('maxCapacitance');
  const pos = Math.min(100, Math.max(0, c.num('position'))) / 100;
  if (!(min > 0)) c.bad('capacidad mínima');
  if (!(max >= min)) c.bad('capacidad máxima');
  add(c, 'C', '', { kind: 'C', a: c.net('1'), b: c.net('2'), value: min + (max - min) * pos, ic: 0 });
}

/** El ruido cubre la banda de las emisoras con un 10 % de margen a cada lado. */
function antennaNoise(rms: number, stations: readonly { readonly carrier: number; readonly audio: number }[]): RadioNoise {
  const carriers = stations.map((s) => s.carrier);
  return { rms, fLow: 0.9 * Math.min(...carriers), fHigh: 1.1 * Math.max(...carriers), audio: Math.max(...stations.map((s) => s.audio)) };
}

/**
 * Antena: fuente con la suma de las emisoras (cada una con su intensidad, todas con la
 * misma modulación) y del ruido, en serie con la resistencia de la antena. Las emisoras 2
 * a 4 no existen si su frecuencia es 0.
 */
function lowerAntenna(c: LowerContext): void {
  const fm = c.kind === 'FMANT';
  const amplitude = c.num('amplitude');
  const r = c.num('resistance');
  const depth = fm ? 0 : c.num('depth') / 100;
  const deviation = fm ? c.num('deviation') : 0;
  if (!(amplitude >= 0)) c.bad('señal');
  if (!(r > 0)) c.bad('resistencia');
  if (fm && !(deviation >= 0)) c.bad('desviación de frecuencia');
  if (!fm && !(depth >= 0 && depth <= 1)) c.bad('profundidad de modulación');
  const stations: { amplitude: number; carrier: number; audio: number }[] = [];
  for (const i of [1, 2, 3, 4]) {
    const carrier = c.num(`carrier${i}`);
    const audio = c.num(`audio${i}`);
    if (i > 1 && carrier === 0) continue;
    // La intensidad de las demás emisoras es relativa a la de la primera.
    const level = i === 1 ? 1 : c.num(`level${i}`) / 100;
    if (!(level >= 0)) c.bad(`intensidad de la emisora ${i}`);
    if (!(carrier > 0)) c.bad(`frecuencia de la emisora ${i}`);
    if (!(audio > 0)) c.bad(`tono de la emisora ${i}`);
    stations.push({ amplitude: amplitude * level, carrier, audio });
  }
  const noiseRms = c.num('noise');
  if (!(noiseRms >= 0)) c.bad('ruido de fondo');
  const noise = noiseRms > 0 ? { noise: antennaNoise(noiseRms, stations) } : {};
  const signal = fm
    ? { fm: stations.map((s): FmStation => ({ ...s, deviation })) }
    : { am: stations.map((s): AmStation => ({ ...s, depth })) };
  const emf = inner(c, 'fem');
  add(c, 'V', '', { kind: 'V', p: emf, n: c.net('GND'), dc: 0, ...signal, ...noise });
  add(c, 'R', '', { kind: 'R', a: c.net('ANT'), b: emf, value: r });
}

/** Auricular: resistencia y, para ver lo que «suena», su tensión como lectura. */
function lowerEarphone(c: LowerContext): void {
  const r = c.num('resistance');
  if (!(r > 0)) c.bad('impedancia');
  add(c, 'R', '', { kind: 'R', a: c.net('1'), b: c.net('2'), value: r });
  c.out.probes.push({ kind: 'voltage', componentId: c.inst.id, label: c.inst.ref, plus: c.net('1'), minus: c.net('2') });
}

export const EXTRA_LOWERERS: Readonly<Partial<Record<AnalogElementKind, (c: LowerContext) => void>>> & Readonly<Record<'ZENER' | 'BRIDGE' | 'REG' | 'TIMER555' | 'RELAY' | 'XFMR' | 'SEG7' | 'RGB' | 'MATRIX' | 'JOYSTICK' | 'PIR' | 'SERVO' | 'STEPPER' | 'A4988' | 'SONAR' | 'DHT' | 'DHT22' | 'NEOPIXEL' | 'LCD_I2C' | 'OLED_I2C' | 'CVAR' | 'AMANT' | 'FMANT' | 'EARPHONE', (c: LowerContext) => void>> = {
  ZENER: lowerZener,
  BRIDGE: lowerBridge,
  REG: lowerRegulator,
  TIMER555: lowerTimer,
  RELAY: lowerRelay,
  XFMR: lowerTransformer,
  SEG7: lowerSevenSegment,
  RGB: lowerRgb,
  MATRIX: lowerMatrix,
  JOYSTICK: lowerJoystick,
  PIR: lowerPir,
  SERVO: lowerServo,
  STEPPER: lowerStepper,
  A4988: lowerA4988,
  SONAR: lowerSonar,
  DHT: lowerDht,
  DHT22: lowerDht,
  NEOPIXEL: lowerNeopixel,
  LCD_I2C: lowerLcd,
  OLED_I2C: lowerOled,
  CVAR: lowerVariableCapacitor,
  AMANT: lowerAntenna,
  FMANT: lowerAntenna,
  EARPHONE: lowerEarphone,
};

