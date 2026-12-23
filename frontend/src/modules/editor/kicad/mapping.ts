import { checkPropertyValue, parseEngineering, type ComponentDefinition, type PropertyValue } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import { t } from '../../../app/i18n';
import type { Resolver } from '../../../stores/circuit/geometry';
import { PINS_FIELD, PROPS_FIELD, TYPE_FIELD, kicadValue, pinNumbers } from './parts';

/**
 * Qué pieza del simulador corresponde a cada símbolo de KiCad. Se reconoce por el nombre en
 * sus bibliotecas (Device, Transistor_BJT, 74xx…) y los pines por nombre o por número. Lo que
 * no está aquí se importa como pieza sin simulación, con su símbolo y sus conexiones.
 */

export interface KicadPin {
  readonly number: string;
  readonly name: string;
  readonly type: string;
}

export interface KicadPart {
  /** Nombre del símbolo sin la biblioteca. */
  readonly symbol: string;
  readonly library: string;
  readonly value: string;
  readonly description: string;
  readonly pins: readonly KicadPin[];
  readonly fields: Readonly<Record<string, string>>;
}

export interface PartMatch {
  readonly typeId: string;
  /** Pin de la aplicación de cada número de patilla de KiCad. */
  readonly pins: ReadonlyMap<string, string>;
  readonly props: ComponentInstance['props'];
  /** Lo que se ha tenido que cambiar (un modelo que no está, un valor que no se entiende). */
  readonly note?: string;
}

/** «4k7», «100nF», «4R7», «10uF/25V», «DC 5»: el número que representan, o null. */
export function parseValue(text: string): number | null {
  const clean = text.trim().replace(/^(dc|ac)\s*/i, '').split(/[\s/|;]+(?=\D|\d[\d.,]*\s*[vVwW%]|$)/)[0] ?? '';
  const s = clean.replace(/[Ωω]/g, '').replace(/ohms?$/i, '').replace(/^(\d+)[rR](\d*)$/, (_, a: string, b: string) => `${a}.${b || '0'}`).replace(/meg/i, 'M');
  if (!/^[+-]?[\d.,]/.test(s)) return null;
  return parseEngineering(s) ?? parseEngineering(s.replace(/(hz|[fhvaw])$/i, ''));
}

type Pins = Map<string, string>;

const byNumber = (part: KicadPart, table: Readonly<Record<string, string>>): Pins => new Map(part.pins.flatMap((p) => (table[p.number] === undefined ? [] : [[p.number, table[p.number] as string] as const])));
/** Pines por su nombre (el primero que encaje gana). */
const byName = (part: KicadPart, rules: readonly (readonly [RegExp, string])[]): Pins =>
  new Map(
    part.pins.flatMap((p) => {
      const hit = rules.find(([re]) => re.test(p.name));
      return hit ? [[p.number, hit[1]] as const] : [];
    }),
  );
const TWO = { '1': '1', '2': '2' };
const DIODE_NAMES = [[/^A/i, 'A'], [/^[KC]/i, 'K']] as const;
const diodePins = (part: KicadPart): Pins => {
  const named = byName(part, DIODE_NAMES);
  return named.size === 2 ? named : byNumber(part, { '1': 'K', '2': 'A' });
};
const POLAR = [[/^\+$/, '+'], [/^-$/, '-']] as const;
const polarPins = (part: KicadPart): Pins => {
  const named = byName(part, POLAR);
  return named.size === 2 ? named : byNumber(part, { '1': '+', '2': '-' });
};

interface Rule {
  readonly test: (p: KicadPart) => boolean;
  readonly typeId: string;
  readonly pins: (p: KicadPart) => Pins;
  /** Propiedad numérica que sale del valor. */
  readonly number?: string;
  /** Propiedad de lista (modelo) que sale del nombre o del valor. */
  readonly model?: string;
  readonly props?: (p: KicadPart) => ComponentInstance['props'];
}

