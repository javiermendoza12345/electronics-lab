import { defineComponent } from '@elab/component-sdk';
import { arc, line, text } from './shapes.js';

/**
 * Instrumentos virtuales. El voltímetro y el osciloscopio son ideales (impedancia
 * infinita): no añaden ningún elemento al circuito. El amperímetro es una fuente de
 * 0 V en serie: mide la corriente que entra por + y sale por −.
 */
const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;

const meter = (letter: string) => [line(0, 0, 1.5, 0), { type: 'circle', x: 3, y: 0, radius: 1.5 } as const, line(4.5, 0, 6, 0), text(3, 0, letter), text(1.2, -1, '+')];

export const voltmeter = defineComponent({
  typeId: 'instrument.voltmeter',
  version: 1,
  name: 'Voltímetro',
  category: 'instrument',
  refPrefix: 'VM',
  pins: [
    { id: '+', label: '+', kind: 'analog-in', position: { x: 0, y: 0 }, polarity: '+' },
    { id: '-', label: '−', kind: 'analog-in', position: { x: 6, y: 0 }, polarity: '-' },
  ],
  properties: [],
  symbol: { width: 6, height: 3, shapes: meter('V') },
  models: analog('VM'),
  docs: { description: 'Mide la tensión entre + y −. Se conecta en paralelo; no consume corriente.' },
});

export const ammeter = defineComponent({
  typeId: 'instrument.ammeter',
  version: 1,
  name: 'Amperímetro',
  category: 'instrument',
  refPrefix: 'AM',
  pins: [
    { id: '+', label: '+', kind: 'passive', position: { x: 0, y: 0 }, polarity: '+' },
    { id: '-', label: '−', kind: 'passive', position: { x: 6, y: 0 }, polarity: '-' },
  ],
  properties: [],
  symbol: { width: 6, height: 3, shapes: meter('A') },
  models: analog('AM'),
  docs: { description: 'Mide la corriente que entra por + y sale por −. Se conecta en serie, como un cable ideal.' },
});

export const oscilloscope = defineComponent({
  typeId: 'instrument.oscilloscope',
  version: 1,
  name: 'Osciloscopio',
  category: 'instrument',
  refPrefix: 'OSC',
  pins: [
    { id: 'CH1', label: 'CH1', kind: 'analog-in', position: { x: 0, y: 0 } },
    { id: 'CH2', label: 'CH2', kind: 'analog-in', position: { x: 0, y: 2 } },
    { id: 'REF', label: 'Referencia', kind: 'analog-in', position: { x: 0, y: 4 } },
  ],
  properties: [],
  symbol: {
    width: 8,
    height: 6,
    shapes: [
      { type: 'rect', x: 1, y: -1, width: 7, height: 6 },
      { type: 'rect', x: 3.5, y: -0.4, width: 4, height: 3 },
      line(...arc(4.5, 1.1, 0.5, 180, 360, 6), ...arc(5.5, 1.1, 0.5, 180, 0, 6), 6.5, 1.1, 7, 1.1),
      line(0, 0, 1, 0),
      line(0, 2, 1, 2),
      line(0, 4, 1, 4),
      text(2, 0, '1'),
      text(2, 2, '2'),
      text(2, 4, '⏚'),
    ],
  },
  models: analog('SCOPE'),
  docs: { description: 'Dos canales de tensión respecto al terminal de referencia. Muestra las formas de onda del análisis transitorio.' },
});

/** Formas de onda del generador de funciones, como aparecen en sus propiedades. */
export const FUNCTION_GENERATOR_SHAPES = ['senoidal', 'cuadrada', 'triangular', 'diente de sierra', 'barrido'] as const;

