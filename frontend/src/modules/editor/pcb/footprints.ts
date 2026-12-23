import { orient, type ComponentDefinition } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import { localBounds, toWorld, type Point } from '../../../stores/circuit/geometry';

/**
 * Huellas reales de las piezas de taladro pasante: dónde van sus agujeros (en la rejilla
 * de 2,54 mm) y cómo es su cuerpo, para la serigrafía, el Gerber y la vista 3D.
 *
 * Cada huella se describe en las coordenadas locales del símbolo, así gira con la pieza.
 * Las piezas en línea (axiales, TO-92, TO-220, tiras de pines) pueden reflejarse como el
 * símbolo: su marca (banda, cara plana, aleta) se calcula después a partir del orden real
 * de las patillas. Las de dos filas (DIP, display) nunca se reflejan: un DIP visto en espejo
 * es un DIP visto desde abajo, y el chip no entraría.
 */

export type BodyStyle =
  | 'resistor'
  | 'diode'
  | 'glass-diode'
  | 'inductor'
  | 'disc'
  | 'electrolytic'
  | 'led'
  | 'ldr'
  | 'buzzer'
  | 'button'
  | 'slide-switch'
  | 'pot'
  | 'varcap'
  | 'to92'
  | 'to220'
  | 'dip'
  | 'header'
  | 'seven-segment'
  | 'box';

/** Marca de orientación del cuerpo. */
export type BodyMark =
  /** Banda del cátodo (diodos) o cara plana del LED, del lado de ese pin. */
  | { readonly kind: 'band'; readonly pin: string }
  /** Franja del negativo del electrolítico y «+» junto al positivo. */
  | { readonly kind: 'minus'; readonly pin: string; readonly plus: string }
  /** Cara plana (TO-92) o frontal (TO-220): patillas 1, 2, 3 de izquierda a derecha al mirarla. */
  | { readonly kind: 'front'; readonly order: readonly [string, string, string] }
  /** Muesca del lado de la patilla 1 (DIP). */
  | { readonly kind: 'notch'; readonly pin: string };

interface FootprintSpec {
  readonly name: string;
  /** Agujero de cada pin del símbolo, en coordenadas locales enteras. */
  readonly pads: Readonly<Record<string, Point>>;
  /** Agujeros sin conexión (patillas libres de un DIP), con su número de patilla. */
  readonly free?: readonly { readonly label: string; readonly at: Point }[];
  readonly padMm: number;
  readonly drillMm: number;
  readonly style: BodyStyle;
  /** Largo (a lo largo del eje), ancho y alto del cuerpo en mm. */
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly color?: string;
  readonly mark?: BodyMark;
  /** Eje del cuerpo en coordenadas locales (por defecto, del primer pad al último). */
  readonly axis?: Point;
  /** Dos filas: se gira pero no se refleja. */
  readonly rigid?: boolean;
}

/** Huella colocada en la placa, en unidades de rejilla del esquema (y hacia abajo). */
export interface PlacedFootprint {
  readonly name: string;
  readonly style: BodyStyle;
  /** Centro del cuerpo. */
  readonly center: Point;
  /** Vector unitario del eje largo del cuerpo. */
  readonly axis: Point;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  /** Posición de cada pin en la placa. */
  readonly pads: ReadonlyMap<string, Point>;
  readonly free: readonly { readonly label: string; readonly at: Point }[];
  readonly padMm: number;
  readonly drillMm: number;
  /** Vector unitario hacia el lado marcado (banda, cara plana, muesca, negativo). */
  readonly mark?: Point;
  /** Pad del «+» en los electrolíticos. */
  readonly plus?: Point;
  /** Pieza sin huella propia: los agujeros siguen el esquema. */
  readonly generic: boolean;
}

/** Medidas por defecto del pad y del agujero, en mm. */
export const PAD_MM = 2;
export const SMALL_PAD_MM = 1.7;
export const DRILL_MM = 0.8;
export const DRILL_WIRE_MM = 1;

/** Dos patillas sobre el eje del símbolo (pines en (0, 0) y (6, 0)) separadas `units` puntos. */
function inline2(a: string, b: string, units: number): Record<string, Point> {
  const x0 = Math.floor(3 - units / 2);
  return { [a]: { x: x0, y: 0 }, [b]: { x: x0 + units, y: 0 } };
}

