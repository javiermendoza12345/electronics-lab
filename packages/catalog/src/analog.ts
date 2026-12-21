import { defineComponent, type PinDef } from '@elab/component-sdk';
import { arc, arrow, line, text } from './shapes.js';

/** Mismo elemento analógico para ngspice y para el solver MNA (ver @elab/analog). */
const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;

/**
 * Componentes analógicos básicos. Cada uno declara su elemento analógico, común a
 * ngspice y al solver MNA; las pruebas de @elab/analog comprueban su precisión.
 *
 * Convención: los componentes de dos terminales horizontales tienen el pin 1 en el
 * origen y el pin 2 en (6, 0); las fuentes son verticales con el positivo arriba.
 */

const H1: PinDef['position'] = { x: 0, y: 0 };
const H2: PinDef['position'] = { x: 6, y: 0 };
const V2: PinDef['position'] = { x: 0, y: 6 };

export const resistor = defineComponent({
  typeId: 'passive.resistor',
  version: 1,
  name: 'Resistencia',
  category: 'passive',
  refPrefix: 'R',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'resistance', label: 'Resistencia', type: 'number', unit: 'Ω', default: 1000, min: 1e-6, max: 1e12 },
  ],
  valueProperty: 'resistance',
  symbol: {
    width: 6,
    height: 2,
    shapes: [line(0, 0, 1.5, 0, 1.75, -0.6, 2.25, 0.6, 2.75, -0.6, 3.25, 0.6, 3.75, -0.6, 4.25, 0.6, 4.5, 0, 6, 0)],
  },
  models: analog('R'),
  docs: { description: 'Resistencia lineal ideal. Su valor se escribe en ohmios con prefijos: 220, 4k7, 1M.' },
});

export const fuse = defineComponent({
  typeId: 'passive.fuse',
  version: 1,
  name: 'Fusible',
  category: 'passive',
  refPrefix: 'F',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'rating', label: 'Corriente nominal', type: 'number', unit: 'A', default: 0.5, min: 1e-3, max: 100 },
    { key: 'resistance', label: 'Resistencia en frío', type: 'number', unit: 'Ω', default: 0.1, min: 1e-4, max: 100 },
  ],
  valueProperty: 'rating',
  symbol: {
    width: 6,
    height: 2,
    shapes: [line(0, 0, 1.5, 0), { type: 'rect', x: 1.5, y: -0.6, width: 3, height: 1.2 }, line(1.5, 0, 4.5, 0), line(4.5, 0, 6, 0)],
  },
  models: analog('FUSE'),
  docs: {
    description:
      'Fusible rápido de cartucho. Se abre (y queda abierto hasta que lo cambies) si la corriente eficaz supera la nominal, o al instante si un pico la multiplica por diez. Protege la fuente de un cortocircuito.',
  },
});

export const potentiometer = defineComponent({
  typeId: 'passive.potentiometer',
  version: 1,
  name: 'Potenciómetro',
  category: 'passive',
  refPrefix: 'RV',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
    { id: 'W', label: 'Cursor', kind: 'passive', position: { x: 3, y: -2 } },
  ],
  properties: [
    { key: 'resistance', label: 'Resistencia total', type: 'number', unit: 'Ω', default: 10_000, min: 1e-3, max: 1e12 },
    { key: 'position', label: 'Posición del cursor', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  ],
  valueProperty: 'resistance',
  symbol: {
    width: 6,
    height: 3,
    shapes: [
      line(0, 0, 1.5, 0, 1.75, -0.6, 2.25, 0.6, 2.75, -0.6, 3.25, 0.6, 3.75, -0.6, 4.25, 0.6, 4.5, 0, 6, 0),
      ...arrow(3, -2, 3, -0.7),
    ],
  },
  models: analog('POT'),
  docs: { description: 'Resistencia de tres terminales; el cursor W divide la resistencia total según su posición.' },
});

export const capacitor = defineComponent({
  typeId: 'passive.capacitor',
  version: 1,
  name: 'Condensador',
  category: 'passive',
  refPrefix: 'C',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'capacitance', label: 'Capacidad', type: 'number', unit: 'F', default: 1e-6, min: 1e-18, max: 1e3 },
    { key: 'initialVoltage', label: 'Tensión inicial', type: 'number', unit: 'V', default: 0 },
  ],
  valueProperty: 'capacitance',
  symbol: {
    width: 6,
    height: 2,
    shapes: [line(0, 0, 2.7, 0), line(2.7, -1, 2.7, 1), line(3.3, -1, 3.3, 1), line(3.3, 0, 6, 0)],
  },
  models: analog('C'),
  docs: { description: 'Condensador ideal no polarizado.' },
});