const name = (re: RegExp) => (p: KicadPart): boolean => re.test(p.symbol);
const described = (kind: RegExp, symbol: RegExp) => (p: KicadPart): boolean => symbol.test(p.symbol) || (/^Transistor_/.test(p.library) && kind.test(p.description) && !/dual|array|darlington|igbt|jfet/i.test(p.description));
const BJT = [[/^B$/, 'B'], [/^C$/, 'C'], [/^E$/, 'E']] as const;
const MOS = [[/^G$/, 'G'], [/^D$/, 'D'], [/^S$/, 'S']] as const;
const OPAMP = [[/^-$/, 'IN-'], [/^\+$/, 'IN+'], [/^V(\+|CC|DD|S\+)$/i, 'V+'], [/^(V-|VEE|VSS|VS-|GND)$/i, 'V-']] as const;

/** Parámetros del simulador de KiCad: «dc=5 ampl=1 f=1k», o el antiguo «SIN(0 1 1k)». */
function simParams(p: KicadPart): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of (p.fields['Sim.Params'] ?? '').matchAll(/\b(\w{1,32})="?([^\s"]{1,64})/g)) {
    const v = parseValue(m[2] as string);
    if (v !== null) out[m[1] as string] = v;
  }
  const sin = /sin(?:e)?\s*\(([^)]*)\)/i.exec(p.value);
  sin?.[1]?.trim().split(/[\s,]+/).forEach((s, i) => {
    const v = parseValue(s);
    const k = ['dc', 'ampl', 'f'][i];
    if (k && v !== null) out[k] = v;
  });
  return out;
}

const pick = (o: Record<string, number | undefined>): ComponentInstance['props'] => Object.fromEntries(Object.entries(o).filter((e): e is [string, number] => e[1] !== undefined));

const GATES: readonly (readonly [RegExp, string])[] = [
  [/^74[A-Z]*(00|01|03|37|38|132)$|^40(11|93)B?$/, 'logic.nand'],
  [/^74[A-Z]*(02|28)$|^4001B?$/, 'logic.nor'],
  [/^74[A-Z]*(04|05|06|14)$|^(4069|40106)[A-Z]*$/, 'logic.not'],
  [/^74[A-Z]*(08|09)$|^4081B?$/, 'logic.and'],
  [/^74[A-Z]*32$|^4071B?$/, 'logic.or'],
  [/^74[A-Z]*(86|136)$|^40(70|30)B?$/, 'logic.xor'],
];

const ARDUINO = [
  [/^D?(\d+)(\/|$)/, 'D'],
  [/A(\d)$/, 'A'],
] as const;

/** Pines de una placa Arduino: «D0/RX», «SDA/A4», «+5V»… */
function arduinoPins(p: KicadPart): Pins {
  const out: Pins = new Map();
  let grounds = 0;
  for (const pin of p.pins) {
    const special = { '3V3': '3V3', '+3V3': '3V3', '+5V': '5V', '5V': '5V' }[pin.name];
    const hit = ARDUINO.flatMap(([re, prefix]) => {
      const m = re.exec(pin.name);
      return m ? [`${prefix}${m[1]}`] : [];
    })[0];
    if (special) out.set(pin.number, special);
    else if (pin.name === 'GND') out.set(pin.number, grounds++ === 0 ? 'GND' : 'GND2');
    else if (hit) out.set(pin.number, hit);
  }
  return out;
}

