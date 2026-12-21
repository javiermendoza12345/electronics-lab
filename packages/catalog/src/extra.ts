import { defineComponent, type PinDef, type PinKind, type SymbolShape } from '@elab/component-sdk';
import { HEATSINK } from './heatsink.js';
import { arc, arrow, line, text } from './shapes.js';

/**
 * Segunda tanda del catálogo: reguladores, Zener, puente rectificador, relés,
 * transformador, temporizador 555, displays y LED compuestos, y entradas para Arduino.
 * Todos se traducen a elementos que resuelven igual ngspice y el solver MNA.
 */

const analog = (element: string, extra: Readonly<Record<string, string>> = {}) =>
  ({ ngspice: { kind: 'analog', element, ...extra }, mna: { kind: 'analog', element, ...extra } }) as const;

const pin = (id: string, x: number, y: number, kind: PinKind = 'passive', label = id): PinDef => ({ id, label, kind, position: { x, y } });

const box = (x: number, y: number, width: number, height: number): SymbolShape => ({ type: 'rect', x, y, width, height });

/** Rótulos y patillas de una caja con pines a la izquierda (x = 0) y a la derecha (x = right). */
function boxPins(pins: readonly PinDef[], right: number): SymbolShape[] {
  return pins.flatMap((p) => {
    const left = p.position.x === 0;
    const edge = left ? 1 : right - 1;
    return [line(p.position.x, p.position.y, edge, p.position.y), text(left ? edge + 1.1 : edge - 1.1, p.position.y, p.id, 8)];
  });
}

// ───────────────────────── Semiconductores ─────────────────────────

export const zener = defineComponent({
  typeId: 'semiconductor.zener',
  version: 1,
  name: 'Diodo Zener',
  category: 'semiconductor',
  refPrefix: 'D',
  pins: [
    { id: 'A', label: 'Ánodo', kind: 'passive', position: { x: 0, y: 0 } },
    { id: 'K', label: 'Cátodo', kind: 'passive', position: { x: 6, y: 0 } },
  ],
  properties: [{ key: 'voltage', label: 'Tensión Zener', type: 'number', unit: 'V', default: 5.1, min: 1.8, max: 75 }],
  valueProperty: 'voltage',
  symbol: {
    width: 6,
    height: 2,
    shapes: [line(0, 0, 2.4, 0), { type: 'polygon', points: [2.4, -0.8, 2.4, 0.8, 3.6, 0], filled: true }, line(3.3, -1, 3.6, -0.8, 3.6, 0.8, 3.9, 1), line(3.6, 0, 6, 0)],
  },
  models: analog('ZENER'),
  docs: {
    description:
      'Diodo que en inversa conduce a partir de su tensión Zener (fijada a 5 mA) y la mantiene casi constante: sirve como referencia o regulador sencillo con una resistencia en serie. En directa es un diodo normal.',
  },
});

export const bridge = defineComponent({
  typeId: 'semiconductor.bridge-rectifier',
  version: 1,
  name: 'Puente rectificador',
  category: 'semiconductor',
  refPrefix: 'BR',
  pins: [pin('AC1', 0, 0, 'passive', '~'), pin('AC2', 0, 4, 'passive', '~'), pin('+', 6, 0, 'passive', '+'), pin('-', 6, 4, 'passive', '−')],
  properties: [{ key: 'model', label: 'Diodos', type: 'enum', default: '1N4007', options: ['1N4007', '1N4148'] }],
  symbol: {
    width: 6,
    height: 4,
    shapes: [box(1, -1, 4, 6), line(0, 0, 1, 0), line(0, 4, 1, 4), line(5, 0, 6, 0), line(5, 4, 6, 4), text(1.8, 0, '~', 10), text(1.8, 4, '~', 10), text(4.2, 0, '+', 10), text(4.2, 4, '−', 10), ...arrow(2.6, 2.6, 3.4, 1.4, 0.4)],
  },
  models: analog('BRIDGE'),
  docs: { description: 'Cuatro diodos en puente: convierte la alterna de sus entradas (~) en continua pulsante entre + y −. Cada camino cae unos 1,4 V.' },
});

