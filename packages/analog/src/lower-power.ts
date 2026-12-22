import { BATTERY_TYPES, dischargeCurve } from './batteries.js';
import { GROUND, type BjtModel, type DiodeModel, type Element } from './ir.js';
import type { AnalogElementKind, LowerContext } from './lower.js';
import { SWITCH_ARG_LIMIT } from './mna/devices.js';
import { VT } from './models.js';

/**
 * Tiristores, triacs, optoacopladores, baterías y paneles solares, descompuestos en elementos
 * que ngspice y el solver MNA resuelven igual. Los nodos internos se nombran
 * `idComponente~parte`; los de memoria (el enganche de un tiristor, la carga de una batería)
 * solo llevan corrientes que se cierran dentro de la pieza.
 */

type Body = Element extends infer E ? (E extends Element ? Omit<E, 'componentId' | 'name'> : never) : never;

function add(c: LowerContext, letter: string, suffix: string, body: Body): string {
  const name = c.name(letter, suffix ? `${c.inst.ref}_${suffix}` : c.inst.ref);
  c.out.elements.push({ ...c.base, name, ...body } as Element);
  return name;
}

const inner = (c: LowerContext, part: string): string => `${c.inst.id}~${part}`;
const option = (c: LowerContext, key: string): string => String(c.inst.props[key] ?? c.def.properties.find((p) => p.key === key)?.default);

// ───────────────────────── Tiristores ─────────────────────────

/** Tiristor o triac, con los valores típicos de su hoja de datos. */
export interface ThyristorModel {
  /** Corriente (A) y tensión (V) de puerta que lo disparan. */
  readonly gateCurrent: number;
  readonly gateVoltage: number;
  /** Corriente por debajo de la cual se apaga (A). */
  readonly holding: number;
  /** Conducción: V = n·VT·ln(I/IS) + I·R. */
  readonly is: number;
  readonly on: number;
  /** Tensión que bloquea (V). */
  readonly blocking: number;
}

export const SCR_MODELS: Readonly<Record<string, ThyristorModel>> = {
  BT151: { gateCurrent: 2e-3, gateVoltage: 0.6, holding: 7e-3, is: 3e-10, on: 0.019, blocking: 500 },
  '2N5064': { gateCurrent: 0.1e-3, gateVoltage: 0.6, holding: 3e-3, is: 3e-10, on: 0.3, blocking: 200 },
};

export const TRIAC_MODELS: Readonly<Record<string, ThyristorModel>> = {
  BT136: { gateCurrent: 5e-3, gateVoltage: 0.7, holding: 5e-3, is: 3e-10, on: 0.1, blocking: 600 },
  BTA16: { gateCurrent: 25e-3, gateVoltage: 0.9, holding: 25e-3, is: 3e-10, on: 0.025, blocking: 600 },
  MAC97A8: { gateCurrent: 5e-3, gateVoltage: 0.7, holding: 5e-3, is: 3e-10, on: 0.5, blocking: 600 },
};

/** Salida de un optotriac: conduce hasta 100 mA para disparar un triac mayor. */
const OPTO_OUTPUT: ThyristorModel = { gateCurrent: 0, gateVoltage: 0, holding: 0.2e-3, is: 3e-10, on: 8, blocking: 400 };

const N = 1.5;
/** Anchura de los umbrales: el disparo es brusco, pero suave para que Newton converja. */
const SOFT = 0.2 * N * VT;
/** Abierto conduce mucho menos que el diodo sin polarizar: si no, el cálculo del punto de operación lo engancharía. */
const OFF_SIEMENS = 1e-12;
/** Red de la memoria: se carga en 1 µs al disparar y tarda unos 70 µs en olvidar (tq típico). */
const LATCH = { charge: 1e-3, leak: 100e3, memory: 1e-9 };
/** La memoria se engancha cuando los contactos vencen a la fuga, 4,6 anchuras antes de su umbral: se corrige para que el disparo caiga en el valor de la hoja de datos. */
const LEAD = Math.log(LATCH.charge * LATCH.leak);

/** Condición de disparo: V(plus) − V(minus) supera `threshold`. */
interface Trigger {
  readonly plus: string;
  readonly minus: string;
  readonly threshold: number;
}

