import { GROUND, type LinkedContact, type ProtectionPole } from './ir.js';
import { R_CLOSED, R_OPEN, type AnalogElementKind, type LowerContext } from './lower.js';
import { add, inner } from './lower-kit.js';

/**
 * Instalaciones eléctricas de casas y empresas: acometida, protecciones, apagadores,
 * contactos, cargas de alterna, contactores y motor trifásico, descompuestos en elementos que
 * ngspice y el solver MNA resuelven igual.
 *
 * La tierra física es la red 0 y el neutro está unido a ella en la acometida. Los disparos no
 * se resuelven aquí: cada protección se declara en `out.protections` y la vigila
 * `ProtectionMonitor` (protection.ts).
 */

const option = (c: LowerContext, key: string): string => String(c.inst.props[key] ?? c.def.properties.find((p) => p.key === key)?.default);
const flag = (c: LowerContext, key: string): boolean => (c.inst.props[key] ?? c.def.properties.find((p) => p.key === key)?.default) === true;

/** Aislamiento de los cables: un contacto abierto o sin usar no deja su red sin referencia. */
const INSULATION_OHMS = 1e9;
const insulated = new WeakMap<LowerContext['out'], Set<string>>();

/** Pone el aislamiento a tierra de las redes de la pieza que aún no lo tienen. */
function insulate(c: LowerContext): void {
  const done = insulated.get(c.out) ?? new Set([GROUND]);
  insulated.set(c.out, done);
  for (const pin of c.def.pins) {
    const net = c.net(pin.id);
    if (done.has(net)) continue;
    done.add(net);
    add(c, 'R', `aislamiento_${pin.id}`, { kind: 'R', a: net, b: GROUND, value: INSULATION_OHMS });
  }
}

const insulating =
  (lower: (c: LowerContext) => void) =>
  (c: LowerContext): void => {
    lower(c);
    insulate(c);
  };

// ───────────────────────── Acometida ─────────────────────────

/** Transformador y cables de la compañía hasta la casa: limita un cortocircuito a unos 2,5 kA. */
const SERVICE_OHMS = 0.05;
/** Puente entre neutro y tierra en el medio de desconexión principal. */
const BOND_OHMS = 1e-3;

function lowerService(c: LowerContext): void {
  const [volts, frequency] = [c.num('voltage'), c.num('frequency')];
  if (!(volts > 0)) return c.bad('tensión');
  if (!(frequency > 0)) return c.bad('frecuencia');
  const neutral = c.net('N');
  add(c, 'R', 'puente', { kind: 'R', a: neutral, b: GROUND, value: BOND_OHMS });
  const phases = c.def.pins.filter((p) => p.id.startsWith('L')).map((p) => p.id);
  phases.forEach((pin, i) => {
    const amplitude = volts * Math.SQRT2;
    const phaseDeg = i === 0 ? 0 : -120 * i;
    const source = inner(c, `fase${i + 1}`);
    const element = add(c, 'V', pin, {
      kind: 'V',
      p: source,
      n: neutral,
      dc: amplitude * Math.sin((phaseDeg * Math.PI) / 180),
      sine: { offset: 0, amplitude, frequency, phaseDeg },
      ac: { magnitude: amplitude, phaseDeg },
    });
    add(c, 'R', pin, { kind: 'R', a: source, b: c.net(pin), value: SERVICE_OHMS });
    c.out.supplies.push({ componentId: c.inst.id, kind: 'ac', ...(phases.length > 1 ? { pin } : {}), plus: source, minus: neutral, element });
  });
}

// ───────────────────────── Contactos y protecciones ─────────────────────────

/** Contacto de una protección o de un relé de sobrecarga, cerrado. */
const POLE_OHMS = 2e-3;
/** El bimetal de un relé de sobrecarga se calienta con la corriente: tiene más resistencia. */
const HEATER_OHMS = 0.02;

/**
 * Contacto que abre o cierra un mando. En tiempo real siempre existe y cambia su resistencia;
 * en los demás análisis, abierto no pone nada. Devuelve su nombre, o null si no existe.
 */
function contact(c: LowerContext, suffix: string, a: string, b: string, closed: boolean, ohms = R_CLOSED): string | null {
  if (!closed && !c.realtime) return null;
  return add(c, 'R', suffix, { kind: 'R', a, b, value: closed ? ohms : R_OPEN });
}