function num(inst: ComponentInstance, def: ComponentDefinition, key: string): number {
  const v = inst.props[key];
  if (typeof v === 'number') return v;
  const d = def.properties.find((p) => p.key === key)?.default;
  return typeof d === 'number' ? d : 0;
}

function str(inst: ComponentInstance, def: ComponentDefinition, key: string): string {
  const v = inst.props[key];
  if (typeof v === 'string') return v;
  const d = def.properties.find((p) => p.key === key)?.default;
  return typeof d === 'string' ? d : '';
}

const LED_COLORS: Record<string, string> = { rojo: '#ef4444', verde: '#22c55e', amarillo: '#facc15', azul: '#3b82f6', blanco: '#f8fafc' };

/**
 * Tira de pines macho de 2,54 mm (módulos, sensores, servos): en la misma línea que los
 * pines del símbolo, dos puntos hacia dentro (así no pisa los cables que llegan) y centrada.
 */
function header(def: ComponentDefinition, ids: readonly string[]): FootprintSpec {
  const pins = ids.map((id) => def.pins.find((p) => p.id === id)?.position ?? { x: 0, y: 0 });
  const vertical = pins.every((p) => p.x === pins[0]?.x);
  const b = localBounds(def);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const line = vertical ? (pins[0]?.x ?? 0) : (pins[0]?.y ?? 0);
  const inward = (vertical ? cx : cy) >= line ? 2 : -2;
  const along = pins.map((p) => (vertical ? p.y : p.x));
  const mid = along.reduce((s, v) => s + v, 0) / along.length;
  const start = Math.round(mid - (ids.length - 1) / 2);
  const pads: Record<string, Point> = {};
  ids.forEach((id, i) => {
    pads[id] = vertical ? { x: line + inward, y: start + i } : { x: start + i, y: line + inward };
  });
  return { name: `Tira de ${ids.length} pines de 2,54 mm`, pads, padMm: SMALL_PAD_MM, drillMm: DRILL_WIRE_MM, style: 'header', length: ids.length * 2.54, width: 2.54, height: 8.5, color: '#111827' };
}

/** TO-92 vertical en x = 3 local: el pin del medio en (3, 0), los otros arriba y abajo. */
function to92(def: ComponentDefinition, order: readonly [string, string, string]): FootprintSpec {
  const pads: Record<string, Point> = {};
  for (const id of order) {
    const p = def.pins.find((q) => q.id === id)?.position ?? { x: 0, y: 0 };
    pads[id] = { x: 3, y: Math.sign(p.y) };
  }
  return { name: 'TO-92', pads, padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'to92', length: 4.8, width: 3.8, height: 4.8, color: '#1f2937', mark: { kind: 'front', order } };
}

/** TO-92 de un tiristor o un triac: las tres patillas en fila en x = 3 local. */
function smallThyristor(order: readonly [string, string, string]): FootprintSpec {
  return { ...to220(order), name: 'TO-92', padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'to92', length: 4.8, width: 3.8, height: 4.8, color: '#1f2937' };
}

/** TO-220 vertical de un transistor, en x = 3 local: patillas 1, 2 y 3 mirando la cara con el rótulo. */
function to220(order: readonly [string, string, string]): FootprintSpec {
  const pads: Record<string, Point> = Object.fromEntries(order.map((id, i) => [id, { x: 3, y: i - 1 }]));
  return { name: 'TO-220', pads, padMm: 1.8, drillMm: DRILL_WIRE_MM, style: 'to220', length: 10, width: 4.5, height: 15, color: '#111827', mark: { kind: 'front', order } };
}

/** Largo del encapsulado DIP según sus patillas (mm). */
const DIP_LENGTH: Readonly<Record<number, number>> = { 4: 4.6, 6: 7.1, 8: 9.8, 16: 19.3 };