export const timer555 = defineComponent({
  typeId: 'semiconductor.timer-555',
  version: 1,
  name: 'Temporizador 555',
  category: 'semiconductor',
  refPrefix: 'U',
  pins: [
    pin('TRIG', 0, 0, 'analog-in'),
    pin('THR', 0, 2, 'analog-in'),
    pin('CTRL', 0, 4, 'analog-in'),
    pin('RST', 0, 6, 'digital-in'),
    pin('VCC', 8, 0, 'power'),
    pin('OUT', 8, 2, 'analog-out'),
    pin('DIS', 8, 4, 'passive'),
    pin('GND', 8, 6, 'power'),
  ],
  properties: [],
  symbol: { width: 8, height: 8, shapes: [box(1, -1, 6, 8)] },
  models: analog('TIMER555'),
  connectionRules: [{ pinId: 'CTRL', optional: true }, { pinId: 'RST', optional: true }],
  docs: {
    description:
      'Temporizador 555 bipolar: dos comparadores a 1/3 y 2/3 de VCC, biestable, etapa de salida y transistor de descarga. En astable da f ≈ 1,44/((R1 + 2·R2)·C). RST tiene una resistencia interna a VCC; CTRL puede quedar libre (mejor con 10 nF a masa).',
  },
});

// ───────────────────────── Alimentación ─────────────────────────

const regulatorSymbol = (label: string): SymbolShape[] => [box(1, -1.5, 4, 3), line(0, 0, 1, 0), line(5, 0, 6, 0), line(3, 1.5, 3, 3), text(3, -0.4, label, 9), text(1.8, 0.6, 'IN', 7), text(4.1, 0.6, 'OUT', 7)];

export const regulator7805 = defineComponent({
  typeId: 'power.regulator-7805',
  version: 1,
  name: 'Regulador 7805 (5 V)',
  category: 'power',
  refPrefix: 'U',
  pins: [pin('IN', 0, 0, 'power'), pin('GND', 3, 3, 'power'), pin('OUT', 6, 0, 'power')],
  properties: [HEATSINK],
  symbol: { width: 6, height: 4, shapes: regulatorSymbol('7805') },
  models: analog('REG', { variant: '7805' }),
  docs: {
    description:
      'Regulador lineal fijo de 5 V: amplificador de error con referencia interna y transistor de paso. Necesita unos 2 V más en la entrada que en la salida; la diferencia por la corriente se disipa en calor. No modela la limitación de corriente; el panel «Temperatura» dice si necesita disipador.',
  },
});

export const lm317 = defineComponent({
  typeId: 'power.regulator-lm317',
  version: 1,
  name: 'Regulador ajustable LM317',
  category: 'power',
  refPrefix: 'U',
  pins: [pin('IN', 0, 0, 'power'), pin('ADJ', 3, 3, 'passive'), pin('OUT', 6, 0, 'power')],
  properties: [HEATSINK],
  symbol: { width: 6, height: 4, shapes: regulatorSymbol('LM317') },
  models: analog('REG', { variant: 'LM317' }),
  docs: {
    description:
      'Regulador ajustable: mantiene 1,25 V entre OUT y ADJ. Con R1 de OUT a ADJ y R2 de ADJ a masa, Vout = 1,25 V·(1 + R2/R1). Necesita unos 2 V de margen sobre la salida.',
  },
});

export const transformer = defineComponent({
  typeId: 'power.transformer',
  version: 1,
  name: 'Transformador',
  category: 'power',
  refPrefix: 'T',
  pins: [pin('P1', 0, 0), pin('P2', 0, 4), pin('S1', 6, 0), pin('S2', 6, 4)],
  properties: [
    { key: 'ratio', label: 'Relación de espiras (primario/secundario)', type: 'number', default: 10, min: 0.01, max: 1000 },
    { key: 'magnetizing', label: 'Inductancia magnetizante', type: 'number', unit: 'H', default: 10, min: 1e-6, max: 1e4 },
    { key: 'primaryResistance', label: 'Resistencia del primario', type: 'number', unit: 'Ω', default: 1, min: 1e-3, max: 1e6 },
    { key: 'secondaryResistance', label: 'Resistencia del secundario', type: 'number', unit: 'Ω', default: 0.1, min: 1e-3, max: 1e6 },
  ],
  valueProperty: 'ratio',
  symbol: {
    width: 6,
    height: 4,
    shapes: [
      line(0, 0, 2, 0),
      line(0, 4, 2, 4),
      line(4, 0, 6, 0),
      line(4, 4, 6, 4),
      ...[0, 1, 2, 3].map((i): SymbolShape => line(...arc(2, 0.5 + i, 0.5, -90, 90, 8))),
      ...[0, 1, 2, 3].map((i): SymbolShape => line(...arc(4, 0.5 + i, 0.5, 90, 270, 8))),
      line(2.8, -0.3, 2.8, 4.3),
      line(3.2, -0.3, 3.2, 4.3),
    ],
  },
  models: analog('XFMR'),
  docs: {
    description:
      'Transformador con núcleo: secundario = primario / relación. Incluye la inductancia magnetizante (por eso no transmite continua) y la resistencia de los bobinados; no modela saturación ni pérdidas en el hierro.',
  },
});