const RULES: readonly Rule[] = [
  { test: name(/^R(_Small|_US|_Small_US|_45deg|_Shunt|_Shunt_US)?$/), typeId: 'passive.resistor', pins: (p) => byNumber(p, TWO), number: 'resistance' },
  { test: name(/^(R_Photo|LDR\w*)$/), typeId: 'sensor.ldr', pins: (p) => byNumber(p, TWO) },
  { test: name(/^Thermistor(_NTC)?(_US)?$/), typeId: 'sensor.ntc', pins: (p) => byNumber(p, TWO), number: 'r25' },
  { test: name(/^R_Potentiometer(_Trim|_Small)?(_US)?$/), typeId: 'passive.potentiometer', pins: (p) => byNumber(p, { '1': '1', '2': 'W', '3': '2' }), number: 'resistance' },
  { test: name(/^(C_Polarized(_Small)?(_US)?|CP\d?(_Small)?)$/), typeId: 'passive.capacitor-electrolytic', pins: polarPins, number: 'capacitance' },
  { test: name(/^C(_Small|_45deg)?$/), typeId: 'passive.capacitor', pins: (p) => byNumber(p, TWO), number: 'capacitance' },
  { test: name(/^L(_Small|_Iron|_Ferrite|_Iron_Small|_Ferrite_Small|_45deg)?$|^INDUCTOR(_SMALL)?$/), typeId: 'passive.inductor', pins: (p) => byNumber(p, TWO), number: 'inductance' },
  { test: name(/^(Fuse|Polyfuse)(_Small)?$/), typeId: 'passive.fuse', pins: (p) => byNumber(p, TWO), number: 'rating' },
  { test: name(/^LED(_Small|_45deg)?(_Filled)?$/), typeId: 'semiconductor.led', pins: diodePins, props: (p) => ledColor(p.value) },
  { test: (p) => p.pins.length === 2 && (/^D_Zener(_Small)?(_Filled)?$/.test(p.symbol) || (p.library === 'Diode' && /zener/i.test(p.description))), typeId: 'semiconductor.zener', pins: diodePins, props: (p) => zenerVoltage(p) },
  { test: (p) => p.pins.length === 2 && (/^(D|D_Small|D_45deg|D_Schottky|D_Schottky_Small|DIODE)(_Filled)?$/.test(p.symbol) || (p.library === 'Diode' && !/tvs|bridge|photo/i.test(p.description))), typeId: 'semiconductor.diode', pins: diodePins, model: 'model' },
  { test: name(/^D_Bridge_/), typeId: 'semiconductor.bridge-rectifier', pins: bridgePins },
  { test: described(/\bNPN\b/, /^(Q_NPN_[BCE]{3,4}|NPN)$/), typeId: 'semiconductor.npn', pins: (p) => byName(p, BJT), model: 'model' },
  { test: described(/\bPNP\b/, /^(Q_PNP_[BCE]{3,4}|PNP)$/), typeId: 'semiconductor.pnp', pins: (p) => byName(p, BJT), model: 'model' },
  { test: described(/N-Channel/i, /^(Q_NMOS_[DGS]{3,4}|NMOS)$/), typeId: 'semiconductor.nmos', pins: (p) => byName(p, MOS), model: 'model' },
  { test: described(/P-Channel/i, /^(Q_PMOS_[DGS]{3,4}|PMOS)$/), typeId: 'semiconductor.pmos', pins: (p) => byName(p, MOS), model: 'model' },
  { test: (p) => /^(Q_|D_)?SCR(_[AGK]{3})?$/.test(p.symbol) || (p.library === 'Triac_Thyristor' && p.pins.some((q) => q.name === 'K')), typeId: 'semiconductor.thyristor', pins: (p) => byName(p, [[/^A$/, 'A'], [/^[KC]$/, 'K'], [/^G$/, 'G']]), model: 'model' },
  { test: (p) => /^(Q_)?TRIAC(_\w+)?$/i.test(p.symbol) || (p.library === 'Triac_Thyristor' && p.pins.some((q) => /^(A1|MT1|T1)$/.test(q.name))), typeId: 'semiconductor.triac', pins: (p) => byName(p, [[/^(A1|MT1|T1)$/, 'MT1'], [/^(A2|MT2|T2)$/, 'MT2'], [/^G$/, 'G']]), model: 'model' },
  { test: (p) => p.pins.length === 4 && /^(PC|LTV-?|EL|TLP|SFH)8[127]7/.test(p.symbol), typeId: 'semiconductor.optocoupler', pins: (p) => byNumber(p, { '1': 'A', '2': 'K', '3': 'E', '4': 'C' }) },
  { test: name(/^MOC30[0-8]\d/), typeId: 'semiconductor.optotriac', pins: (p) => byNumber(p, { '1': 'A', '2': 'K', '4': 'T1', '6': 'T2' }), props: (p) => ({ model: /^MOC30[3468]/.test(p.symbol) ? 'MOC3041 (cruce por cero)' : 'MOC3021 (disparo inmediato)' }) },
  { test: name(/^Solar_Cells?$/), typeId: 'power.solar-panel', pins: polarPins },
  { test: name(/^(NE|SE|SA|NA|LMC?|TLC|ICM7)555/), typeId: 'semiconductor.timer-555', pins: (p) => byNumber(p, { '1': 'GND', '2': 'TRIG', '3': 'OUT', '4': 'RST', '5': 'CTRL', '6': 'THR', '7': 'DIS', '8': 'VCC' }) },
  { test: name(/^(L|LM|uA|MC|KA)?7805/), typeId: 'power.regulator-7805', pins: (p) => byName(p, [[/^V?I/i, 'IN'], [/^GND/i, 'GND'], [/^V?O/i, 'OUT']]) },
  { test: name(/^LM317(?!L_SO)/), typeId: 'power.regulator-lm317', pins: (p) => byName(p, [[/^ADJ/i, 'ADJ'], [/^V?I/i, 'IN'], [/^V?O/i, 'OUT']]) },
  { test: name(/^(Transformer_1P_1S)$/), typeId: 'power.transformer', pins: (p) => byNumber(p, { '1': 'P1', '2': 'P2', '3': 'S1', '4': 'S2' }) },
  { test: name(/^Relay_SPDT$/), typeId: 'electromechanical.relay', pins: (p) => byNumber(p, { A1: 'A1', A2: 'A2', '11': 'COM', '12': 'NC', '14': 'NO' }) },
  { test: name(/^SW_Push(_45deg)?$/), typeId: 'electromechanical.pushbutton', pins: (p) => byNumber(p, TWO) },
  { test: name(/^(SW_SPST|SW_DIP_x01)$/), typeId: 'electromechanical.switch-spst', pins: (p) => byNumber(p, TWO) },
  { test: name(/^Buzzer$/), typeId: 'actuator.buzzer', pins: polarPins },
  { test: name(/^(Speaker|Earphone)$/), typeId: 'actuator.earphone', pins: (p) => byNumber(p, TWO), number: 'resistance' },
  { test: name(/^Motor_DC(_ALT)?$/), typeId: 'actuator.dc-motor', pins: polarPins },
  { test: name(/^(Battery|Battery_Cell|VDC|VSOURCE|DC)$/), typeId: 'power.dc-voltage', pins: polarPins, number: 'voltage', props: (p) => pick({ voltage: simParams(p)['dc'] }) },
  { test: name(/^VSIN$/), typeId: 'power.ac-voltage', pins: polarPins, props: (p) => pick({ amplitude: simParams(p)['ampl'], offset: simParams(p)['dc'], frequency: simParams(p)['f'] }) },
  { test: name(/^IDC$/), typeId: 'power.dc-current', pins: (p) => byNumber(p, { '1': '+', '2': '-' }), number: 'current', props: (p) => pick({ current: simParams(p)['dc'] }) },
  { test: name(/^Voltmeter_DC$/), typeId: 'instrument.voltmeter', pins: polarPins },
  { test: name(/^Ammeter_DC$/), typeId: 'instrument.ammeter', pins: polarPins },
  { test: name(/^Arduino_UNO/), typeId: 'board.arduino-uno', pins: arduinoPins },
  { test: name(/^Arduino_Nano_v[23]/), typeId: 'board.arduino-nano', pins: arduinoPins },
  { test: name(/^ATtiny85-20P$/), typeId: 'board.attiny85', pins: (p) => byNumber(p, { '1': 'PB5', '2': 'PB3', '3': 'PB4', '4': 'GND', '5': 'PB0', '6': 'PB1', '7': 'PB2', '8': 'VCC' }) },
];