export const electrolytic = defineComponent({
  typeId: 'passive.capacitor-electrolytic',
  version: 1,
  name: 'Condensador electrolítico',
  category: 'passive',
  refPrefix: 'C',
  pins: [
    { id: '+', label: '+', kind: 'passive', position: H1, polarity: '+' },
    { id: '-', label: '−', kind: 'passive', position: H2, polarity: '-' },
  ],
  properties: [
    { key: 'capacitance', label: 'Capacidad', type: 'number', unit: 'F', default: 100e-6, min: 1e-12, max: 10 },
    { key: 'ratedVoltage', label: 'Tensión máxima', type: 'number', unit: 'V', default: 25, min: 0.1, max: 1000 },
    { key: 'initialVoltage', label: 'Tensión inicial', type: 'number', unit: 'V', default: 0 },
  ],
  valueProperty: 'capacitance',
  symbol: {
    width: 6,
    height: 2,
    shapes: [
      line(0, 0, 2.7, 0),
      { type: 'rect', x: 2.5, y: -1, width: 0.4, height: 2 },
      line(...arc(4.3, 0, 1.2, 140, 220)),
      line(3.2, 0, 6, 0),
      text(1.6, -1.4, '+'),
    ],
  },
  models: analog('C'),
  docs: { description: 'Condensador polarizado: el terminal + debe quedar a mayor tensión que el −.' },
});

const coil = [0, 1, 2, 3].flatMap((i) => arc(1.5 + i, 0, 0.5, 180, 360, 8));

export const inductor = defineComponent({
  typeId: 'passive.inductor',
  version: 1,
  name: 'Bobina',
  category: 'passive',
  refPrefix: 'L',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'inductance', label: 'Inductancia', type: 'number', unit: 'H', default: 1e-3, min: 1e-15, max: 1e6 },
    { key: 'initialCurrent', label: 'Corriente inicial', type: 'number', unit: 'A', default: 0 },
  ],
  valueProperty: 'inductance',
  symbol: { width: 6, height: 2, shapes: [line(0, 0, 1, 0, ...coil, 5, 0, 6, 0)] },
  models: analog('L'),
  docs: { description: 'Inductancia ideal.' },
});

const diodeShapes = [line(0, 0, 2, 0), { type: 'polygon', points: [2, -1, 2, 1, 4, 0], filled: false } as const, line(4, -1, 4, 1), line(4, 0, 6, 0)];

export const diode = defineComponent({
  typeId: 'semiconductor.diode',
  version: 1,
  name: 'Diodo',
  category: 'semiconductor',
  refPrefix: 'D',
  pins: [
    { id: 'A', label: 'Ánodo', kind: 'passive', position: H1 },
    { id: 'K', label: 'Cátodo', kind: 'passive', position: H2 },
  ],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: '1N4148', options: ['1N4148', '1N4007', '1N34A'] }],
  valueProperty: 'model',
  symbol: { width: 6, height: 2, shapes: diodeShapes },
  models: analog('D'),
  docs: { description: 'Diodo rectificador. Conduce del ánodo (A) al cátodo (K). El 1N34A es de germanio: conduce desde unos 0,2 V y sirve de detector en las radios de AM.' },
});

export const led = defineComponent({
  typeId: 'semiconductor.led',
  version: 1,
  name: 'LED',
  category: 'semiconductor',
  refPrefix: 'D',
  pins: [
    { id: 'A', label: 'Ánodo', kind: 'passive', position: H1 },
    { id: 'K', label: 'Cátodo', kind: 'passive', position: H2 },
  ],
  properties: [{ key: 'color', label: 'Color', type: 'enum', default: 'rojo', options: ['rojo', 'verde', 'amarillo', 'azul', 'blanco'] }],
  valueProperty: 'color',
  symbol: { width: 6, height: 3, shapes: [...diodeShapes, ...arrow(3, -1.2, 4, -2.2, 0.3), ...arrow(3.8, -1, 4.8, -2, 0.3)] },
  models: analog('LED'),
  docs: { description: 'Diodo emisor de luz. Necesita una resistencia en serie para limitar la corriente.' },
});

export const spstSwitch = defineComponent({
  typeId: 'electromechanical.switch-spst',
  version: 1,
  name: 'Interruptor',
  category: 'electromechanical',
  refPrefix: 'S',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [{ key: 'closed', label: 'Cerrado', type: 'boolean', default: false }],
  symbol: {
    width: 6,
    height: 2,
    shapes: [line(0, 0, 2, 0), { type: 'circle', x: 2, y: 0, radius: 0.15 }, line(2, 0, 4, -1.2), { type: 'circle', x: 4, y: 0, radius: 0.15 }, line(4, 0, 6, 0)],
  },
  models: analog('SW'),
  docs: { description: 'Interruptor de un polo y una vía. Su estado se cambia en propiedades.' },
});