export const functionGenerator = defineComponent({
  typeId: 'instrument.function-generator',
  version: 1,
  name: 'Generador de funciones',
  category: 'instrument',
  refPrefix: 'FG',
  pins: [
    { id: '+', label: 'Salida', kind: 'power', position: { x: 0, y: 0 }, polarity: '+' },
    { id: '-', label: 'COM', kind: 'power', position: { x: 0, y: 4 }, polarity: '-' },
  ],
  properties: [
    { key: 'shape', label: 'Forma de onda', type: 'enum', default: 'senoidal', options: FUNCTION_GENERATOR_SHAPES },
    { key: 'frequency', label: 'Frecuencia', type: 'number', unit: 'Hz', default: 1000, min: 1e-3, max: 1e9 },
    { key: 'amplitude', label: 'Amplitud (pico)', type: 'number', unit: 'V', default: 1, min: 0, max: 1000 },
    { key: 'offset', label: 'Desplazamiento', type: 'number', unit: 'V', default: 0, min: -1000, max: 1000 },
    { key: 'duty', label: 'Ciclo de trabajo (cuadrada)', type: 'number', unit: '%', default: 50, min: 1, max: 99 },
    { key: 'sweepTo', label: 'Frecuencia final (barrido)', type: 'number', unit: 'Hz', default: 10_000, min: 1e-3, max: 1e9 },
    { key: 'sweepTime', label: 'Duración del barrido', type: 'number', unit: 's', default: 0.01, min: 1e-9, max: 1e3 },
  ],
  valueProperty: 'frequency',
  symbol: {
    width: 7,
    height: 6,
    shapes: [
      { type: 'rect', x: 1, y: -1, width: 6, height: 6 },
      line(...arc(2.5, 1, 0.5, 180, 360, 6), ...arc(3.5, 1, 0.5, 180, 0, 6)),
      line(4.3, 1.5, 4.3, 0.5, 5.1, 0.5, 5.1, 1.5, 5.9, 1.5, 5.9, 0.5),
      line(2, 3.4, 3, 2.4, 4, 3.4, 5, 2.4, 6, 3.4),
      line(0, 0, 1, 0),
      line(0, 4, 1, 4),
      text(0.5, -0.8, '+'),
    ],
  },
  models: analog('FGEN'),
  docs: {
    description:
      'Fuente de señal de laboratorio: senoidal, cuadrada (con ciclo de trabajo), triangular, diente de sierra o barrido de frecuencia. La amplitud es de pico, alrededor del desplazamiento. En el análisis AC es una señal de prueba de 1 V: el diagrama de Bode muestra directamente la ganancia de cada punto.',
  },
});

/** Modos del multímetro: magnitud y acoplamiento. */
export const MULTIMETER_MODES = ['V continua', 'V alterna (RMS)', 'A continua', 'A alterna (RMS)'] as const;

export const multimeter = defineComponent({
  typeId: 'instrument.multimeter',
  version: 1,
  name: 'Multímetro',
  category: 'instrument',
  refPrefix: 'MM',
  pins: [
    { id: '+', label: 'V/A', kind: 'passive', position: { x: 0, y: 6 }, polarity: '+' },
    { id: '-', label: 'COM', kind: 'passive', position: { x: 4, y: 6 }, polarity: '-' },
  ],
  properties: [{ key: 'mode', label: 'Modo', type: 'enum', default: 'V continua', options: MULTIMETER_MODES }],
  valueProperty: 'mode',
  symbol: {
    width: 4,
    height: 6,
    shapes: [
      { type: 'rect', x: -0.5, y: -0.5, width: 5, height: 5.5 },
      { type: 'rect', x: 0.2, y: 0.2, width: 3.6, height: 1.6 },
      text(2, 1, '8.88'),
      { type: 'circle', x: 2, y: 3.3, radius: 1 },
      line(2, 3.3, 2.6, 2.6),
      line(0, 5, 0, 6),
      line(4, 5, 4, 6),
    ],
  },
  models: analog('DMM'),
  docs: {
    description:
      'Multímetro digital que se coloca en el circuito. En tensión se conecta en paralelo y no consume corriente; en corriente se pone en serie como un cable ideal. En continua muestra el valor medio y en alterna el valor eficaz (RMS) de la componente alterna, ambos sobre la segunda mitad del transitorio.',
  },
});

export const INSTRUMENTS = [voltmeter, ammeter, oscilloscope, multimeter, functionGenerator] as const;