interface Poles {
  readonly poles: ProtectionPole[];
  readonly closed: boolean;
}

/** Polos de una protección, de cada pin de entrada al de salida. */
function poles(c: LowerContext, pairs: readonly (readonly [string, string])[]): Poles {
  const closed = flag(c, 'closed') && !c.tripped;
  const list = pairs.flatMap(([from, to], i): ProtectionPole[] => {
    const [a, b] = [c.net(from), c.net(to)];
    const element = contact(c, `polo${i + 1}`, a, b, closed, POLE_OHMS);
    return element === null ? [] : [{ element, a, b, ohms: POLE_OHMS }];
  });
  if (c.realtime && list[0]) {
    c.out.controls.push({ kind: 'switch', componentId: c.inst.id, element: list[0].element, closed, also: list.slice(1).map((p): LinkedContact => ({ element: p.element })) });
  }
  return { poles: list, closed };
}

/** Constante térmica real de un termomagnético y de un relé de sobrecarga clase 10 (s). */
const BREAKER_HEAT_SECONDS = 100;
const OVERLOAD_HEAT_SECONDS = 300;
/** El disparo magnético actúa a unas diez veces la corriente nominal. */
const MAGNETIC_FACTOR = 10;

function heatSeconds(c: LowerContext, real: number): number {
  const speed = c.num('speed');
  if (!(speed > 0)) c.bad('rapidez del disparo');
  return real / speed;
}

function lowerBreaker(c: LowerContext): void {
  const rating = c.num('rating');
  if (!(rating > 0)) return c.bad('corriente nominal');
  const count = c.def.pins.length / 2;
  const { poles: list, closed } = poles(c, Array.from({ length: count }, (_, i) => [`${2 * i + 1}`, `${2 * i + 2}`] as const));
  if (list.length === 0) return;
  c.out.protections.push({
    componentId: c.inst.id,
    kind: 'breaker',
    poles: list,
    rating,
    heatSeconds: heatSeconds(c, BREAKER_HEAT_SECONDS),
    magnetic: MAGNETIC_FACTOR * Math.SQRT2 * rating,
    opens: list.map((p) => p.element),
    closes: [],
    closed,
  });
}

/** Diferencial: suma la corriente de fase y neutro; lo que falta se está yendo por tierra. */
function lowerResidual(c: LowerContext): void {
  const sensitivity = Number.parseFloat(option(c, 'sensitivity')) / 1000;
  if (!(sensitivity > 0)) return c.bad('sensibilidad');
  const { poles: list, closed } = poles(c, [['L', 'L2'], ['N', 'N2']]);
  if (list.length === 0) return;
  c.out.protections.push({ componentId: c.inst.id, kind: 'residual', poles: list, rating: sensitivity, heatSeconds: 0.01, opens: list.map((p) => p.element), closes: [], closed });
}

/** Relé de sobrecarga: la potencia siempre pasa; al dispararse abre 95-96 y cierra 97-98. */
function lowerOverload(c: LowerContext): void {
  const rating = c.num('setting');
  if (!(rating > 0)) return c.bad('ajuste');
  const list = [1, 3, 5].map((n, i): ProtectionPole => {
    const [a, b] = [c.net(`${n}`), c.net(`${n + 1}`)];
    return { element: add(c, 'R', `polo${i + 1}`, { kind: 'R', a, b, value: HEATER_OHMS }), a, b, ohms: HEATER_OHMS };
  });
  const closed = !c.tripped;
  const nc = contact(c, 'nc', c.net('95'), c.net('96'), closed);
  const no = contact(c, 'na', c.net('97'), c.net('98'), !closed);
  c.out.protections.push({
    componentId: c.inst.id,
    kind: 'overload',
    poles: list,
    rating,
    heatSeconds: heatSeconds(c, OVERLOAD_HEAT_SECONDS),
    opens: nc === null ? [] : [nc],
    closes: no === null ? [] : [no],
    closed,
  });
  if (c.realtime && nc !== null) c.out.controls.push({ kind: 'button', componentId: c.inst.id, element: nc, closed });
}

// ───────────────────────── Apagadores y botones ─────────────────────────