function dip(map: readonly (string | undefined)[], cols: readonly [number, number], rowY: number): FootprintSpec {
  const rows = map.length / 2;
  const pads: Record<string, Point> = {};
  const free: { label: string; at: Point }[] = [];
  map.forEach((id, i) => {
    const at = i < rows ? { x: cols[0], y: rowY + i } : { x: cols[1], y: rowY + map.length - 1 - i };
    if (id) pads[id] = at;
    else free.push({ label: String(i + 1), at });
  });
  const pin1 = map[0] ?? '1';
  return { name: `DIP-${map.length}`, pads, free, padMm: 1.6, drillMm: DRILL_MM, style: 'dip', length: DIP_LENGTH[map.length] ?? map.length * 1.27, width: 6.4, height: 3.6, color: '#111827', axis: { x: 0, y: 1 }, rigid: true, mark: { kind: 'notch', pin: pin1 } };
}

function spec(inst: ComponentInstance, def: ComponentDefinition): FootprintSpec | undefined {
  switch (def.typeId) {
    case 'passive.resistor':
      return { name: 'Axial 10,16 mm (1/4 W)', pads: inline2('1', '2', 4), padMm: PAD_MM, drillMm: DRILL_MM, style: 'resistor', length: 6.3, width: 2.4, height: 2.4, color: '#e7d3a8' };
    case 'passive.inductor':
      return { name: 'Axial 10,16 mm', pads: inline2('1', '2', 4), padMm: PAD_MM, drillMm: DRILL_MM, style: 'inductor', length: 7, width: 3.4, height: 3.4, color: '#4d7c0f' };
    case 'semiconductor.diode': {
      const model = str(inst, def, 'model');
      if (model === '1N4007') return { name: 'Axial 10,16 mm (DO-41)', pads: inline2('A', 'K', 4), padMm: PAD_MM, drillMm: DRILL_WIRE_MM, style: 'diode', length: 5.2, width: 2.7, height: 2.7, color: '#111827', mark: { kind: 'band', pin: 'K' } };
      return { name: 'Axial 7,62 mm (DO-35)', pads: inline2('A', 'K', 3), padMm: PAD_MM, drillMm: DRILL_MM, style: 'glass-diode', length: 3.8, width: 1.8, height: 1.8, color: '#f97316', mark: { kind: 'band', pin: 'K' } };
    }
    case 'semiconductor.zener':
      return { name: 'Axial 7,62 mm (DO-35)', pads: inline2('A', 'K', 3), padMm: PAD_MM, drillMm: DRILL_MM, style: 'glass-diode', length: 3.8, width: 1.8, height: 1.8, color: '#f97316', mark: { kind: 'band', pin: 'K' } };
    case 'semiconductor.led':
      return { name: 'LED de 5 mm (2,54 mm)', pads: inline2('A', 'K', 1), padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'led', length: 5.8, width: 5.8, height: 8.6, color: LED_COLORS[str(inst, def, 'color')] ?? '#ef4444', mark: { kind: 'band', pin: 'K' } };
    case 'passive.capacitor': {
      const c = num(inst, def, 'capacitance');
      return { name: 'Disco cerámico 5,08 mm', pads: inline2('1', '2', 2), padMm: PAD_MM, drillMm: DRILL_MM, style: 'disc', length: 5.5, width: 2.8, height: 6, color: c <= 10e-9 ? '#c2410c' : '#2563eb' };
    }
    case 'passive.capacitor-electrolytic': {
      const c = num(inst, def, 'capacitance');
      const [d, h] = c <= 10e-6 ? [5, 11] : c <= 100e-6 ? [6.3, 11] : c <= 470e-6 ? [8, 12] : c <= 1000e-6 ? [10, 16] : [12.5, 20];
      const units = d <= 6.3 ? 1 : 2;
      return { name: `Electrolítico radial Ø${String(d).replace('.', ',')} mm`, pads: inline2('+', '-', units), padMm: units === 1 ? SMALL_PAD_MM : PAD_MM, drillMm: DRILL_MM, style: 'electrolytic', length: d, width: d, height: h, color: '#1e3a8a', mark: { kind: 'minus', pin: '-', plus: '+' } };
    }
    case 'passive.capacitor-variable':
      return { name: 'Condensador variable (polivaricón)', pads: inline2('1', '2', 4), padMm: PAD_MM, drillMm: DRILL_WIRE_MM, style: 'varcap', length: 20, width: 20, height: 11, color: '#e5e7eb' };
    case 'sensor.ldr':
      return { name: 'LDR de 5 mm', pads: inline2('1', '2', 2), padMm: PAD_MM, drillMm: DRILL_MM, style: 'ldr', length: 5.1, width: 4.3, height: 2, color: '#f59e0b' };
    case 'sensor.ntc':
      return { name: 'NTC de disco 5,08 mm', pads: inline2('1', '2', 2), padMm: PAD_MM, drillMm: DRILL_MM, style: 'disc', length: 5, width: 2.5, height: 5, color: '#111827' };
    case 'actuator.buzzer':
      return { name: 'Zumbador Ø12 mm (7,62 mm)', pads: inline2('+', '-', 3), padMm: PAD_MM, drillMm: DRILL_MM, style: 'buzzer', length: 12, width: 12, height: 9.5, color: '#111827', mark: { kind: 'minus', pin: '-', plus: '+' } };
    case 'electromechanical.pushbutton':
      return { name: 'Pulsador de 6 × 6 mm', pads: inline2('1', '2', 2), padMm: PAD_MM, drillMm: DRILL_WIRE_MM, style: 'button', length: 6, width: 6, height: 5, color: '#111827' };
    case 'electromechanical.switch-spst':
      return { name: 'Interruptor deslizante (2,54 mm)', pads: inline2('1', '2', 1), padMm: SMALL_PAD_MM, drillMm: DRILL_WIRE_MM, style: 'slide-switch', length: 8.6, width: 3.6, height: 4, color: '#1f2937' };
    case 'passive.potentiometer':
      return { name: 'Potenciómetro (5,08 mm)', pads: { '1': { x: 1, y: 0 }, W: { x: 3, y: 0 }, '2': { x: 5, y: 0 } }, padMm: PAD_MM, drillMm: DRILL_WIRE_MM, style: 'pot', length: 10, width: 10, height: 7, color: '#1d4ed8' };
    case 'semiconductor.npn':
    case 'semiconductor.pnp':
      if (str(inst, def, 'model') === 'TIP31C') return to220(['B', 'C', 'E']);
      // 2N2222, 2N3904 y 2N3906 en TO-92: E, B, C mirando la cara plana.
      return to92(def, ['E', 'B', 'C']);
    case 'semiconductor.nmos':
      if (str(inst, def, 'model') === 'IRLZ44N') return to220(['G', 'D', 'S']);
      return to92(def, ['S', 'G', 'D']); // 2N7000
    case 'semiconductor.pmos':
      return to92(def, ['D', 'G', 'S']); // BS250
    case 'semiconductor.thyristor':
      return str(inst, def, 'model') === '2N5064' ? smallThyristor(['K', 'G', 'A']) : to220(['K', 'A', 'G']);
    case 'semiconductor.triac':
      return str(inst, def, 'model') === 'MAC97A8' ? smallThyristor(['MT1', 'G', 'MT2']) : to220(['MT1', 'MT2', 'G']);
    case 'semiconductor.optocoupler':
      return dip(['A', 'K', 'E', 'C'], [2, 5], 1);
    case 'semiconductor.optotriac':
      return dip(['A', 'K', undefined, 'T1', undefined, 'T2'], [2, 5], 1);
    case 'power.regulator-7805':
      return { name: 'TO-220', pads: { IN: { x: 2, y: 0 }, GND: { x: 3, y: 0 }, OUT: { x: 4, y: 0 } }, padMm: 1.8, drillMm: DRILL_WIRE_MM, style: 'to220', length: 10, width: 4.5, height: 15, color: '#111827', mark: { kind: 'front', order: ['IN', 'GND', 'OUT'] } };
    case 'power.regulator-lm317':
      return { name: 'TO-220', pads: { ADJ: { x: 4, y: 0 }, OUT: { x: 3, y: 0 }, IN: { x: 2, y: 0 } }, padMm: 1.8, drillMm: DRILL_WIRE_MM, style: 'to220', length: 10, width: 4.5, height: 15, color: '#111827', mark: { kind: 'front', order: ['ADJ', 'OUT', 'IN'] } };
    case 'analog.opamp':
      // Amplificador sencillo (741, TL071): 2 IN−, 3 IN+, 4 V−, 6 salida, 7 V+.
      return dip([undefined, 'IN-', 'IN+', 'V-', undefined, 'OUT', 'V+', undefined], [2, 5], -2);
    case 'semiconductor.timer-555':
      return dip(['GND', 'TRIG', 'OUT', 'RST', 'CTRL', 'THR', 'DIS', 'VCC'], [3, 6], 1);
    case 'digital.shift-register-74hc595':
      return dip(['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', 'QHS', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC'], [5, 8], 4);
    case 'board.attiny85': {
      const pads: Record<string, Point> = {};
      ['PB5', 'PB3', 'PB4', 'GND'].forEach((id, i) => (pads[id] = { x: 1 + i, y: 4 }));
      ['VCC', 'PB2', 'PB1', 'PB0'].forEach((id, i) => (pads[id] = { x: 1 + i, y: 1 }));
      return { name: 'DIP-8', pads, padMm: 1.6, drillMm: DRILL_MM, style: 'dip', length: 9.8, width: 6.4, height: 3.6, color: '#111827', axis: { x: 1, y: 0 }, rigid: true, mark: { kind: 'notch', pin: 'PB5' } };
    }
    case 'semiconductor.led-rgb':
      return { name: 'LED RGB de 5 mm (4 patillas)', pads: { R: { x: 2, y: 2 }, COM: { x: 3, y: 2 }, G: { x: 4, y: 2 }, B: { x: 5, y: 2 } }, padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'led', length: 5.8, width: 5.8, height: 8.6, color: '#f1f5f9' };
    case 'display.seven-segment': {
      const pads: Record<string, Point> = {};
      ['g', 'f', 'COM', 'a', 'b'].forEach((id, i) => (pads[id] = { x: 2 + i, y: 2 }));
      ['e', 'd', 'COM2', 'c', 'dp'].forEach((id, i) => (pads[id] = { x: 2 + i, y: 8 }));
      return { name: 'Display de 7 segmentos 0,56"', pads, padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'seven-segment', length: 12.6, width: 19, height: 8, color: '#1f2937', axis: { x: 1, y: 0 }, rigid: true };
    }
    case 'sensor.lm75':
      return header(def, ['VCC', 'GND', 'SDA', 'SCL']);
    case 'sensor.ds18b20':
      // GND, DQ y VDD de izquierda a derecha mirando la cara plana.
      return { name: 'TO-92', pads: { GND: { x: 1, y: 3 }, DATA: { x: 2, y: 3 }, VCC: { x: 3, y: 3 } }, padMm: SMALL_PAD_MM, drillMm: DRILL_MM, style: 'to92', length: 4.8, width: 3.8, height: 4.8, color: '#1f2937', mark: { kind: 'front', order: ['GND', 'DATA', 'VCC'] } };
    case 'sensor.mpu6050':
      return header(def, ['VCC', 'GND', 'SCL', 'SDA', 'XDA', 'XCL', 'AD0', 'INT']);
    case 'sensor.rtc-ds3231':
      return header(def, ['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND']);
    case 'sensor.rfid-rc522':
      return header(def, ['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', 'VCC']);
    case 'sensor.rotary-encoder':
      return header(def, ['CLK', 'DT', 'SW', 'VCC', 'GND']);
    case 'electromechanical.keypad-4x4':
      return header(def, ['F1', 'F2', 'F3', 'F4', 'C1', 'C2', 'C3', 'C4']);
    case 'sensor.joystick':
      return header(def, ['GND', 'VCC', 'VRX', 'VRY', 'SW']);
    case 'sensor.pir':
      return header(def, ['VCC', 'OUT', 'GND']);
    case 'actuator.servo':
      return header(def, ['GND', 'VCC', 'SIG']);
    case 'actuator.stepper':
      return header(def, ['IN1', 'IN2', 'IN3', 'IN4', 'VCC', 'GND']);
    case 'actuator.stepper-a4988':
      return header(def, ['EN', 'MS1', 'MS2', 'MS3', 'STEP', 'DIR', 'VCC', 'GND', 'VMOT']);
    case 'sensor.ultrasonic':
      return header(def, ['VCC', 'TRIG', 'ECHO', 'GND']);
    case 'sensor.dht11':
    case 'sensor.dht22':
      return header(def, ['VCC', 'DATA', 'GND']);
    case 'display.lcd-i2c':
    case 'display.oled-ssd1306':
      return header(def, ['GND', 'VCC', 'SDA', 'SCL']);
    case 'display.ws2812-strip':
      return header(def, ['GND', 'VCC', 'DIN']);
    default:
      return undefined;
  }
}

const unit = (v: Point): Point => {
  const l = Math.hypot(v.x, v.y);
  return l === 0 ? { x: 1, y: 0 } : { x: v.x / l, y: v.y / l };
};

/** Huella de una pieza colocada; las que no tienen una propia conservan los pines del esquema. */
export function placeFootprint(inst: ComponentInstance, def: ComponentDefinition): PlacedFootprint {
  const s = spec(inst, def);
  if (!s) {
    const pads = new Map(def.pins.map((p) => [p.id, toWorld(inst, p.position)] as const));
    const b = localBounds(def);
    const c = toWorld(inst, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const horizontal = inst.rotation === 0 || inst.rotation === 180;
    return {
      name: 'Según el esquema',
      style: 'box',
      center: c,
      axis: horizontal ? { x: 1, y: 0 } : { x: 0, y: 1 },
      length: Math.max(b.width, 1) * 2.54,
      width: Math.max(b.height, 1) * 2.54,
      height: 6,
      color: '#334155',
      pads,
      free: [],
      padMm: PAD_MM,
      drillMm: DRILL_MM,
      generic: true,
    };
  }
  const local = [...Object.values(s.pads), ...(s.free ?? []).map((f) => f.at)];
  const lc = { x: local.reduce((a, p) => a + p.x, 0) / local.length, y: local.reduce((a, p) => a + p.y, 0) / local.length };
  // Las de dos filas: se gira alrededor del centro (ya colocado como el símbolo), sin espejo.
  const center = toWorld(inst, lc);
  const place = s.rigid
    ? (p: Point): Point => {
        const o = orient({ x: p.x - lc.x, y: p.y - lc.y }, inst.rotation, false);
        return { x: Math.round(center.x + o.x) + 0, y: Math.round(center.y + o.y) + 0 };
      }
    : (p: Point): Point => toWorld(inst, p);
  const pads = new Map(Object.entries(s.pads).map(([id, p]) => [id, place(p)] as const));
  const free = (s.free ?? []).map((f) => ({ label: f.label, at: place(f.at) }));
  const all = [...pads.values(), ...free.map((f) => f.at)];
  const first = all[0] ?? center;
  const last = all[all.length - 1] ?? center;
  const axisLocal = s.axis;
  const axis = axisLocal ? unit(orient(axisLocal, inst.rotation, s.rigid ? false : inst.flipped)) : unit({ x: last.x - first.x, y: last.y - first.y });
  const toward = (pin: string): Point | undefined => {
    const p = pads.get(pin) ?? free.find((f) => f.label === pin)?.at;
    if (!p) return undefined;
    const d = (p.x - center.x) * axis.x + (p.y - center.y) * axis.y;
    return d >= 0 ? axis : { x: -axis.x, y: -axis.y };
  };
  let mark: Point | undefined;
  let plus: Point | undefined;
  const m = s.mark;
  if (m?.kind === 'band' || m?.kind === 'notch') mark = toward(m.pin);
  else if (m?.kind === 'minus') {
    mark = toward(m.pin);
    plus = pads.get(m.plus);
  } else if (m?.kind === 'front') {
    // Mirando la cara frontal se ven 1, 2, 3 de izquierda a derecha: la normal es el eje 1→3 girado.
    const p1 = pads.get(m.order[0]);
    const p3 = pads.get(m.order[2]);
    if (p1 && p3) mark = unit({ x: -(p3.y - p1.y), y: p3.x - p1.x });
  }
  return {
    name: s.name,
    style: s.style,
    center,
    axis,
    length: s.length,
    width: s.width,
    height: s.height,
    color: s.color ?? '#334155',
    pads,
    free,
    padMm: s.padMm,
    drillMm: s.drillMm,
    ...(mark ? { mark } : {}),
    ...(plus ? { plus } : {}),
    generic: false,
  };
}