/**
 * Un sentido de conducción, de `a` a `k`: un diodo y un contacto en serie. El contacto lo
 * cierra la tensión de un condensador que cargan los disparos y, una vez en conducción, la
 * propia corriente (la caída del diodo indica si supera la de mantenimiento): por eso sigue
 * conduciendo sin puerta y se apaga cuando la corriente cae.
 */
function half(c: LowerContext, id: string, a: string, k: string, supply: string, m: ThyristorModel, triggers: readonly Trigger[]): string {
  // tempStable: la caída también decide el mantenimiento, que no debe moverse con el calor.
  const model: DiodeModel = { name: 'DTIRISTOR', is: m.is, n: N, rs: 0, tempStable: true };
  const mid = inner(c, `canal${id}`);
  const latch = inner(c, `enganche${id}`);
  add(c, 'D', `canal${id}`, { kind: 'D', a, k: mid, model });
  add(c, 'B', `canal${id}`, { kind: 'G', a: mid, b: k, cp: latch, cn: GROUND, gOn: 1 / m.on, gOff: OFF_SIEMENS, vth: 0.5, width: 0.5 / SWITCH_ARG_LIMIT });
  const set = { kind: 'G', a: supply, b: latch, gOn: LATCH.charge, gOff: 1e-12, width: SOFT } as const;
  add(c, 'B', `mantiene${id}`, { ...set, cp: a, cn: mid, vth: N * VT * Math.log(m.holding / m.is) + LEAD * SOFT });
  triggers.forEach((t, i) => add(c, 'B', `dispara${id}_${i + 1}`, { ...set, cp: t.plus, cn: t.minus, vth: t.threshold + LEAD * SOFT }));
  add(c, 'R', `enganche${id}`, { kind: 'R', a: latch, b: GROUND, value: LATCH.leak });
  add(c, 'C', `enganche${id}`, { kind: 'C', a: latch, b: GROUND, value: LATCH.memory, ic: 0, latch: true });
  return latch;
}

/**
 * Fuente interna de 1 V que carga los condensadores de enganche. Va a tierra, y no a un
 * terminal, para que «descargado» sea siempre 0 V: es la pista que se da a ngspice.
 */
function latchSupply(c: LowerContext): string {
  const s = inner(c, 'memoria');
  add(c, 'V', 'memoria', { kind: 'V', p: s, n: GROUND, dc: 1 });
  return s;
}

/** Unión de puerta: a la corriente de disparo cae justo la tensión de disparo. */
const gateDiode = (m: ThyristorModel): DiodeModel => {
  const rs = 5;
  return { name: `DPUERTA_${Math.round(m.gateCurrent * 1e6)}`, is: m.gateCurrent / Math.expm1((m.gateVoltage - m.gateCurrent * rs) / (N * VT)), n: N, rs, tempStable: true };
};

function lowerScr(c: LowerContext): void {
  const m = SCR_MODELS[option(c, 'model')];
  if (!m) return c.bad('modelo');
  const [a, k, g] = [c.net('A'), c.net('K'), c.net('G')];
  add(c, 'D', 'puerta', { kind: 'D', a: g, k, model: gateDiode(m) });
  half(c, '', a, k, latchSupply(c), m, [{ plus: g, minus: k, threshold: m.gateVoltage }]);
}

/**
 * Triac: dos tiristores en antiparalelo, cada uno con su memoria. Lo dispara la corriente de
 * puerta en cualquier sentido, y cada semiciclo hay que volver a dispararlo.
 */
function lowerTriac(c: LowerContext): void {
  const m = TRIAC_MODELS[option(c, 'model')];
  if (!m) return c.bad('modelo');
  const [mt1, mt2, g] = [c.net('MT1'), c.net('MT2'), c.net('G')];
  const gate = gateDiode(m);
  add(c, 'D', 'puerta1', { kind: 'D', a: g, k: mt1, model: gate });
  add(c, 'D', 'puerta2', { kind: 'D', a: mt1, k: g, model: gate });
  const supply = latchSupply(c);
  const triggers: Trigger[] = [
    { plus: g, minus: mt1, threshold: m.gateVoltage },
    { plus: mt1, minus: g, threshold: m.gateVoltage },
  ];
  half(c, '1', mt2, mt1, supply, m, triggers);
  half(c, '2', mt1, mt2, supply, m, triggers);
}

// ───────────────────────── Optoacopladores ─────────────────────────