/** Contactos de cada apagador: los que se cierran con la palanca arriba y los que se abren. */
const SWITCH_CONTACTS: Readonly<Record<string, { readonly up: readonly (readonly [string, string])[]; readonly down: readonly (readonly [string, string])[] }>> = {
  sencillo: { up: [['1', '2']], down: [] },
  escalera: { up: [['COM', '2']], down: [['COM', '1']] },
  cruce: { up: [['A1', 'B2'], ['A2', 'B1']], down: [['A1', 'B1'], ['A2', 'B2']] },
};

function lowerWallSwitch(c: LowerContext): void {
  const type = c.def.models.mna?.['contacts'];
  const spec = typeof type === 'string' ? SWITCH_CONTACTS[type] : undefined;
  if (!spec) return c.bad('su tipo de contacto');
  const up = flag(c, 'closed');
  const close = spec.up.map(([a, b], i) => contact(c, `arriba${i + 1}`, c.net(a), c.net(b), up));
  const open = spec.down.map(([a, b], i) => contact(c, `abajo${i + 1}`, c.net(a), c.net(b), !up));
  const [first, ...rest] = close;
  if (!c.realtime || first === null || first === undefined) return;
  const linked = (names: readonly (string | null)[], inverted: boolean): LinkedContact[] => names.flatMap((element) => (element === null ? [] : [{ element, ...(inverted ? { inverted } : {}) }]));
  c.out.controls.push({ kind: 'switch', componentId: c.inst.id, element: first, closed: up, also: [...linked(rest, false), ...linked(open, true)] });
}

/** Botón de una estación: el de arranque cierra al pulsarlo (NA) y el de paro abre (NC). */
function lowerStation(c: LowerContext): void {
  const normallyClosed = option(c, 'contact').includes('NC');
  const element = contact(c, '', c.net('1'), c.net('2'), normallyClosed);
  if (!c.realtime || element === null) return;
  c.out.controls.push({ kind: 'button', componentId: c.inst.id, element, closed: false, ...(normallyClosed ? { inverted: true } : {}) });
}

// ───────────────────────── Cargas ─────────────────────────

/** Resistencia de la rama inductiva respecto a su reactancia: el arranque se asienta en un par de ciclos. */
const COIL_LOSS = 0.1;

interface AcLoad {
  /** Potencia activa (W), tensión nominal (V) y factor de potencia. */
  readonly watts: number;
  readonly volts: number;
  readonly pf: number;
}

/**
 * Carga de alterna: resistencia en paralelo con una bobina que toma la potencia reactiva. En
 * paralelo, al cortar la corriente la bobina se descarga en su resistencia y no aparecen picos
 * de tensión imposibles.
 */
function acLoad(c: LowerContext, suffix: string, a: string, b: string, load: AcLoad, frequency = 60): void {
  const reactive = load.watts * Math.tan(Math.acos(load.pf));
  const withCoil = reactive > 0.01 * load.watts;
  const resistive = load.watts - (withCoil ? COIL_LOSS * reactive : 0);
  add(c, 'R', suffix, { kind: 'R', a, b, value: load.volts ** 2 / resistive });
  if (!withCoil) return;
  const reactance = load.volts ** 2 / (reactive * (1 + COIL_LOSS ** 2));
  const mid = inner(c, `${suffix}~bobina`);
  add(c, 'R', `${suffix}_bobina`, { kind: 'R', a, b: mid, value: COIL_LOSS * reactance });
  add(c, 'L', `${suffix}_bobina`, { kind: 'L', a: mid, b, value: reactance / (2 * Math.PI * frequency), ic: 0 });
}

/** Aparatos que se enchufan en un contacto. */
export const APPLIANCES: Readonly<Record<string, { readonly watts: number; readonly pf: number }>> = {
  'cargador de celular': { watts: 10, pf: 1 },
  televisor: { watts: 120, pf: 1 },
  refrigerador: { watts: 250, pf: 0.8 },
  lavadora: { watts: 500, pf: 0.8 },
  plancha: { watts: 1200, pf: 1 },
  'horno de microondas': { watts: 1400, pf: 0.95 },
  'calefactor eléctrico': { watts: 1500, pf: 1 },
};

/** Cortocircuito al final de un circuito, contando su cable: unos 350 A, que dispara el derivado y no el principal. */
const SHORT_OHMS = 0.3;
const DAMP_LEAK_OHMS = 1600;
/** Resistencia de una persona mojada, de la mano a los pies. */
const BODY_OHMS = 1500;

