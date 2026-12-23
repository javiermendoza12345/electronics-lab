import type { DiodeModel } from './ir.js';
import { add, inner, peripheral } from './lower-kit.js';
import { BJT_MODELS, L298_ON_OHMS } from './models.js';
import { prop, R_OPEN, type LowerContext } from './lower.js';

/**
 * Módulos habituales de los proyectos con Arduino: puente H L298N, encoder rotativo,
 * registro 74HC595, teclado matricial, MPU6050, DS18B20, DS3231 y lector RFID RC522.
 */

// ───────────────────────── Puente H L298N ─────────────────────────

/** Tensión en la que cambian las entradas, compatibles con TTL: valen señales de 3,3 y 5 V. */
const L298_THRESHOLD = 1.8;
/**
 * Transistores de salida saturados: unos 0,8 V más 0,6 Ω por lado. Entre los dos lados del
 * puente se pierden unos 2 V a medio amperio (hoja de datos: 1,8 V típicos a 1 A, 3,2 V máx.).
 */
const L298_SATURATION: DiodeModel = { name: 'D_L298_SAT', is: 1e-14, n: 1, rs: 0 };
/** Diodos de protección de la placa (1N4007). Sin RS para no añadir un nodo por cada uno. */
const L298_FLYBACK: DiodeModel = { name: 'D_L298_VOL', is: 7.03e-9, n: 1.81, rs: 0 };
/** Caída de cada transistor saturado cuando la co-simulación lo trata como un contacto. */
const L298_DROP = 0.8;
/** Consumo propio con 12 V: unos 24 mA del L298N y del LED de la placa, además del regulador. */
const L298_QUIESCENT_OHMS = 680;

/**
 * Módulo L298N: dos puentes H gobernados por IN1–IN4 y ENA/ENB, los ocho diodos de protección
 * y el regulador de 5 V de la placa, que alimenta la lógica y sale por el pin 5V. ENA y ENB
 * llevan una resistencia a 5 V: sin conectar equivalen al puente (jumper) que trae el módulo.
 */
function lowerL298n(c: LowerContext): void {
  if (c.realtime) {
    lowerL298nRealtime(c);
    return;
  }
  const [vs, gnd, logic] = [c.net('VS'), c.net('GND'), c.net('5V')];
  add(c, 'R', 'consumo', { kind: 'R', a: vs, b: gnd, value: L298_QUIESCENT_OHMS });
  // Regulador: seguidor de emisor con la base fijada a 5 V más una unión. Toma su corriente de VS
  // y no la deja volver si los 5 V llegan de fuera.
  const pass = BJT_MODELS['2N2222'];
  if (!pass) return;
  const reference = inner(c, 'ref');
  const base = inner(c, 'base');
  add(c, 'V', 'ref', { kind: 'V', p: reference, n: gnd, dc: 5 });
  add(c, 'R', 'base', { kind: 'R', a: vs, b: base, value: 1_000 });
  add(c, 'D', 'ref', { kind: 'D', a: base, k: reference, model: L298_SATURATION });
  add(c, 'Q', 'regulador', { kind: 'Q', c: vs, b: base, e: logic, model: pass });
  add(c, 'R', 'logica', { kind: 'R', a: logic, b: gnd, value: 10_000 });

  const contact = { kind: 'G', gOn: 1 / L298_ON_OHMS, gOff: 1 / R_OPEN, width: 0.05 } as const;
  for (const [bridge, en, inputs] of [['a', 'ENA', [1, 2]], ['b', 'ENB', [3, 4]]] as const) {
    const enable = c.net(en);
    add(c, 'R', `puente_${bridge}`, { kind: 'R', a: logic, b: enable, value: 10_000 });
    // `on` vale 5 V con el puente activado y `off`, 5 V con él desactivado.
    const on = inner(c, `${bridge}-on`);
    const off = inner(c, `${bridge}-off`);
    const gate = { kind: 'G', gOn: 1e-3, gOff: 1 / R_OPEN, vth: L298_THRESHOLD, width: 0.05, cp: enable, cn: gnd } as const;
    add(c, 'B', `on_${bridge}`, { ...gate, a: logic, b: on });
    add(c, 'R', `on_${bridge}`, { kind: 'R', a: on, b: gnd, value: 100_000 });
    add(c, 'B', `off_${bridge}`, { ...gate, a: off, b: gnd });
    add(c, 'R', `off_${bridge}`, { kind: 'R', a: logic, b: off, value: 100_000 });
    const high = inner(c, `${bridge}-alto`);
    const low = inner(c, `${bridge}-bajo`);
    add(c, 'D', `alto_${bridge}`, { kind: 'D', a: vs, k: high, model: L298_SATURATION });
    add(c, 'D', `bajo_${bridge}`, { kind: 'D', a: low, k: gnd, model: L298_SATURATION });
    for (const i of inputs) {
      const input = c.net(`IN${i}`);
      const out = c.net(`OUT${i}`);
      add(c, 'R', `in${i}`, { kind: 'R', a: input, b: gnd, value: 100_000 });
      // Lado alto: entrada a 1 y puente activado. Lado bajo: entrada a 0 y puente activado.
      add(c, 'B', `alto${i}`, { ...contact, a: high, b: out, cp: input, cn: off, vth: L298_THRESHOLD });
      add(c, 'B', `bajo${i}`, { ...contact, a: out, b: low, cp: on, cn: input, vth: 5 - L298_THRESHOLD });
      add(c, 'D', `volante_alto${i}`, { kind: 'D', a: out, k: vs, model: L298_FLYBACK });
      add(c, 'D', `volante_bajo${i}`, { kind: 'D', a: gnd, k: out, model: L298_FLYBACK });
    }
  }
}

