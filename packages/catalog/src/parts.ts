import { defineComponent, type PinDef } from '@elab/component-sdk';
import { HEATSINK } from './heatsink.js';
import { arrow, line, text } from './shapes.js';

/**
 * Transistores, amplificador operacional, sensores y actuadores. Igual que en analog.ts,
 * cada uno declara el elemento analógico común a ngspice y al solver MNA; las pruebas
 * cruzadas de los dos motores comprueban que resuelven las mismas ecuaciones.
 */

const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;

const H1: PinDef['position'] = { x: 0, y: 0 };
const H2: PinDef['position'] = { x: 6, y: 0 };

/** Cuerpo común de los bipolares: base a la izquierda y colector/emisor a la derecha. */
const bjtBody = [line(0, 0, 2, 0), line(2, -1.2, 2, 1.2), line(2, -0.6, 4, -2, 4, -3), line(2, 0.6, 4, 2, 4, 3), { type: 'circle', x: 3, y: 0, radius: 2.2 } as const];

export const npn = defineComponent({
  typeId: 'semiconductor.npn',
  version: 1,
  name: 'Transistor NPN',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [
    { id: 'B', label: 'Base', kind: 'passive', position: H1 },
    { id: 'C', label: 'Colector', kind: 'passive', position: { x: 4, y: -3 } },
    { id: 'E', label: 'Emisor', kind: 'passive', position: { x: 4, y: 3 } },
  ],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: '2N2222', options: ['2N2222', '2N3904', 'TIP31C'] }, HEATSINK],
  valueProperty: 'model',
  symbol: { width: 5, height: 6, shapes: [...bjtBody, ...arrow(3, 1.3, 3.7, 1.8, 0.35)] },
  models: analog('BJT'),
  docs: {
    description:
      'Transistor bipolar NPN (modelo de Ebers-Moll con los parámetros IS, BF y BR del fabricante; sin efecto Early ni capacidades). Una pequeña corriente de base controla una corriente de colector unas BF veces mayor, hasta que se satura.',
  },
});

export const pnp = defineComponent({
  typeId: 'semiconductor.pnp',
  version: 1,
  name: 'Transistor PNP',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [
    { id: 'B', label: 'Base', kind: 'passive', position: H1 },
    { id: 'E', label: 'Emisor', kind: 'passive', position: { x: 4, y: -3 } },
    { id: 'C', label: 'Colector', kind: 'passive', position: { x: 4, y: 3 } },
  ],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: '2N3906', options: ['2N3906'] }, HEATSINK],
  valueProperty: 'model',
  symbol: { width: 5, height: 6, shapes: [...bjtBody, ...arrow(3.6, -1.6, 2.7, -1, 0.35)] },
  models: analog('BJT'),
  docs: {
    description:
      'Transistor bipolar PNP: conduce cuando la base está unos 0,7 V por debajo del emisor. Se usa como interruptor del lado positivo de la carga.',
  },
});

const mosBody = [line(0, 0, 1.6, 0), line(1.6, -1.2, 1.6, 1.2), line(2.2, -1.4, 2.2, -0.6), line(2.2, -0.4, 2.2, 0.4), line(2.2, 0.6, 2.2, 1.4), line(2.2, -1, 4, -1, 4, -3), line(2.2, 1, 4, 1, 4, 3), line(2.2, 0, 4, 0, 4, 1)];

export const nmos = defineComponent({
  typeId: 'semiconductor.nmos',
  version: 1,
  name: 'MOSFET de canal N',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [
    { id: 'G', label: 'Puerta', kind: 'passive', position: H1 },
    { id: 'D', label: 'Drenador', kind: 'passive', position: { x: 4, y: -3 } },
    { id: 'S', label: 'Fuente', kind: 'passive', position: { x: 4, y: 3 } },
  ],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: '2N7000', options: ['2N7000', 'IRLZ44N'] }, HEATSINK],
  valueProperty: 'model',
  symbol: { width: 5, height: 6, shapes: [...mosBody, ...arrow(3.6, 0, 2.4, 0, 0.35), { type: 'circle', x: 3, y: 0, radius: 2.2 }] },
  models: analog('MOS'),
  docs: {
    description:
      'MOSFET de acumulación de canal N (modelo de nivel 1 ajustado a la hoja de datos). La tensión puerta-fuente controla el canal; la puerta no consume corriente en continua.',
  },
});