/** LED infrarrojo: 1,2 V a 10 mA. */
const INFRARED: DiodeModel = { name: 'LED_IR', is: 0.01 / Math.expm1((1.2 - 0.01) / (1.7 * VT)), n: 1.7, rs: 1, gap: 1.4 };
const PHOTOTRANSISTOR: BjtModel = { name: 'QFOTO', polarity: 'npn', is: 1e-14, bf: 200, br: 5 };

/**
 * Optoacoplador de transistor. La luz del LED genera en la base una corriente proporcional a
 * la suya, y el transistor la multiplica: IC = CTR·IF hasta que se satura. Entre los dos lados
 * no hay ninguna unión eléctrica.
 */
function lowerOpto(c: LowerContext): void {
  const ctr = c.num('ctr') / 100;
  if (!(ctr > 0)) c.bad('relación de transferencia');
  const sense = inner(c, 'led');
  const base = inner(c, 'base');
  add(c, 'D', 'led', { kind: 'D', a: c.net('A'), k: sense, model: INFRARED });
  const source = add(c, 'V', 'led', { kind: 'V', p: sense, n: c.net('K'), dc: 0 });
  add(c, 'F', 'luz', { kind: 'F', a: c.net('C'), b: base, source, gain: ctr / (PHOTOTRANSISTOR.bf + 1) });
  add(c, 'Q', 'foto', { kind: 'Q', c: c.net('C'), b: base, e: c.net('E'), model: PHOTOTRANSISTOR });
}

/** Corriente de LED que dispara el optotriac (A) y tensión máxima a la que lo permite el cruce por cero (V). */
const OPTOTRIACS: Readonly<Record<string, { readonly trigger: number; readonly inhibit?: number }>> = {
  'MOC3021 (disparo inmediato)': { trigger: 8e-3 },
  'MOC3041 (cruce por cero)': { trigger: 8e-3, inhibit: 15 },
};
const LED_SENSE_OHMS = 10;

function lowerOptotriac(c: LowerContext): void {
  const spec = OPTOTRIACS[option(c, 'model')];
  if (!spec) return c.bad('modelo');
  const [t1, t2, k] = [c.net('T1'), c.net('T2'), c.net('K')];
  const sense = inner(c, 'led');
  add(c, 'D', 'led', { kind: 'D', a: c.net('A'), k: sense, model: INFRARED });
  add(c, 'R', 'led', { kind: 'R', a: sense, b: k, value: LED_SENSE_OHMS });
  const threshold = spec.trigger * LED_SENSE_OHMS;
  let supply = latchSupply(c);
  const latches = [half(c, '1', t2, t1, supply, OPTO_OUTPUT, []), half(c, '2', t1, t2, supply, OPTO_OUTPUT, [])];
  if (spec.inhibit !== undefined) {
    // Dos contactos en serie que se abren cuando hay demasiada tensión en un sentido o en el otro.
    const gates = [inner(c, 'cruce1'), inner(c, 'cruce2')] as const;
    const pass = { kind: 'G', gOn: 0.1, gOff: 1e-12, vth: spec.inhibit, width: -0.5 } as const;
    add(c, 'B', 'cruce1', { ...pass, a: supply, b: gates[0], cp: t2, cn: t1 });
    add(c, 'B', 'cruce2', { ...pass, a: gates[0], b: gates[1], cp: t1, cn: t2 });
    supply = gates[1];
  }
  latches.forEach((latch, i) => add(c, 'B', `luz${i + 1}`, { kind: 'G', a: supply, b: latch, cp: sense, cn: k, gOn: LATCH.charge, gOff: 1e-12, vth: threshold * (1 + LEAD / 20), width: threshold / 20 }));
}

// ───────────────────────── Batería y panel solar ─────────────────────────

const SECONDS_PER_HOUR = 3600;
/** Fija la carga inicial en el punto de operación (es un corto en continua) y no estorba en el transitorio. */
const CHARGE_ANCHOR_HENRIES = 1e14;

/**
 * Batería: tensión en vacío según la carga (tabla) en serie con la resistencia interna. La
 * carga es la tensión de un condensador de 1 F que pierde una parte de la corriente que
 * entrega la batería: 1 V es llena y 0 V, vacía.
 */