/**
 * El mismo puente en tiempo real: la co-simulación abre y cierra los ocho transistores como
 * resistencias, con su caída en serie, y pone los 5 V del regulador. Resolver las entradas como
 * señales, y no como tensiones, evita ocho transistores no lineales cada 20 µs.
 */
function lowerL298nRealtime(c: LowerContext): void {
  const [vs, gnd, logic] = [c.net('VS'), c.net('GND'), c.net('5V')];
  const drivers: Record<string, string> = { '5V': add(c, 'P', 'regulador', { kind: 'P', node: logic, pin: '5V' }) };
  const [high, low] = [inner(c, 'alto'), inner(c, 'bajo')];
  add(c, 'R', 'consumo', { kind: 'R', a: vs, b: gnd, value: L298_QUIESCENT_OHMS });
  add(c, 'R', 'logica', { kind: 'R', a: logic, b: gnd, value: 10_000 });
  add(c, 'V', 'alto', { kind: 'V', p: vs, n: high, dc: L298_DROP });
  add(c, 'V', 'bajo', { kind: 'V', p: low, n: gnd, dc: L298_DROP });
  for (const en of ['ENA', 'ENB']) add(c, 'R', en, { kind: 'R', a: logic, b: c.net(en), value: 10_000 });
  for (let i = 1; i <= 4; i++) {
    const out = c.net(`OUT${i}`);
    add(c, 'R', `in${i}`, { kind: 'R', a: c.net(`IN${i}`), b: gnd, value: 100_000 });
    drivers[`H${i}`] = add(c, 'R', `alto${i}`, { kind: 'R', a: high, b: out, value: R_OPEN });
    drivers[`L${i}`] = add(c, 'R', `bajo${i}`, { kind: 'R', a: out, b: low, value: R_OPEN });
    add(c, 'D', `volante_alto${i}`, { kind: 'D', a: out, k: vs, model: L298_FLYBACK });
    add(c, 'D', `volante_bajo${i}`, { kind: 'D', a: gnd, k: out, model: L298_FLYBACK });
  }
  const pins = ['IN1', 'IN2', 'IN3', 'IN4', 'ENA', 'ENB', 'VS', '5V', 'GND'];
  c.out.peripherals.push({ componentId: c.inst.id, ref: c.inst.ref, device: 'l298n', nets: Object.fromEntries(pins.map((p) => [p, c.net(p)])), drivers, params: {} });
}

