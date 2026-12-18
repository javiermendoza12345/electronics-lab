import { defineComponent, type PinDef } from '@elab/component-sdk';
import { arc, arrow, line, text } from './shapes.js';

/**
 * Piezas para montar receptores de radio: condensador variable de sintonía, antenas con
 * emisoras de AM y de FM, y auricular. Igual que en analog.ts, cada una declara el elemento
 * analógico común a ngspice y al solver MNA.
 */

const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;

const H1: PinDef['position'] = { x: 0, y: 0 };
const H2: PinDef['position'] = { x: 6, y: 0 };

export const variableCapacitor = defineComponent({
  typeId: 'passive.capacitor-variable',
  version: 1,
  name: 'Condensador variable',
  category: 'passive',
  refPrefix: 'CV',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [
    { key: 'minCapacitance', label: 'Capacidad mínima', type: 'number', unit: 'F', default: 10e-12, min: 1e-15, max: 1 },
    { key: 'maxCapacitance', label: 'Capacidad máxima', type: 'number', unit: 'F', default: 365e-12, min: 1e-15, max: 1 },
    { key: 'position', label: 'Posición del mando', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  ],
  valueProperty: 'maxCapacitance',
  symbol: {
    width: 6,
    height: 3,
    shapes: [line(0, 0, 2.7, 0), line(2.7, -1, 2.7, 1), line(3.3, -1, 3.3, 1), line(3.3, 0, 6, 0), ...arrow(1.6, 1.4, 4.4, -1.6)],
  },
  models: analog('CVAR'),
  docs: {
    description:
      'Condensador de sintonía: su capacidad va de la mínima (mando al 0 %) a la máxima (100 %). Junto con una bobina forma el circuito LC que elige la emisora: f = 1 / (2π·√(L·C)).',
  },
});

/** Mástil con la «Y» de antena encima del pin ANT. */
const antennaMast = [line(0, 0, 0, -3.4), line(-1.2, -4.8, 0, -3.4, 1.2, -4.8), line(0, -3.4, 0, -4.8)];
const waves = [line(...arc(0, -4.2, 2, -35, 35, 6)), line(...arc(0, -4.2, 2.8, -35, 35, 6))];

export const amAntenna = defineComponent({
  typeId: 'power.am-antenna',
  version: 1,
  name: 'Antena con emisoras AM',
  category: 'power',
  refPrefix: 'ANT',
  pins: [
    { id: 'ANT', label: 'Antena', kind: 'power', position: H1 },
    { id: 'GND', label: 'Tierra', kind: 'power', position: { x: 0, y: 6 } },
  ],
  properties: [
    { key: 'amplitude', label: 'Señal de cada emisora (pico)', type: 'number', unit: 'V', default: 1, min: 0, max: 1000 },
    { key: 'resistance', label: 'Resistencia de la antena', type: 'number', unit: 'Ω', default: 22_000, min: 1, max: 1e9 },
    { key: 'carrier1', label: 'Emisora 1: frecuencia', type: 'number', unit: 'Hz', default: 1e6, min: 1e3, max: 1e9 },
    { key: 'audio1', label: 'Emisora 1: tono de audio', type: 'number', unit: 'Hz', default: 1000, min: 1, max: 1e5 },
    { key: 'carrier2', label: 'Emisora 2: frecuencia (0 = ninguna)', type: 'number', unit: 'Hz', default: 1.5e6, min: 0, max: 1e9 },
    { key: 'audio2', label: 'Emisora 2: tono de audio', type: 'number', unit: 'Hz', default: 3000, min: 1, max: 1e5 },
    { key: 'depth', label: 'Profundidad de modulación', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  ],
  valueProperty: 'carrier1',
  symbol: {
    width: 3,
    height: 6,
    shapes: [
      ...antennaMast,
      ...waves,
      line(0, 0, 0, 1.5),
      { type: 'circle', x: 0, y: 3, radius: 1.5 },
      text(0, 3, 'AM', 9),
      line(0, 4.5, 0, 6),
      line(-1, 6, 1, 6),
      line(-0.6, 6.4, 0.6, 6.4),
    ],
  },
  models: analog('AMANT'),
  docs: {
    description:
      'Antena que recibe una o dos emisoras de AM: cada una es una portadora modulada por un tono de audio, amplitud · (1 + m·sen(2π·f_audio·t)) · sen(2π·f_portadora·t). Se comporta como esas señales en serie con la resistencia de la antena, entre Antena y Tierra. Usa el análisis transitorio con un paso de al menos 20 puntos por ciclo de la portadora (25 ns para 1 MHz).',
  },
});

export const fmAntenna = defineComponent({
  typeId: 'power.fm-antenna',
  version: 1,
  name: 'Antena con emisoras FM',
  category: 'power',
  refPrefix: 'ANT',
  pins: [
    { id: 'ANT', label: 'Antena', kind: 'power', position: H1 },
    { id: 'GND', label: 'Tierra', kind: 'power', position: { x: 0, y: 6 } },
  ],
  properties: [
    { key: 'amplitude', label: 'Señal de cada emisora (pico)', type: 'number', unit: 'V', default: 1, min: 0, max: 1000 },
    { key: 'resistance', label: 'Resistencia de la antena', type: 'number', unit: 'Ω', default: 4700, min: 1, max: 1e9 },
    { key: 'carrier1', label: 'Emisora 1: frecuencia', type: 'number', unit: 'Hz', default: 10.7e6, min: 1e3, max: 1e9 },
    { key: 'audio1', label: 'Emisora 1: tono de audio', type: 'number', unit: 'Hz', default: 5000, min: 1, max: 1e5 },
    { key: 'carrier2', label: 'Emisora 2: frecuencia (0 = ninguna)', type: 'number', unit: 'Hz', default: 0, min: 0, max: 1e9 },
    { key: 'audio2', label: 'Emisora 2: tono de audio', type: 'number', unit: 'Hz', default: 2000, min: 1, max: 1e5 },
    { key: 'deviation', label: 'Desviación de frecuencia', type: 'number', unit: 'Hz', default: 75_000, min: 0, max: 1e8 },
  ],
  valueProperty: 'carrier1',
  symbol: {
    width: 3,
    height: 6,
    shapes: [
      ...antennaMast,
      ...waves,
      line(0, 0, 0, 1.5),
      { type: 'circle', x: 0, y: 3, radius: 1.5 },
      text(0, 3, 'FM', 9),
      line(0, 4.5, 0, 6),
      line(-1, 6, 1, 6),
      line(-0.6, 6.4, 0.6, 6.4),
    ],
  },
  models: analog('FMANT'),
  docs: {
    description:
      'Antena que recibe una o dos emisoras de FM: amplitud constante y frecuencia que oscila ± la desviación al ritmo del tono de audio, amplitud · sen(2π·f_portadora·t + (Δf/f_audio)·sen(2π·f_audio·t)). La FM comercial va de 88 a 108 MHz, demasiado alta para simular cómodamente en el navegador; por eso la emisora por defecto está en 10,7 MHz, la frecuencia intermedia de los receptores de FM. Usa un paso de unos 3 ns.',
  },
});

export const earphone = defineComponent({
  typeId: 'actuator.earphone',
  version: 1,
  name: 'Auricular',
  category: 'actuator',
  refPrefix: 'AUR',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: H1 },
    { id: '2', label: '2', kind: 'passive', position: H2 },
  ],
  properties: [{ key: 'resistance', label: 'Impedancia', type: 'number', unit: 'Ω', default: 2000, min: 1, max: 1e7 }],
  valueProperty: 'resistance',
  symbol: {
    width: 6,
    height: 4,
    shapes: [
      line(0, 0, 2, 0, 2, -1),
      line(6, 0, 4, 0, 4, -1),
      { type: 'rect', x: 1.6, y: -2.2, width: 2.8, height: 1.2 },
      line(1.6, -2.2, 1, -3.2, 5, -3.2, 4.4, -2.2),
    ],
  },
  models: analog('EARPHONE'),
  docs: {
    description:
      'Auricular (audífono) de alta impedancia, como los de las radios de galena: eléctricamente es una resistencia. Sus resultados muestran la tensión que recibe, que es el sonido que se oiría.',
  },
});

export const RADIO_PARTS = [variableCapacitor, amAntenna, fmAntenna, earphone] as const;
