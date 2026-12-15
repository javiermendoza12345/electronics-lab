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

export const INSTRUMENTS = [voltmeter, ammeter, oscilloscope] as const;
