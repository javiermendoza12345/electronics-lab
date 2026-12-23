import type { ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import type { Resolver } from '../../../stores/circuit/geometry';
import { t } from '../../../app/i18n';
import { displayValue } from '../export-image';
import { placeFootprint } from './footprints';
import { isExternal, isSkipped } from './layout';
import { SUPPLIERS, refPrice, type RefPrice } from './prices';

/** Lista de materiales (BOM): las piezas iguales van en una sola línea, con su precio. */
export interface BomLine {
  /** Identifica la pieza (tipo, modelo y valor) para recordar el precio que ponga el usuario. */
  readonly key: string;
  readonly refs: readonly string[];
  readonly name: string;
  readonly value: string;
  readonly footprint: string;
  /** Lo que se escribe en el buscador de la tienda. */
  readonly query: string;
  readonly price?: RefPrice;
}

/** No se compran: son del esquema o de la simulación. */
const NOT_BOUGHT = ['instrument.', 'logic.input', 'logic.clock', 'custom.'];

/** Términos de búsqueda en inglés, que es como los entienden las cuatro tiendas. */
const QUERIES: Readonly<Record<string, string>> = {
  'passive.resistor': 'resistor 1/4W through hole',
  'passive.capacitor': 'ceramic disc capacitor 50V',
  'passive.capacitor-electrolytic': 'electrolytic capacitor radial 25V',
  'passive.inductor': 'axial inductor',
  'passive.potentiometer': 'trimmer potentiometer 3386P',
  'passive.slide-potentiometer': 'slide potentiometer',
  'passive.capacitor-variable': 'variable capacitor',
  'passive.fuse': 'fuse 5x20mm',
  'semiconductor.zener': 'zener diode DO-35',
  'semiconductor.led-rgb': 'RGB LED 5mm',
  'semiconductor.timer-555': 'NE555P',
  'semiconductor.bridge-rectifier': 'bridge rectifier through hole',
  'semiconductor.optocoupler': 'PC817',
  'analog.opamp': 'TL071CP',
  'power.regulator-7805': 'L7805CV',
  'power.regulator-lm317': 'LM317T',
  'power.transformer': 'transformer',
  'electromechanical.relay': 'SRD-05VDC-SL-C',
  'electromechanical.relay-module': 'relay module 5V',
  'electromechanical.pushbutton': 'tact switch 6x6mm',
  'electromechanical.switch-spst': 'slide switch 2.54mm',
  'electromechanical.keypad-4x4': '4x4 matrix keypad',
  'digital.shift-register-74hc595': 'SN74HC595N',
  'display.seven-segment': '7 segment display 0.56',
  'display.led-matrix': '8x8 LED matrix',
  'display.lcd-i2c': 'LCD 1602 I2C',
  'display.oled-ssd1306': 'OLED SSD1306 I2C 0.96',
  'display.ws2812-strip': 'WS2812B strip',
  'sensor.ldr': 'GL5528',
  'sensor.ntc': 'NTC thermistor 10K',
  'sensor.lm75': 'LM75 module',
  'sensor.pir': 'HC-SR501',
  'sensor.joystick': 'joystick module',
  'sensor.ultrasonic': 'HC-SR04',
  'sensor.dht11': 'DHT11',
  'sensor.dht22': 'DHT22',
  'sensor.ds18b20': 'DS18B20',
  'sensor.mpu6050': 'GY-521 MPU6050',
  'sensor.rtc-ds3231': 'DS3231 RTC module',
  'sensor.rfid-rc522': 'RFID-RC522',
  'sensor.rotary-encoder': 'KY-040 rotary encoder',
  'actuator.buzzer': 'active buzzer 5V',
  'actuator.dc-motor': 'DC motor',
  'actuator.servo': 'SG90',
  'actuator.stepper': '28BYJ-48 ULN2003',
  'actuator.motor-driver-l298n': 'L298N motor driver module',
  'actuator.stepper-a4988': 'NEMA 17 stepper + A4988',
  'actuator.earphone': 'crystal earphone',
  'board.arduino-uno': 'Arduino Uno',
  'board.arduino-nano': 'Arduino Nano',
  'board.attiny85': 'ATtiny85-20PU',
  'board.raspberry-pi-pico': 'Raspberry Pi Pico',
  'board.esp32-devkit': 'ESP32 DevKit V1 30 pin',
};
const LED_EN: Readonly<Record<string, string>> = { rojo: 'red', verde: 'green', amarillo: 'yellow', azul: 'blue', blanco: 'white' };

const prop = (inst: ComponentInstance, def: ComponentDefinition, key: string) => inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;

/** Modelo, color o tipo de común: lo que distingue dos piezas del mismo tipo además del valor. */
function variantOf(inst: ComponentInstance, def: ComponentDefinition): string {
  for (const key of ['model', 'common', 'color']) {
    const v = prop(inst, def, key);
    if (typeof v === 'string') return v;
  }
  return '';
}

/** Propiedades que son la medida o el ajuste del momento, no la pieza que se compra. */
const SETTING = new Set(['sensor.ldr', 'sensor.ntc', 'sensor.ultrasonic', 'sensor.lm75', 'sensor.ds18b20', 'display.lcd-i2c', 'display.oled-ssd1306']);

function queryOf(typeId: string, name: string, variant: string, value: string): string {
  if (typeId === 'semiconductor.led') return `LED 5mm ${LED_EN[variant] ?? variant}`;
  // «MOC3021 (disparo inmediato)»: la aclaración no se busca.
  const base = QUERIES[typeId] ?? (variant.replace(/ \(.*\)$/, '') || name);
  const v = value === variant ? '' : value.replace('Ω', 'ohm').replace('µ', 'u').replaceAll(' ', '');
  return v ? `${v} ${base}` : base;
}

/** `footprints`: las huellas de verdad de una placa importada («Biblioteca:Huella»). */
export function buildBom(circuit: Circuit, resolve: Resolver, footprints?: ReadonlyMap<string, string>): BomLine[] {
  const lines = new Map<string, Omit<BomLine, 'refs'> & { refs: string[] }>();
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (!def || isSkipped(inst.typeId) || NOT_BOUGHT.some((p) => inst.typeId.startsWith(p))) continue;
    // Las fuentes y antenas son lo que alimenta la placa: cada uno tiene la suya.
    if (inst.typeId.startsWith('power.') && isExternal(inst.typeId)) continue;
    const variant = variantOf(inst, def);
    const value = def.valueProperty === undefined || SETTING.has(inst.typeId) ? variant : (displayValue(def, inst) ?? '');
    const real = footprints?.get(inst.id)?.split(':').pop();
    const footprint = real ?? (isExternal(inst.typeId) ? t('fuera de la placa') : placeFootprint(inst, def).name);
    const key = [inst.typeId, variant, value].join('|');
    // Con dos encapsulados del mismo valor hay que pedir los dos.
    const group = real === undefined ? key : `${key}|${real}`;
    const line = lines.get(group);
    if (line) {
      line.refs.push(inst.ref);
      continue;
    }
    const raw = def.valueProperty === undefined ? undefined : prop(inst, def, def.valueProperty);
    const price = refPrice(inst.typeId, variant, typeof raw === 'number' ? raw : 0);
    lines.set(group, { key: group, refs: [inst.ref], name: def.name, value, footprint, query: queryOf(inst.typeId, def.name, variant, value), ...(price ? { price } : {}) });
  }
  const byRef = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return [...lines.values()].map((l) => ({ ...l, refs: l.refs.sort(byRef) })).sort((a, b) => byRef(a.refs[0] ?? '', b.refs[0] ?? ''));
}