// ───────────────────────── Electromecánicos ─────────────────────────

const relayProps = [
  { key: 'coilVoltage', label: 'Tensión nominal de la bobina', type: 'number', unit: 'V', default: 5, min: 1, max: 48 },
  { key: 'coilResistance', label: 'Resistencia de la bobina', type: 'number', unit: 'Ω', default: 70, min: 1, max: 1e5 },
] as const;

const contacts = (x: number): SymbolShape[] => [line(x, 0, x - 1.5, 0), line(x, 4, x - 1.5, 4), line(x, 2, x - 1.5, 2, x - 3, 0.6), { type: 'circle', x: x - 1.5, y: 0, radius: 0.15 }, { type: 'circle', x: x - 1.5, y: 4, radius: 0.15 }];

export const relay = defineComponent({
  typeId: 'electromechanical.relay',
  version: 1,
  name: 'Relé',
  category: 'electromechanical',
  refPrefix: 'K',
  pins: [pin('A1', 0, 0, 'passive', 'Bobina A1'), pin('A2', 0, 4, 'passive', 'Bobina A2'), pin('NO', 8, 0, 'passive', 'NA'), pin('COM', 8, 2, 'passive', 'COM'), pin('NC', 8, 4, 'passive', 'NC')],
  properties: [...relayProps],
  symbol: { width: 8, height: 4, shapes: [line(0, 0, 1.5, 0, 1.5, 0.8), box(0.8, 0.8, 1.4, 2.4), line(1.5, 3.2, 1.5, 4, 0, 4), line(2.2, 2, 4.3, 1.4), ...contacts(8)] },
  models: analog('RELAY'),
  docs: {
    description:
      'Relé electromecánico: la bobina (resistencia e inductancia) mueve el contacto COM de NC a NA al pasar del 75 % de su corriente nominal. Pon un diodo en antiparalelo con la bobina si la gobiernas con un transistor.',
  },
});

export const relayModule = defineComponent({
  typeId: 'electromechanical.relay-module',
  version: 1,
  name: 'Módulo de relé',
  category: 'electromechanical',
  refPrefix: 'K',
  pins: [pin('VCC', 0, 0, 'power'), pin('GND', 0, 2, 'power'), pin('IN', 0, 4, 'digital-in'), pin('NO', 8, 0, 'passive', 'NA'), pin('COM', 8, 2, 'passive', 'COM'), pin('NC', 8, 4, 'passive', 'NC')],
  properties: [...relayProps],
  symbol: { width: 8, height: 4, shapes: [box(1, -1, 3, 6), text(1.9, 0, 'VCC', 7), text(1.9, 2, 'GND', 7), text(1.9, 4, 'IN', 7), line(0, 0, 1, 0), line(0, 2, 1, 2), line(0, 4, 1, 4), ...contacts(8)] },
  models: analog('RELAY', { variant: 'module' }),
  docs: {
    description:
      'Módulo para Arduino: relé de 5 V con transistor de control (base con 1 kΩ en IN), diodo de protección y bornes NA/COM/NC. IN a nivel alto activa el relé.',
  },
});

// ───────────────────────── Displays y LED ─────────────────────────

const commonProp = { key: 'common', label: 'Común', type: 'enum', default: 'cátodo', options: ['cátodo', 'ánodo'] } as const;
const colorProp = { key: 'color', label: 'Color', type: 'enum', default: 'rojo', options: ['rojo', 'verde', 'amarillo', 'azul', 'blanco'] } as const;