/** Falla de un aparato entre su fase viva `live`, el otro conductor y su carcasa. */
function fault(c: LowerContext, live: string, other: string, chassis: string): void {
  c.out.chassis.push({ componentId: c.inst.id, net: chassis });
  switch (option(c, 'fault')) {
    case 'ninguna':
      return;
    case 'cortocircuito':
      add(c, 'R', 'falla', { kind: 'R', a: live, b: other, value: SHORT_OHMS });
      return;
    case 'fase tocando la carcasa':
      add(c, 'R', 'falla', { kind: 'R', a: live, b: chassis, value: SHORT_OHMS });
      return;
    case 'fuga por humedad':
      add(c, 'R', 'falla', { kind: 'R', a: live, b: chassis, value: DAMP_LEAK_OHMS });
      return;
    case 'persona tocando la fase':
      add(c, 'R', 'falla', { kind: 'R', a: live, b: GROUND, value: BODY_OHMS });
      return;
    default:
      c.bad('falla');
  }
}

/** La clavija: un contacto entre la fase y el aparato, que se quita y se pone en marcha. */
function plug(c: LowerContext, phase: string): string {
  const live = inner(c, 'clavija');
  const plugged = flag(c, 'plugged');
  const element = contact(c, 'clavija', phase, live, plugged);
  if (c.realtime && element !== null) c.out.controls.push({ kind: 'switch', componentId: c.inst.id, element, closed: plugged });
  return live;
}

function lowerOutlet(c: LowerContext): void {
  const name = option(c, 'appliance');
  const [n, pe] = [c.net('N'), c.net('PE')];
  const live = plug(c, c.net('L'));
  const other = name === 'otro';
  const appliance = other ? { watts: c.num('power'), pf: 1 } : APPLIANCES[name];
  if (!appliance) return c.bad('aparato');
  if (!(appliance.watts > 0)) return c.bad('potencia');
  acLoad(c, 'aparato', live, n, { ...appliance, volts: 127 });
  fault(c, live, n, pe);
  c.out.indicators.push({ kind: 'load', componentId: c.inst.id, plus: live, minus: n, volts: 127 });
}

function lowerAppliance(c: LowerContext): void {
  const load = { watts: c.num('power'), volts: c.num('voltage'), pf: c.num('pf') };
  if (!(load.watts > 0)) return c.bad('potencia');
  if (!(load.volts > 0)) return c.bad('tensión');
  if (!(load.pf >= 0.2 && load.pf <= 1)) return c.bad('factor de potencia');
  const [b, pe] = [c.net('2'), c.net('PE')];
  const live = plug(c, c.net('1'));
  acLoad(c, 'aparato', live, b, load);
  fault(c, live, b, pe);
  c.out.indicators.push({ kind: 'load', componentId: c.inst.id, plus: live, minus: b, volts: load.volts });
}

/** Foco o luz piloto: resistencia que toma su potencia a su tensión nominal. */
function lowerLamp(c: LowerContext): void {
  const [watts, volts] = [c.kind === 'PILOT' ? 1 : c.num('power'), c.num('voltage')];
  if (!(watts > 0)) return c.bad('potencia');
  if (!(volts > 0)) return c.bad('tensión');
  const [a, b] = [c.net('1'), c.net('2')];
  add(c, 'R', '', { kind: 'R', a, b, value: volts ** 2 / watts });
  c.out.indicators.push({ kind: 'load', componentId: c.inst.id, plus: a, minus: b, volts });
}

// ───────────────────────── Contactor ─────────────────────────

/** Nodo de memoria: se carga con `CHARGE` siemens y se olvida en `memory` segundos. */
const MEMORY_FARADS = 1e-6;

interface Memory {
  /** Fuente interna y nodo que guarda el estado. */
  readonly supply: string;
  readonly node: string;
  readonly chargeSeconds: number;
  readonly forgetSeconds: number;
}

function memory(c: LowerContext, m: Memory, suffix: string): void {
  add(c, 'R', suffix, { kind: 'R', a: m.node, b: GROUND, value: m.forgetSeconds / MEMORY_FARADS });
  add(c, 'C', suffix, { kind: 'C', a: m.node, b: GROUND, value: MEMORY_FARADS, ic: 0, latch: true });
}