// ───────────────────────── Entradas ─────────────────────────

/** Contacto a masa que abre y cierra la co-simulación a través de un nodo interno. */
function drivenContact(c: LowerContext, pin: string): string {
  const control = inner(c, pin.toLowerCase());
  add(c, 'B', pin, { kind: 'G', a: c.net(pin), b: c.net('GND'), cp: control, cn: c.net('GND'), gOn: 1, gOff: 1 / R_OPEN, vth: 2.5, width: 0.05 });
  return add(c, 'P', pin, { kind: 'P', node: control, pin });
}

/** Encoder KY-040: contactos CLK y DT con sus resistencias de 10 kΩ, y el pulsador del eje. */
function lowerEncoder(c: LowerContext): void {
  for (const pin of ['CLK', 'DT']) add(c, 'R', pin, { kind: 'R', a: c.net(pin), b: c.net('VCC'), value: 10_000 });
  if (!c.realtime) return;
  const drivers = Object.fromEntries(['CLK', 'DT'].map((pin) => [pin, drivenContact(c, pin)]));
  c.out.peripherals.push({ componentId: c.inst.id, ref: c.inst.ref, device: 'encoder', nets: { CLK: c.net('CLK'), DT: c.net('DT') }, drivers, params: {} });
  c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, part: 'turn', sensor: { kind: 'module' }, value: 0 });
  const sw = add(c, 'R', 'sw', { kind: 'R', a: c.net('SW'), b: c.net('GND'), value: R_OPEN });
  c.out.controls.push({ kind: 'button', componentId: c.inst.id, part: 'sw', element: sw, closed: false });
}

const KEYPAD_PINS = ['F1', 'F2', 'F3', 'F4', 'C1', 'C2', 'C3', 'C4'];

/** Teclado 4×4: un contacto por tecla entre su fila y su columna. */
function lowerKeypad(c: LowerContext): void {
  if (!c.realtime) return;
  for (let row = 1; row <= 4; row++) {
    for (let col = 1; col <= 4; col++) {
      const element = add(c, 'R', `${row}_${col}`, { kind: 'R', a: c.net(`F${row}`), b: c.net(`C${col}`), value: R_OPEN });
      c.out.controls.push({ kind: 'button', componentId: c.inst.id, part: `${row}-${col}`, element, closed: false });
    }
  }
  c.out.peripherals.push({ componentId: c.inst.id, ref: c.inst.ref, device: 'keypad', nets: Object.fromEntries(KEYPAD_PINS.map((p) => [p, c.net(p)])), drivers: {}, params: {} });
}

// ───────────────────────── 74HC595 ─────────────────────────

const HC595_OUTPUTS = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'QHS'];
const HC595_INPUTS = ['SER', 'SRCLK', 'RCLK', 'OE', 'SRCLR'];

function lowerShiftRegister(c: LowerContext): void {
  // Una entrada CMOS al aire no tiene nivel definido; aquí queda en su estado inactivo.
  for (const pin of HC595_INPUTS) add(c, 'R', pin, { kind: 'R', a: c.net(pin), b: c.net(pin === 'SRCLR' ? 'VCC' : 'GND'), value: 1e6 });
  peripheral(c, 'shift-register', [...HC595_INPUTS, ...HC595_OUTPUTS, 'VCC', 'GND'], HC595_OUTPUTS, 100_000, {});
}

// ───────────────────────── Sensores ─────────────────────────

function moduleSensor(c: LowerContext, part: string, value: number): void {
  if (c.realtime) c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, part, sensor: { kind: 'module' }, value });
}

/** DS18B20: sin resistencia de pull-up propia; hay que ponerla en el circuito, como en la realidad. */
function lowerDs18b20(c: LowerContext): void {
  const temperature = c.num('temperature');
  if (!Number.isFinite(temperature)) c.bad('temperatura');
  peripheral(c, 'ds18b20', ['DATA', 'VCC', 'GND'], ['DATA'], 5_000, { temperature });
  moduleSensor(c, 't', temperature);
}