/** Segmentos de un display en el orden de sus pines superiores e inferiores (patillaje habitual). */
export const SEGMENT_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

export const sevenSegment = defineComponent({
  typeId: 'display.seven-segment',
  version: 1,
  name: 'Display de 7 segmentos',
  category: 'display',
  refPrefix: 'DS',
  pins: [
    pin('g', 0, 0),
    pin('f', 2, 0),
    pin('COM', 4, 0),
    pin('a', 6, 0),
    pin('b', 8, 0),
    pin('e', 0, 10),
    pin('d', 2, 10),
    pin('COM2', 4, 10, 'passive', 'COM'),
    pin('c', 6, 10),
    pin('dp', 8, 10),
  ],
  properties: [commonProp, colorProp],
  valueProperty: 'common',
  buses: [['COM', 'COM2']],
  symbol: {
    width: 8,
    height: 10,
    shapes: [
      box(-0.8, 1, 9.6, 8),
      ...[0, 2, 4, 6, 8].flatMap((x) => [line(x, 0, x, 1), line(x, 10, x, 9)]),
      line(2.8, 2.6, 5.2, 2.6),
      line(5.4, 2.8, 5.2, 4.8),
      line(5.2, 5.2, 5, 7.2),
      line(2.4, 7.4, 4.8, 7.4),
      line(2.4, 5.2, 2.2, 7.2),
      line(2.8, 2.8, 2.6, 4.8),
      line(2.6, 5, 5, 5),
      { type: 'circle', x: 6.2, y: 7.4, radius: 0.2 },
    ],
  },
  models: analog('SEG7'),
  connectionRules: [{ pinId: 'COM2', optional: true }, { pinId: 'dp', optional: true }],
  docs: {
    description:
      'Ocho LED (segmentos a–g y punto) con el cátodo o el ánodo común. Cada segmento necesita su resistencia limitadora; con el común a masa (cátodo) o a VCC (ánodo) se enciende el segmento que recibe tensión (o masa).',
  },
});

export const rgbLed = defineComponent({
  typeId: 'semiconductor.led-rgb',
  version: 1,
  name: 'LED RGB',
  category: 'semiconductor',
  refPrefix: 'D',
  pins: [pin('R', 0, 4), pin('COM', 2, 4), pin('G', 4, 4), pin('B', 6, 4)],
  properties: [commonProp],
  valueProperty: 'common',
  symbol: {
    width: 6,
    height: 4,
    shapes: [{ type: 'circle', x: 3, y: 0, radius: 2 }, line(0, 4, 0, 2.2, 1.6, 1.2), line(2, 4, 2, 2), line(4, 4, 4, 2), line(6, 4, 6, 2.2, 4.4, 1.2), text(3, 0, 'RGB', 9)],
  },
  models: analog('RGB'),
  docs: { description: 'Tres LED (rojo, verde y azul) en una cápsula, con el cátodo o el ánodo común. Mezclando los tres con PWM se obtiene cualquier color.' },
});

const MATRIX = 8;

export const ledMatrix = defineComponent({
  typeId: 'display.led-matrix',
  version: 1,
  name: 'Matriz de LED 8×8',
  category: 'display',
  refPrefix: 'DS',
  pins: [
    ...Array.from({ length: MATRIX }, (_, i) => pin(`R${i + 1}`, 0, 2 * i, 'passive', `Fila ${i + 1}`)),
    ...Array.from({ length: MATRIX }, (_, i) => pin(`C${i + 1}`, 2 + 2 * i, 16, 'passive', `Columna ${i + 1}`)),
  ],
  properties: [colorProp],
  symbol: {
    width: 18,
    height: 17,
    shapes: [
      box(1, -1, 16, 16),
      ...Array.from({ length: MATRIX }, (_, i) => line(0, 2 * i, 1, 2 * i)),
      ...Array.from({ length: MATRIX }, (_, i) => line(2 + 2 * i, 16, 2 + 2 * i, 15)),
      ...Array.from({ length: MATRIX * MATRIX }, (_, k): SymbolShape => ({ type: 'circle', x: 2 + 2 * (k % MATRIX), y: 2 * Math.floor(k / MATRIX), radius: 0.5 })),
    ],
  },
  models: analog('MATRIX'),
  connectionRules: [...Array.from({ length: MATRIX }, (_, i) => ({ pinId: `R${i + 1}`, optional: true })), ...Array.from({ length: MATRIX }, (_, i) => ({ pinId: `C${i + 1}`, optional: true }))],
  docs: {
    description:
      '64 LED en filas y columnas: el ánodo de cada LED va a su fila (R1–R8) y el cátodo a su columna (C1–C8). Se enciende el LED cuya fila está alta y cuya columna está baja; para dibujar se recorre fila a fila (multiplexado).',
  },
});