/** Carga la memoria mientras |V(plus) − V(minus)| supera el umbral, en los dos semiciclos. */
function sense(c: LowerContext, m: Memory, suffix: string, plus: string, minus: string, threshold: number): void {
  const gate = { kind: 'G', a: m.supply, b: m.node, gOn: MEMORY_FARADS / m.chargeSeconds, gOff: 1e-15, vth: threshold, width: 0.02 * threshold } as const;
  add(c, 'B', `${suffix}_mas`, { ...gate, cp: plus, cn: minus });
  add(c, 'B', `${suffix}_menos`, { ...gate, cp: minus, cn: plus });
}

/** Consumo de la bobina ya cerrada. */
const COIL_VOLT_AMPS = 10;
/** La armadura entra con el 75 % de su tensión y tarda unos 30 ms en soltarse. */
const PULL_IN = 0.75;
const CONTACT_WIDTH = 0.02;

function lowerContactor(c: LowerContext): void {
  const volts = Number.parseFloat(option(c, 'coil'));
  if (!(volts > 0)) return c.bad('tensión de la bobina');
  const [a1, a2] = [c.net('A1'), c.net('A2')];
  add(c, 'R', 'bobina', { kind: 'R', a: a1, b: a2, value: volts ** 2 / COIL_VOLT_AMPS });
  const m: Memory = { supply: inner(c, 'memoria'), node: inner(c, 'armadura'), chargeSeconds: 1e-3, forgetSeconds: 0.04 };
  add(c, 'V', 'memoria', { kind: 'V', p: m.supply, n: GROUND, dc: 1 });
  memory(c, m, 'armadura');
  sense(c, m, 'bobina', a1, a2, PULL_IN * volts * Math.SQRT2);
  const moving = { kind: 'G', cp: m.node, cn: GROUND, gOff: 1 / R_OPEN, vth: 0.5 } as const;
  for (const [i, from] of ['1', '3', '5'].entries()) add(c, 'B', `polo${i + 1}`, { ...moving, a: c.net(from), b: c.net(`${Number(from) + 1}`), gOn: 1 / POLE_OHMS, width: CONTACT_WIDTH });
  add(c, 'B', 'aux_na', { ...moving, a: c.net('13'), b: c.net('14'), gOn: 100, width: CONTACT_WIDTH });
  add(c, 'B', 'aux_nc', { ...moving, a: c.net('21'), b: c.net('22'), gOn: 100, width: -CONTACT_WIDTH });
  c.out.indicators.push({ kind: 'contactor', componentId: c.inst.id, plus: m.node, minus: GROUND });
}

// ───────────────────────── Motor trifásico ─────────────────────────

export const WATTS_PER_HP = 746;
/** Rendimiento y factor de potencia típicos de un motor de jaula de unos pocos HP, a plena carga. */
export const MOTOR_EFFICIENCY = 0.84;
export const MOTOR_POWER_FACTOR = 0.82;
/** Corriente de arranque respecto a la nominal. */
const INRUSH = 6;
/** Con menos del 78 % de su tensión, o sin una fase, no hay par para girar. */
const STALL = 0.776;
const FILTER_OHMS = 1e6;
/** Aislamiento de los devanados. Con el contactor abierto es lo único que los une al resto: con mucho más, el redondeo movería sus tensiones y el paso no convergería. */
const WINDING_LEAK_OHMS = 1e5;
const SPIN_UP_SECONDS = 0.12;
const COAST_SECONDS = 1;

/** Corriente nominal de línea (A eficaces) de un motor trifásico. */
export const motorCurrent = (hp: number, lineVolts: number): number => (hp * WATTS_PER_HP) / (Math.sqrt(3) * lineVolts * MOTOR_EFFICIENCY * MOTOR_POWER_FACTOR);

/**
 * Motor de inducción en estrella, a plena carga. Cada fase es su carga de régimen más una rama
 * de arranque que desaparece al coger velocidad.
 *
 * El sentido lo dan dos filtros RC de secuencia: con las fases en un orden, la salida de uno
 * llega a 1,37 veces la tensión de línea y la del otro se queda en 0,37; al cruzar dos fases se
 * cambian los papeles, y si falta una fase ninguno pasa de 0,8. Cada filtro carga la memoria de
 * un sentido de giro, que se descarga despacio (la inercia).
 */