export const pmos = defineComponent({
  typeId: 'semiconductor.pmos',
  version: 1,
  name: 'MOSFET de canal P',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [
    { id: 'G', label: 'Puerta', kind: 'passive', position: H1 },
    { id: 'S', label: 'Fuente', kind: 'passive', position: { x: 4, y: -3 } },
    { id: 'D', label: 'Drenador', kind: 'passive', position: { x: 4, y: 3 } },
  ],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: 'BS250', options: ['BS250'] }, HEATSINK],
  valueProperty: 'model',
  symbol: { width: 5, height: 6, shapes: [...mosBody, ...arrow(2.4, 0, 3.6, 0, 0.35), { type: 'circle', x: 3, y: 0, radius: 2.2 }] },
  models: analog('MOS'),
  docs: { description: 'MOSFET de acumulación de canal P: conduce cuando la puerta está varios voltios por debajo de la fuente.' },
});

export const opamp = defineComponent({
  typeId: 'analog.opamp',
  version: 1,
  name: 'Amplificador operacional',
  category: 'semiconductor',
  refPrefix: 'U',
  pins: [
    { id: 'IN-', label: 'Entrada inversora (−)', kind: 'analog-in', position: { x: 0, y: -1 } },
    { id: 'IN+', label: 'Entrada no inversora (+)', kind: 'analog-in', position: { x: 0, y: 1 } },
    { id: 'OUT', label: 'Salida', kind: 'analog-out', position: { x: 7, y: 0 } },
    { id: 'V+', label: 'Alimentación positiva', kind: 'power', position: { x: 3, y: -3 } },
    { id: 'V-', label: 'Alimentación negativa', kind: 'power', position: { x: 3, y: 3 } },
  ],
  properties: [{ key: 'gain', label: 'Ganancia en lazo abierto', type: 'number', default: 100_000, min: 10, max: 1e7 }],
  symbol: {
    width: 7,
    height: 6,
    shapes: [
      { type: 'polygon', points: [1, -2.5, 1, 2.5, 6, 0], filled: false },
      line(0, -1, 1, -1),
      line(0, 1, 1, 1),
      line(6, 0, 7, 0),
      line(3, -3, 3, -1.5),
      line(3, 3, 3, 1.5),
      text(1.6, -1, '−', 12),
      text(1.6, 1, '+', 12),
    ],
  },
  models: analog('OPAMP'),
  docs: {
    description:
      'Operacional de entradas ideales (no consumen corriente), ganancia finita y salida que llega hasta los raíles de alimentación. No modela ancho de banda, slew rate ni tensión de offset.',
  },
});

const resistorZigzag = [line(0, 0, 1.5, 0, 1.75, -0.6, 2.25, 0.6, 2.75, -0.6, 3.25, 0.6, 3.75, -0.6, 4.25, 0.6, 4.5, 0, 6, 0)];

export const ldr = defineComponent({
  typeId: 'sensor.ldr',
  version: 1,
  name: 'Fotorresistencia (LDR)',
  category: 'sensor',
  refPrefix: 'LDR',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'lux', label: 'Iluminación', type: 'number', unit: 'lx', default: 100, min: 0.1, max: 100_000 },
    { key: 'r10', label: 'Resistencia a 10 lx', type: 'number', unit: 'Ω', default: 20_000, min: 100, max: 1e7 },
    { key: 'gamma', label: 'Exponente γ', type: 'number', default: 0.7, min: 0.1, max: 2 },
  ],
  valueProperty: 'lux',
  symbol: { width: 6, height: 3, shapes: [...resistorZigzag, ...arrow(1.4, -2.4, 2.4, -1.2, 0.3), ...arrow(2.6, -2.4, 3.6, -1.2, 0.3)] },
  models: analog('LDR'),
  docs: {
    description:
      'Resistencia que baja con la luz: R = R10·(lux/10)^(−γ), la curva de la hoja de datos de una LDR GL5528. La iluminación se cambia en propiedades o, en tiempo real, con su mando.',
  },
});

export const ntc = defineComponent({
  typeId: 'sensor.ntc',
  version: 1,
  name: 'Termistor NTC',
  category: 'sensor',
  refPrefix: 'TH',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: -40, max: 125 },
    { key: 'r25', label: 'Resistencia a 25 °C', type: 'number', unit: 'Ω', default: 10_000, min: 10, max: 1e7 },
    { key: 'beta', label: 'Constante B', type: 'number', unit: 'K', default: 3950, min: 1000, max: 10_000 },
  ],
  valueProperty: 'temperature',
  symbol: { width: 6, height: 3, shapes: [...resistorZigzag, line(1.6, 1.4, 4.4, -1.4, 5, -1.4), text(4.8, 1.6, '−t°', 9)] },
  models: analog('NTC'),
  docs: { description: 'Termistor de coeficiente negativo: R = R25·e^(B·(1/T − 1/298,15 K)). La temperatura se cambia en propiedades o con su mando.' },
});