export interface BomTotal {
  readonly usd: number;
  /** Líneas sin precio: el total no las incluye. */
  readonly missing: number;
}

export type UserPrices = Readonly<Record<string, number>>;
export const unitPrice = (line: BomLine, own: UserPrices): number | undefined => own[line.key] ?? line.price?.usd;

export function bomTotal(lines: readonly BomLine[], own: UserPrices, boards: number): BomTotal {
  let usd = 0;
  let missing = 0;
  for (const l of lines) {
    const p = unitPrice(l, own);
    if (p === undefined) missing++;
    else usd += p * l.refs.length * boards;
  }
  return { usd, missing };
}

/** Celda de CSV. Un texto que empiece por =, +, - o @ se protege: la hoja lo tomaría por una fórmula. */
const cell = (v: string | number): string => {
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** CSV (UTF-8 con BOM, para que Excel lea los acentos). */
export function bomCsv(lines: readonly BomLine[], own: UserPrices, boards: number): string {
  const rows: (string | number)[][] = [[t('Referencias'), t('Cantidad'), t('Pieza'), t('Valor'), t('Huella'), t('Precio unitario (USD)'), t('Importe (USD)'), t('Tienda'), t('Código'), t('Buscar')]];
  for (const l of lines) {
    const n = l.refs.length * boards;
    const p = unitPrice(l, own);
    const reference = own[l.key] === undefined ? l.price : undefined;
    rows.push([l.refs.join(' '), n, l.name, l.value, l.footprint, p ?? '', p === undefined ? '' : Math.round(p * n * 1e4) / 1e4, reference ? SUPPLIERS[reference.supplier].name : '', reference?.sku ?? '', l.query]);
  }
  return `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

const STORAGE_KEY = 'elab.bom.prices';

/** Precios puestos por el usuario, guardados en este navegador. */
export function loadUserPrices(): UserPrices {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof data !== 'object' || data === null) return {};
    return Object.fromEntries(Object.entries(data).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] >= 0));
  } catch {
    return {};
  }
}

export function saveUserPrices(prices: UserPrices): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prices));
  } catch {
    // Sin almacenamiento, los precios duran lo que la ventana.
  }
}