function lowerMotor3(c: LowerContext): void {
  const [hp, line, rpm] = [c.num('power'), c.num('voltage'), c.num('rpm')];
  if (!(hp > 0)) return c.bad('potencia');
  if (!(line > 0)) return c.bad('tensión');
  if (!(rpm > 0)) return c.bad('velocidad');
  const [u, v, w] = [c.net('U'), c.net('V'), c.net('W')];
  const star = inner(c, 'estrella');
  const phaseVolts = line / Math.sqrt(3);
  const amps = motorCurrent(hp, line);
  const watts = (hp * WATTS_PER_HP) / MOTOR_EFFICIENCY / 3;

  const supply = inner(c, 'memoria');
  // Algo más de 1 V para que, con la descarga, la velocidad llegue a la nominal.
  add(c, 'V', 'memoria', { kind: 'V', p: supply, n: GROUND, dc: 1.3 });
  const [right, left, any] = [inner(c, 'derecha'), inner(c, 'izquierda'), inner(c, 'giro')];
  const threshold = STALL * line * Math.SQRT2 * 1.366;
  const farads = 1 / (2 * Math.PI * 60 * FILTER_OHMS);
  const direction = (node: string, side: string, resistorTo: string, capacitorTo: string): void => {
    const filter = inner(c, `filtro_${side}`);
    add(c, 'R', `filtro_${side}`, { kind: 'R', a: resistorTo, b: filter, value: FILTER_OHMS });
    add(c, 'C', `filtro_${side}`, { kind: 'C', a: filter, b: capacitorTo, value: farads, ic: 0 });
    const m: Memory = { supply, node, chargeSeconds: SPIN_UP_SECONDS / 2, forgetSeconds: COAST_SECONDS };
    memory(c, m, side);
    sense(c, m, side, filter, v, threshold);
    // Suma de los dos sentidos: apaga la rama de arranque.
    add(c, 'R', `giro_${side}`, { kind: 'R', a: node, b: any, value: (200 * COAST_SECONDS) / MEMORY_FARADS });
  };
  direction(right, 'derecha', w, u);
  direction(left, 'izquierda', u, w);

  for (const [name, phase] of [['u', u], ['v', v], ['w', w]] as const) {
    acLoad(c, name, phase, star, { watts, volts: phaseVolts, pf: MOTOR_POWER_FACTOR });
    add(c, 'B', `arranque_${name}`, { kind: 'G', a: phase, b: star, cp: any, cn: GROUND, gOn: ((INRUSH - 1) * amps) / phaseVolts, gOff: 1 / R_OPEN, vth: 0.35, width: -0.02 });
  }
  add(c, 'R', 'estrella', { kind: 'R', a: star, b: GROUND, value: WINDING_LEAK_OHMS });
  c.out.chassis.push({ componentId: c.inst.id, net: c.net('PE') });
  c.out.indicators.push({ kind: 'motor3', componentId: c.inst.id, plus: right, minus: left, rpm });
}

/** Protecciones: disparadas siguen en el circuito, con sus contactos cambiados. */
export const TRIPPING_KINDS: ReadonlySet<string> = new Set<AnalogElementKind>(['BREAKER', 'RCD', 'OVERLOAD']);

type InstallationKind = 'SERVICE' | 'BREAKER' | 'RCD' | 'WSWITCH' | 'OUTLET' | 'LAMP' | 'APPLIANCE' | 'CONTACTOR' | 'OVERLOAD' | 'MOTOR3' | 'STATION' | 'PILOT';

export const INSTALLATION_LOWERERS: Readonly<Record<InstallationKind, (c: LowerContext) => void>> = {
  SERVICE: insulating(lowerService),
  BREAKER: insulating(lowerBreaker),
  RCD: insulating(lowerResidual),
  WSWITCH: insulating(lowerWallSwitch),
  OUTLET: insulating(lowerOutlet),
  LAMP: insulating(lowerLamp),
  APPLIANCE: insulating(lowerAppliance),
  CONTACTOR: insulating(lowerContactor),
  OVERLOAD: insulating(lowerOverload),
  MOTOR3: insulating(lowerMotor3),
  STATION: insulating(lowerStation),
  PILOT: insulating(lowerLamp),
};