function bridgePins(p: KicadPart): Pins {
  let ac = 0;
  return new Map(p.pins.flatMap((pin) => (/^[+-]$/.test(pin.name) ? [[pin.number, pin.name] as const] : [[pin.number, ac++ === 0 ? 'AC1' : 'AC2'] as const])));
}

const COLORS: readonly (readonly [RegExp, string])[] = [
  [/red|roj/i, 'rojo'],
  [/green|verd/i, 'verde'],
  [/yellow|amar/i, 'amarillo'],
  [/blue|azul/i, 'azul'],
  [/white|blanc/i, 'blanco'],
];
const ledColor = (value: string): ComponentInstance['props'] => {
  const hit = COLORS.find(([re]) => re.test(value));
  return hit ? { color: hit[1] } : {};
};

/** Tensión de un Zener: «5V1», «BZX55C5V1», «5.1V» o el campo del valor. */
function zenerVoltage(p: KicadPart): ComponentInstance['props'] {
  const m = /(\d{1,4})V(\d{0,3})/i.exec(p.value) ?? /(\d{1,4})V(\d{0,3})/i.exec(p.symbol);
  const v = m ? Number(`${m[1]}.${m[2] || '0'}`) : parseValue(p.value);
  return v !== null && v > 0 ? { voltage: v } : {};
}

