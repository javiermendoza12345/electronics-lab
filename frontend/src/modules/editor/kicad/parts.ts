import type { ComponentDefinition } from '@elab/component-sdk';
import { formatEngineering } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';

/**
 * Lo que comparten la exportación y la importación: el número de patilla de cada pin, el
 * valor tal como lo escribe KiCad y los campos ocultos que permiten volver sin pérdidas.
 */

/** Campos ocultos del símbolo con el tipo y las propiedades de la pieza en Electronics Lab. */
export const TYPE_FIELD = 'Elab_Type';
export const PROPS_FIELD = 'Elab_Props';
/** Números de patilla de una pieza cuya placa vino de KiCad con otros. */
export const PINS_FIELD = 'Elab_Pins';
export const hiddenFields = (inst: ComponentInstance): Record<string, string> => ({ [TYPE_FIELD]: inst.typeId, [PROPS_FIELD]: JSON.stringify(inst.props) });
/** Nombre de la biblioteca de símbolos y de huellas del proyecto exportado. */
export const LIB = 'ElectronicsLab';

/** Milímetros de KiCad por punto de rejilla en lo que se exporta. */
export const EXPORT_MM = 2.54;

const byOrder = (...ids: readonly string[]): Record<string, string> => Object.fromEntries(ids.map((id, i) => [id, String(i + 1)]));

/**
 * Patillas reales (las del encapsulado), con la misma numeración que las bibliotecas de KiCad:
 * así una huella nuestra se puede cambiar por la suya sin tocar el esquema.
 */
const NUMBERS: Readonly<Record<string, Record<string, string>>> = {
  'semiconductor.diode': byOrder('K', 'A'),
  'semiconductor.zener': byOrder('K', 'A'),
  'semiconductor.led': byOrder('K', 'A'),
  'passive.capacitor-electrolytic': byOrder('+', '-'),
  'passive.potentiometer': byOrder('1', 'W', '2'),
  'passive.slide-potentiometer': byOrder('1', 'W', '2'),
  'semiconductor.npn': byOrder('E', 'B', 'C'),
  'semiconductor.pnp': byOrder('E', 'B', 'C'),
  'semiconductor.nmos': byOrder('S', 'G', 'D'),
  'semiconductor.pmos': byOrder('D', 'G', 'S'),
  'semiconductor.thyristor': byOrder('K', 'G', 'A'),
  'semiconductor.triac': byOrder('MT1', 'G', 'MT2'),
  'semiconductor.optocoupler': byOrder('A', 'K', 'E', 'C'),
  'semiconductor.optotriac': { A: '1', K: '2', T1: '4', T2: '6' },
  'power.regulator-7805': byOrder('IN', 'GND', 'OUT'),
  'power.regulator-lm317': byOrder('ADJ', 'OUT', 'IN'),
  'analog.opamp': { 'IN-': '2', 'IN+': '3', 'V-': '4', OUT: '6', 'V+': '7' },
  'semiconductor.timer-555': byOrder('GND', 'TRIG', 'OUT', 'RST', 'CTRL', 'THR', 'DIS', 'VCC'),
  'board.attiny85': byOrder('PB5', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'),
  'semiconductor.led-rgb': byOrder('R', 'COM', 'G', 'B'),
  'display.seven-segment': { ...byOrder('e', 'd', 'COM2', 'c', 'dp', 'b', 'a', 'COM', 'f', 'g') },
  'sensor.dht11': byOrder('VCC', 'DATA', 'GND'),
};
/** Los de potencia (TO-220) llevan las patillas en otro orden que su hermano pequeño. */
const TO220: Readonly<Record<string, Record<string, string>>> = {
  TIP31C: byOrder('B', 'C', 'E'),
  IRLZ44N: byOrder('G', 'D', 'S'),
  BT151: byOrder('K', 'A', 'G'),
  BT136: byOrder('MT1', 'MT2', 'G'),
  BTA16: byOrder('MT1', 'MT2', 'G'),
};

/** Número de patilla de cada pin del símbolo. */
export function pinNumbers(def: ComponentDefinition, props: ComponentInstance['props']): ReadonlyMap<string, string> {
  const model = props['model'] ?? def.properties.find((p) => p.key === 'model')?.default;
  const table = TO220[String(model)] ?? NUMBERS[def.typeId];
  // En las placas y las piezas propias, el nombre del pin (D13, VCC) ya es su número.
  const named = def.typeId.startsWith('board.') || def.category === 'custom';
  return new Map(def.pins.map((p, i) => [p.id, table?.[p.id] ?? (named ? p.id : String(i + 1))]));
}

/** Unidades que en un esquema se dan por sabidas (R, C y L). */
const IMPLIED = new Set(['Ω', 'F', 'H']);

/** Valor como se escribe en KiCad: «4.7k», «100n», «5V», «2N2222». */
export function kicadValue(def: ComponentDefinition, inst: ComponentInstance): string {
  const prop = def.properties.find((p) => p.key === def.valueProperty);
  const value = prop ? (inst.props[prop.key] ?? prop.default) : undefined;
  if (!prop || value === undefined) return def.name;
  if (prop.type !== 'number' || typeof value !== 'number') return String(value) || def.name;
  const unit = prop.unit ?? '';
  return formatEngineering(value, IMPLIED.has(unit) ? '' : unit, 6).replace(/\s/g, '').replace('µ', 'u');
}

/** Identificador estable a partir de un texto (el mismo proyecto da siempre los mismos archivos). */
export function stableUuid(text: string): string {
  const words = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) => {
    let h = seed;
    for (const c of text) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193) ^ (h >>> 13);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0');
  });
  const hex = words.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** «R12» → «R», «U?» → «U». */
export function withoutNumber(ref: string): string {
  let end = ref.length;
  while (end > 0 && '0123456789?'.includes(ref.charAt(end - 1))) end--;
  return ref.slice(0, end);
}