/** GY-521 con MPU6050: unos 4 mA, y AD0 a masa con 4,7 kΩ (dirección 0x68). */
function lowerMpu6050(c: LowerContext): void {
  const roll = c.num('roll');
  const pitch = c.num('pitch');
  if (!Number.isFinite(roll) || !Number.isFinite(pitch)) c.bad('inclinación');
  add(c, 'R', 'consumo', { kind: 'R', a: c.net('VCC'), b: c.net('GND'), value: 1_200 });
  add(c, 'R', 'ad0', { kind: 'R', a: c.net('AD0'), b: c.net('GND'), value: 4_700 });
  c.out.i2c.push({
    componentId: c.inst.id,
    ref: c.inst.ref,
    device: 'mpu6050',
    address: 0x68,
    nets: { SDA: c.net('SDA'), SCL: c.net('SCL'), VCC: c.net('VCC'), GND: c.net('GND'), AD0: c.net('AD0') },
    temperature: 25,
    params: { roll, pitch },
  });
  moduleSensor(c, 'roll', roll);
  moduleSensor(c, 'pitch', pitch);
}

/** DS3231 en su módulo, con pila: SQW es de drenador abierto con 10 kΩ a VCC. */
function lowerDs3231(c: LowerContext): void {
  const temperature = c.num('temperature');
  if (!Number.isFinite(temperature)) c.bad('temperatura');
  add(c, 'R', 'consumo', { kind: 'R', a: c.net('VCC'), b: c.net('GND'), value: 5_000 });
  add(c, 'R', 'sqw', { kind: 'R', a: c.net('SQW'), b: c.net('VCC'), value: 10_000 });
  c.out.i2c.push({
    componentId: c.inst.id,
    ref: c.inst.ref,
    device: 'ds3231',
    address: 0x68,
    nets: { SDA: c.net('SDA'), SCL: c.net('SCL'), VCC: c.net('VCC'), GND: c.net('GND') },
    temperature,
    params: { set: prop(c.def, c.inst, 'start') === 'sin poner en hora' ? 0 : 1 },
    ...(c.realtime ? { drivers: { SQW: add(c, 'P', 'SQW', { kind: 'P', node: c.net('SQW'), pin: 'SQW' }) } } : {}),
  });
  moduleSensor(c, 't', temperature);
}

/** UID de 4 bytes escrito en hexadecimal («DE AD BE EF»), o NaN. */
function parseUid(value: unknown): number {
  const hex = String(value).replace(/[\s:-]/g, '');
  return /^[0-9a-f]{8}$/i.test(hex) ? Number.parseInt(hex, 16) : Number.NaN;
}

const CARDS = ['ninguna', 'tarjeta', 'llavero'];

/** Módulo RC522, de 3,3 V: unos 26 mA con la antena encendida. */
function lowerRc522(c: LowerContext): void {
  const [card, tag] = [parseUid(prop(c.def, c.inst, 'cardUid')), parseUid(prop(c.def, c.inst, 'tagUid'))];
  if (Number.isNaN(card)) c.bad('UID de la tarjeta');
  if (Number.isNaN(tag)) c.bad('UID del llavero');
  const present = Math.max(0, CARDS.indexOf(String(prop(c.def, c.inst, 'present'))));
  // La placa mantiene RST y SDA (selección) a 1 si no se conectan.
  for (const pin of ['RST', 'SDA']) add(c, 'R', pin, { kind: 'R', a: c.net(pin), b: c.net('VCC'), value: 10_000 });
  peripheral(c, 'rc522', ['SDA', 'SCK', 'MOSI', 'MISO', 'RST', 'VCC', 'GND'], ['MISO'], 130, { card, tag, present });
  moduleSensor(c, 'card', present);
}

export const MODULE_LOWERERS = {
  L298N: lowerL298n,
  ENCODER: lowerEncoder,
  HC595: lowerShiftRegister,
  KEYPAD: lowerKeypad,
  MPU6050: lowerMpu6050,
  DS18B20: lowerDs18b20,
  DS3231: lowerDs3231,
  RC522: lowerRc522,
} satisfies Readonly<Record<string, (c: LowerContext) => void>>;