export const pushButton = defineComponent({
  typeId: 'electromechanical.pushbutton',
  version: 1,
  name: 'Pulsador',
  category: 'electromechanical',
  refPrefix: 'SW',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [],
  symbol: {
    width: 6,
    height: 2,
    shapes: [
      line(0, 0, 2, 0),
      { type: 'circle', x: 2, y: 0, radius: 0.15 },
      { type: 'circle', x: 4, y: 0, radius: 0.15 },
      line(4, 0, 6, 0),
      line(1.6, -0.8, 4.4, -0.8),
      line(3, -0.8, 3, -1.8),
      line(2.4, -1.8, 3.6, -1.8),
    ],
  },
  models: analog('BTN'),
  docs: {
    description:
      'Pulsador normalmente abierto: conduce solo mientras se mantiene pulsado. Durante la simulación en tiempo real se pulsa con el ratón sobre el símbolo; en los análisis normales está abierto.',
  },
});

const sourceCircle = { type: 'circle', x: 0, y: 3, radius: 1.5 } as const;

export const dcVoltage = defineComponent({
  typeId: 'power.dc-voltage',
  version: 1,
  name: 'Fuente de tensión continua',
  category: 'power',
  refPrefix: 'V',
  pins: [
    { id: '+', label: '+', kind: 'power', position: H1, polarity: '+' },
    { id: '-', label: '−', kind: 'power', position: V2, polarity: '-' },
  ],
  properties: [{ key: 'voltage', label: 'Tensión', type: 'number', unit: 'V', default: 5, min: -1e6, max: 1e6 }],
  valueProperty: 'voltage',
  symbol: {
    width: 3,
    height: 6,
    shapes: [line(0, 0, 0, 1.5), sourceCircle, line(0, 4.5, 0, 6), line(-0.4, 2.3, 0.4, 2.3), line(0, 1.9, 0, 2.7), line(-0.4, 3.8, 0.4, 3.8)],
  },
  models: analog('VDC'),
  docs: { description: 'Fuente ideal de tensión continua. El terminal + queda a la tensión indicada respecto al −.' },
});

export const acVoltage = defineComponent({
  typeId: 'power.ac-voltage',
  version: 1,
  name: 'Fuente de tensión alterna',
  category: 'power',
  refPrefix: 'V',
  pins: [
    { id: '+', label: '+', kind: 'power', position: H1, polarity: '+' },
    { id: '-', label: '−', kind: 'power', position: V2, polarity: '-' },
  ],
  properties: [
    { key: 'amplitude', label: 'Amplitud (pico)', type: 'number', unit: 'V', default: 1, min: 0, max: 1e6 },
    { key: 'frequency', label: 'Frecuencia', type: 'number', unit: 'Hz', default: 1000, min: 1e-6, max: 1e12 },
    { key: 'offset', label: 'Desplazamiento', type: 'number', unit: 'V', default: 0, min: -1e6, max: 1e6 },
    { key: 'phase', label: 'Fase', type: 'number', unit: '°', default: 0, min: -360, max: 360 },
  ],
  valueProperty: 'amplitude',
  symbol: {
    width: 3,
    height: 6,
    shapes: [line(0, 0, 0, 1.5), sourceCircle, line(0, 4.5, 0, 6), line(...arc(-0.4, 3, 0.4, 180, 360, 8), ...arc(0.4, 3, 0.4, 180, 0, 8))],
  },
  models: analog('VSIN'),
  docs: { description: 'Fuente sinusoidal ideal: offset + amplitud · sen(2πft + fase).' },
});

export const dcCurrent = defineComponent({
  typeId: 'power.dc-current',
  version: 1,
  name: 'Fuente de corriente continua',
  category: 'power',
  refPrefix: 'I',
  pins: [
    { id: '+', label: 'Entrada', kind: 'power', position: H1 },
    { id: '-', label: 'Salida', kind: 'power', position: V2 },
  ],
  properties: [{ key: 'current', label: 'Corriente', type: 'number', unit: 'A', default: 1e-3, min: -1e6, max: 1e6 }],
  valueProperty: 'current',
  symbol: { width: 3, height: 6, shapes: [line(0, 0, 0, 1.5), sourceCircle, line(0, 4.5, 0, 6), ...arrow(0, 2, 0, 4)] },
  models: analog('IDC'),
  docs: { description: 'Fuente ideal de corriente (convención SPICE): la corriente atraviesa la fuente de Entrada a Salida, en el sentido de la flecha.' },
});

export const ground = defineComponent({
  typeId: 'power.ground',
  version: 1,
  name: 'Tierra',
  category: 'power',
  refPrefix: 'GND',
  pins: [{ id: 'G', label: 'GND', kind: 'power', position: H1 }],
  properties: [],
  symbol: { width: 2, height: 2, shapes: [line(0, 0, 0, 1), line(-1, 1, 1, 1), line(-0.6, 1.4, 0.6, 1.4), line(-0.2, 1.8, 0.2, 1.8)] },
  models: analog('GND'),
  docs: { description: 'Referencia de 0 V. Todos los símbolos de tierra son el mismo nodo.' },
});

export const ANALOG_COMPONENTS = [
  resistor,
  fuse,
  potentiometer,
  capacitor,
  electrolytic,
  inductor,
  diode,
  led,
  spstSwitch,
  pushButton,
  dcVoltage,
  acVoltage,
  dcCurrent,
  ground,
] as const;