export const dcMotor = defineComponent({
  typeId: 'actuator.dc-motor',
  version: 1,
  name: 'Motor de corriente continua',
  category: 'actuator',
  refPrefix: 'M',
  pins: [
    { id: '+', label: '+', kind: 'passive', position: H1, polarity: '+' },
    { id: '-', label: '−', kind: 'passive', position: H2, polarity: '-' },
  ],
  properties: [
    { key: 'resistance', label: 'Resistencia del bobinado', type: 'number', unit: 'Ω', default: 5, min: 0.01, max: 1000 },
    { key: 'inductance', label: 'Inductancia', type: 'number', unit: 'H', default: 1e-3, min: 1e-6, max: 1 },
    { key: 'ke', label: 'Constante de par y f.c.e.m.', type: 'number', unit: 'V·s/rad', default: 0.005, min: 1e-5, max: 1 },
    { key: 'inertia', label: 'Inercia', type: 'number', unit: 'kg·m²', default: 1e-6, min: 1e-9, max: 1 },
    { key: 'friction', label: 'Rozamiento viscoso', type: 'number', unit: 'N·m·s', default: 1e-6, min: 1e-9, max: 1 },
  ],
  symbol: { width: 6, height: 4, shapes: [line(0, 0, 1.5, 0), { type: 'circle', x: 3, y: 0, radius: 1.5 }, text(3, 0, 'M'), line(4.5, 0, 6, 0)] },
  models: analog('MOTOR'),
  docs: {
    description:
      'Motor de imanes permanentes: bobinado (R, L), fuerza contraelectromotriz Ke·ω y eje con inercia J y rozamiento b. La velocidad sale de resolver esas ecuaciones; sin carga, un motor de 5 V gira a unas 8000 rpm.',
  },
});

export const buzzer = defineComponent({
  typeId: 'actuator.buzzer',
  version: 1,
  name: 'Zumbador activo',
  category: 'actuator',
  refPrefix: 'BZ',
  pins: [
    { id: '+', label: '+', kind: 'passive', position: H1, polarity: '+' },
    { id: '-', label: '−', kind: 'passive', position: H2, polarity: '-' },
  ],
  properties: [
    { key: 'resistance', label: 'Resistencia equivalente', type: 'number', unit: 'Ω', default: 170, min: 1, max: 1e6 },
    { key: 'minVoltage', label: 'Tensión mínima de funcionamiento', type: 'number', unit: 'V', default: 3, min: 0.1, max: 30 },
  ],
  symbol: { width: 6, height: 3, shapes: [line(0, 0, 2, 0), line(2, 0, 2, -1.6, 4, -1.6, 4, 0), line(4, 0, 6, 0), line(2.4, -1.6, 2.4, -2.2), line(3.6, -1.6, 3.6, -2.2)] },
  models: analog('BUZZER'),
  docs: {
    description:
      'Zumbador con oscilador interno: eléctricamente es una carga resistiva y suena (unos 2,3 kHz) cuando su tensión supera la mínima de funcionamiento. El simulador indica si suena; no reproduce el sonido.',
  },
});

export const lm75 = defineComponent({
  typeId: 'sensor.lm75',
  version: 1,
  name: 'Sensor de temperatura I2C (LM75)',
  category: 'sensor',
  refPrefix: 'U',
  pins: [
    { id: 'VCC', label: 'VCC', kind: 'power', position: { x: 0, y: 0 } },
    { id: 'GND', label: 'GND', kind: 'power', position: { x: 0, y: 2 } },
    { id: 'SDA', label: 'SDA', kind: 'digital-io', position: { x: 0, y: 4 } },
    { id: 'SCL', label: 'SCL', kind: 'digital-in', position: { x: 0, y: 6 } },
  ],
  properties: [
    { key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: -55, max: 125 },
    { key: 'address', label: 'Dirección I2C', type: 'enum', default: '0x48', options: ['0x48', '0x49', '0x4A', '0x4B', '0x4C', '0x4D', '0x4E', '0x4F'] },
  ],
  valueProperty: 'address',
  symbol: {
    width: 7,
    height: 8,
    shapes: [
      { type: 'rect', x: 1, y: -1, width: 6, height: 8 },
      text(2.2, 0, 'VCC', 9),
      text(2.2, 2, 'GND', 9),
      text(2.2, 4, 'SDA', 9),
      text(2.2, 6, 'SCL', 9),
      text(5.4, 3, 'LM75', 10),
      line(0, 0, 1, 0),
      line(0, 2, 1, 2),
      line(0, 4, 1, 4),
      line(0, 6, 1, 6),
    ],
  },
  models: analog('I2C'),
  docs: {
    description:
      'Sensor de temperatura digital con bus I2C y los registros del LM75: temperatura (0x00, 9 bits, 0,5 °C), configuración (0x01), histéresis (0x02) y umbral (0x03). Responde a un Arduino en tiempo real si SDA y SCL van a A4 y A5 y está alimentado. Consume unos 0,25 mA.',
  },
});

export const PARTS = [npn, pnp, nmos, pmos, opamp, ldr, ntc, dcMotor, buzzer, lm75] as const;