function lowerBattery(c: LowerContext): void {
  const type = BATTERY_TYPES[option(c, 'type')];
  if (!type) return c.bad('tipo');
  const cells = Math.round(c.num('cells'));
  const level = c.num('charge') / 100;
  const speed = c.num('speed');
  if (!(cells >= 1)) return c.bad('pilas en serie');
  if (!(level >= 0 && level <= 1)) return c.bad('carga');
  if (!(speed > 0)) return c.bad('velocidad de descarga');
  // 0 = el valor típico de ese tipo de pila.
  const capacity = c.num('capacity') / 1000 || type.capacity;
  const resistance = c.num('resistance') || type.resistance * cells;
  if (!(capacity > 0)) return c.bad('capacidad');
  if (!(resistance > 0)) return c.bad('resistencia interna');
  const [plus, minus] = [c.net('+'), c.net('-')];
  const [start, charge, cell, sense] = ['carga0', 'carga', 'celda', 'interna'].map((p) => inner(c, p)) as [string, string, string, string];
  add(c, 'V', 'carga', { kind: 'V', p: start, n: '0', dc: level });
  add(c, 'C', 'carga', { kind: 'C', a: charge, b: start, value: 1, ic: 0 });
  add(c, 'L', 'carga', { kind: 'L', a: charge, b: start, value: CHARGE_ANCHOR_HENRIES, ic: 0 });
  const curve = dischargeCurve(type, cells);
  add(c, 'B', 'celda', { kind: 'T', p: cell, n: minus, cp: charge, cn: '0', points: curve });
  const element = add(c, 'V', '', { kind: 'V', p: sense, n: cell, dc: 0 });
  add(c, 'R', 'interna', { kind: 'R', a: sense, b: plus, value: resistance });
  add(c, 'F', 'carga', { kind: 'F', a: start, b: charge, source: element, gain: speed / (capacity * SECONDS_PER_HOUR) });
  c.out.supplies.push({
    componentId: c.inst.id,
    kind: 'battery',
    plus,
    minus,
    element,
    battery: { charge, capacity, resistance, curve, cutoff: type.cutoff * cells, maxCurrent: type.maxCurrent, rechargeable: type.rechargeable },
  });
}

/** Irradiancia de referencia de los datos de un panel (W/m²). */
export const FULL_SUN = 1000;

/**
 * Panel solar: fuente de corriente proporcional a la luz en paralelo con la unión de sus
 * células en serie, con las resistencias típicas de un panel de silicio.
 */
function lowerSolar(c: LowerContext): void {
  const [voc, isc, light] = [c.num('voc'), c.num('isc'), c.num('irradiance')];
  if (!(voc > 0)) return c.bad('tensión en vacío');
  if (!(isc > 0)) return c.bad('corriente de cortocircuito');
  if (!(light >= 0)) return c.bad('luz');
  const cells = Math.max(1, Math.round(voc / 0.6));
  const n = 1.3 * cells;
  const shunt = (150 * voc) / isc;
  const model: DiodeModel = { name: `DSOLAR_${c.name('D', `${c.inst.ref}_celulas`)}`, is: (isc - voc / shunt) / Math.expm1(voc / (n * VT)), n, rs: 0, tempStable: true };
  const [cell, sense, minus] = [inner(c, 'celulas'), inner(c, 'interna'), c.net('-')];
  const source = add(c, 'I', 'luz', { kind: 'I', p: minus, n: cell, dc: (isc * light) / FULL_SUN });
  add(c, 'D', 'celulas', { kind: 'D', a: cell, k: minus, model });
  add(c, 'R', 'fuga', { kind: 'R', a: cell, b: minus, value: shunt });
  const element = add(c, 'V', '', { kind: 'V', p: sense, n: cell, dc: 0 });
  add(c, 'R', 'interna', { kind: 'R', a: sense, b: c.net('+'), value: (0.03 * voc) / isc });
  c.out.supplies.push({ componentId: c.inst.id, kind: 'solar', plus: c.net('+'), minus, element });
  if (c.realtime) c.out.controls.push({ kind: 'sensor', componentId: c.inst.id, element: source, sensor: { kind: 'solar', isc }, value: light });
}

export const POWER_LOWERERS: Readonly<Record<'SCR' | 'TRIAC' | 'OPTO' | 'OPTOTRIAC' | 'BATTERY' | 'SOLAR', (c: LowerContext) => void>> & Readonly<Partial<Record<AnalogElementKind, (c: LowerContext) => void>>> = {
  SCR: lowerScr,
  TRIAC: lowerTriac,
  OPTO: lowerOpto,
  OPTOTRIAC: lowerOptotriac,
  BATTERY: lowerBattery,
  SOLAR: lowerSolar,
};