const defaults = (def: ComponentDefinition): Record<string, PropertyValue> => Object.fromEntries(def.properties.map((p) => [p.key, p.default]));

/** Solo las propiedades que existen y son válidas. */
function validProps(def: ComponentDefinition, props: Readonly<Record<string, unknown>>): Record<string, PropertyValue> {
  const out: Record<string, PropertyValue> = {};
  for (const p of def.properties) {
    const v = props[p.key];
    if ((typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') && checkPropertyValue(p, v) === null) out[p.key] = v;
  }
  return out;
}

/** Aplica el valor escrito en KiCad a la propiedad que la pieza enseña. */
function applyValue(def: ComponentDefinition, key: string, value: string, props: Record<string, PropertyValue>): string | undefined {
  const prop = def.properties.find((p) => p.key === key);
  if (!prop) return undefined;
  if (prop.type === 'enum') {
    const wanted = value.toLowerCase();
    const option = prop.options.find((o) => o.toLowerCase() === wanted) ?? prop.options.find((o) => wanted.startsWith(o.toLowerCase()));
    if (option === undefined) return t('{0} no está en el catálogo: se usa {1}', { 0: value || '?', 1: String(props[key] ?? prop.default) });
    props[key] = option;
    return undefined;
  }
  if (prop.type !== 'number') return undefined;
  const read = parseValue(value);
  // Una resistencia de 0 Ω es un puente: aquí, la más pequeña que admite la pieza.
  const v = read === 0 && prop.min !== undefined && prop.min > 0 ? Math.max(prop.min, 1e-3) : read;
  if (v === null || checkPropertyValue(prop, v) !== null) return t('no se entiende el valor «{0}»', { 0: value });
  props[key] = v;
  return undefined;
}

/** Campo oculto con un objeto JSON; vacío si falta o está mal. */
function jsonField(part: KicadPart, name: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(part.fields[name] ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Pieza que salió de Electronics Lab: vuelve tal cual, con lo que se haya cambiado en su valor. */
function matchOwn(part: KicadPart, resolve: Resolver): PartMatch | null {
  const def = resolve(part.fields[TYPE_FIELD] ?? '');
  if (!def) return null;
  // Campo tocado a mano: se queda con los valores por defecto y el del símbolo.
  const saved = jsonField(part, PROPS_FIELD);
  const props = { ...defaults(def), ...validProps(def, saved) };
  const before = kicadValue(def, { props } as ComponentInstance);
  const note = def.valueProperty !== undefined && part.value !== before ? applyValue(def, def.valueProperty, part.value, props) : undefined;
  const fixed = jsonField(part, PINS_FIELD);
  const pins = new Map([...pinNumbers(def, props)].map(([id, number]) => [typeof fixed[id] === 'string' ? fixed[id] : number, id] as const));
  return { typeId: def.typeId, pins, props, ...(note ? { note } : {}) };
}

/** Una unidad de un integrado con varias puertas u operacionales. */
function matchUnit(part: KicadPart): { typeId: string; pins: Pins } | null {
  const gate = GATES.find(([re]) => re.test(part.symbol));
  if (gate) {
    const inputs = part.pins.filter((p) => p.type === 'input');
    const [output] = part.pins.filter((p) => /output|open_collector|tri_state/.test(p.type));
    const wanted = gate[1] === 'logic.not' ? 1 : 2;
    if (!output || inputs.length !== wanted) return null;
    return { typeId: gate[1], pins: new Map([...inputs.map((p, i) => [p.number, i === 0 ? 'A' : 'B'] as const), [output.number, 'Y'] as const]) };
  }
  if (!/^Amplifier_|^Simulation_SPICE$|^Comparator$/.test(part.library) && !/^(Opamp|OPAMP|Generic_Opamp)/.test(part.symbol)) return null;
  const pins = byName(part, OPAMP);
  const output = part.pins.find((p) => p.type === 'output' && !pins.has(p.number));
  const found = new Set(pins.values());
  if (!output || !found.has('IN+') || !found.has('IN-')) return null;
  pins.set(output.number, 'OUT');
  return { typeId: 'analog.opamp', pins };
}

/** Qué hacer con la unidad de alimentación de un integrado: la del operacional se une, la de las puertas sobra. */
export function supplyOf(symbol: Pick<KicadPart, 'symbol' | 'library' | 'pins'>, firstUnit: readonly KicadPin[]): 'opamp' | 'gate' | null {
  if (symbol.pins.length === 0 || symbol.pins.some((p) => p.type !== 'power_in')) return null;
  const main = matchUnit({ ...symbol, pins: firstUnit, value: '', description: '', fields: {} });
  if (!main) return null;
  return main.typeId === 'analog.opamp' ? 'opamp' : 'gate';
}

/** Pin de alimentación de un operacional según su nombre. */
export const supplyPin = (name: string): 'V+' | 'V-' => (OPAMP.some(([re, id]) => id === 'V+' && re.test(name)) ? 'V+' : 'V-');

/** Pieza del simulador que corresponde a un símbolo, o null si no la hay. */
export function matchPart(part: KicadPart, resolve: Resolver): PartMatch | null {
  if (part.fields[TYPE_FIELD]) return matchOwn(part, resolve);
  const unit = matchUnit(part);
  if (unit) {
    const def = resolve(unit.typeId);
    return def ? { ...unit, props: defaults(def) } : null;
  }
  const rule = RULES.find((r) => r.test(part));
  const def = rule && resolve(rule.typeId);
  if (!rule || !def) return null;
  const pins = rule.pins(part);
  // Con menos pines de los que hacen falta no es la misma pieza (salvo en las placas).
  const mapped = new Set(pins.values());
  if (!rule.typeId.startsWith('board.') && !def.pins.every((p) => mapped.has(p.id))) return null;
  const props = { ...defaults(def), ...validProps(def, rule.props?.(part) ?? {}) };
  const key = rule.model ?? rule.number;
  const own = rule.props?.(part) ?? {};
  // El valor puede ser el nombre del símbolo o estar vacío: entonces no dice nada.
  const silent = part.value === '' || part.value === '~' || part.value === part.symbol.split('_')[0] || part.value === part.symbol;
  const text = rule.model && silent && /\d/.test(part.symbol) ? part.symbol : part.value;
  const note = key === undefined || key in own || (silent && text !== part.symbol) ? undefined : applyValue(def, key, text, props);
  return { typeId: def.typeId, pins, props, ...(note ? { note } : {}) };
}