// ───────────────────────── Entradas ─────────────────────────

export const slidePot = defineComponent({
  typeId: 'passive.slide-potentiometer',
  version: 1,
  name: 'Potenciómetro deslizante',
  category: 'passive',
  refPrefix: 'RV',
  pins: [pin('1', 0, 0), pin('2', 6, 0), pin('W', 3, 2, 'passive', 'Cursor')],
  properties: [
    { key: 'resistance', label: 'Resistencia total', type: 'number', unit: 'Ω', default: 10_000, min: 1e-3, max: 1e12 },
    { key: 'position', label: 'Posición del cursor', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  ],
  valueProperty: 'resistance',
  symbol: { width: 6, height: 3, shapes: [line(0, 0, 1, 0), box(1, -0.6, 4, 1.2), line(5, 0, 6, 0), ...arrow(3, 2, 3, 0.7)] },
  models: analog('POT'),
  docs: { description: 'Potenciómetro lineal de panel (fader): igual que el giratorio, con el cursor W que se desliza de 1 a 2. Se mueve en tiempo real con su mando.' },
});

export const joystick = defineComponent({
  typeId: 'sensor.joystick',
  version: 1,
  name: 'Joystick analógico',
  category: 'sensor',
  refPrefix: 'J',
  pins: [pin('GND', 0, 0, 'power'), pin('VCC', 0, 2, 'power', '+5V'), pin('VRX', 0, 4, 'analog-out'), pin('VRY', 0, 6, 'analog-out'), pin('SW', 0, 8, 'digital-out')],
  properties: [
    { key: 'x', label: 'Posición X', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
    { key: 'y', label: 'Posición Y', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
    { key: 'pressed', label: 'Pulsado', type: 'boolean', default: false },
  ],
  symbol: { width: 7, height: 8, shapes: [box(1, -1, 6, 10), ...boxPins([pin('GND', 0, 0), pin('VCC', 0, 2), pin('VRX', 0, 4), pin('VRY', 0, 6), pin('SW', 0, 8)], 7), { type: 'circle', x: 5, y: 4, radius: 1.2 }] },
  models: analog('JOYSTICK'),
  connectionRules: [{ pinId: 'SW', optional: true }, { pinId: 'VRY', optional: true }, { pinId: 'VRX', optional: true }],
  docs: {
    description:
      'Dos potenciómetros de 10 kΩ (ejes X e Y, entre VCC y GND) y un pulsador de SW a GND (léelo con INPUT_PULLUP). En reposo los ejes dan VCC/2. Se mueve en tiempo real con sus mandos.',
  },
});

export const pir = defineComponent({
  typeId: 'sensor.pir',
  version: 1,
  name: 'Sensor de movimiento PIR',
  category: 'sensor',
  refPrefix: 'U',
  pins: [pin('VCC', 0, 0, 'power'), pin('OUT', 0, 2, 'digital-out'), pin('GND', 0, 4, 'power')],
  properties: [{ key: 'motion', label: 'Movimiento detectado', type: 'boolean', default: false }],
  symbol: { width: 6, height: 4, shapes: [box(1, -1, 5, 6), ...boxPins([pin('VCC', 0, 0), pin('OUT', 0, 2), pin('GND', 0, 4)], 6), line(...arc(4.6, 2, 0.9, -90, 90, 10))] },
  models: analog('PIR'),
  docs: {
    description:
      'Módulo tipo HC-SR501: OUT pasa a nivel alto (VCC a través de 100 Ω) mientras detecta movimiento; si no, una resistencia interna lo lleva a 0 V. El movimiento se simula con su mando en tiempo real o con la propiedad.',
  },
});

export const EXTRA_COMPONENTS = [zener, bridge, timer555, regulator7805, lm317, transformer, relay, relayModule, sevenSegment, rgbLed, ledMatrix, slidePot, joystick, pir] as const;
