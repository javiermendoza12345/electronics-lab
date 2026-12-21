import { defineComponent, type PinDef, type PropertyDef } from '@elab/component-sdk';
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

interface AntennaSpec {
  readonly band: 'AM' | 'FM';
  readonly resistance: number;
  readonly carriers: readonly [number, number];
  readonly tones: readonly [number, number, number, number];
  /** Propiedad propia de la modulación: profundidad (AM) o desviación (FM). */
  readonly modulation: PropertyDef;
  readonly description: string;
}

/** Antena con una a cuatro emisoras y ruido de fondo: mástil sobre una fuente rotulada con la banda, y tierra. */
function antenna(spec: AntennaSpec) {
  const [c1, c2] = spec.carriers;
  const [a1, a2, a3, a4] = spec.tones;
  return defineComponent({
    typeId: `power.${spec.band.toLowerCase()}-antenna`,
    version: 1,
    name: `Antena con emisoras ${spec.band}`,
    category: 'power',
    refPrefix: 'ANT',
    pins: [
      { id: 'ANT', label: 'Antena', kind: 'power', position: H1 },
      { id: 'GND', label: 'Tierra', kind: 'power', position: { x: 0, y: 6 } },
    ],
    properties: [
      { key: 'amplitude', label: 'Señal de la emisora 1 (pico)', type: 'number', unit: 'V', default: 1, min: 0, max: 1000 },
      { key: 'resistance', label: 'Resistencia de la antena', type: 'number', unit: 'Ω', default: spec.resistance, min: 1, max: 1e9 },
      { key: 'carrier1', label: 'Emisora 1: frecuencia', type: 'number', unit: 'Hz', default: c1, min: 1e3, max: 1e9 },
      { key: 'audio1', label: 'Emisora 1: tono de audio', type: 'number', unit: 'Hz', default: a1, min: 1, max: 1e5 },
      { key: 'carrier2', label: 'Emisora 2: frecuencia (0 = ninguna)', type: 'number', unit: 'Hz', default: c2, min: 0, max: 1e9 },
      { key: 'audio2', label: 'Emisora 2: tono de audio', type: 'number', unit: 'Hz', default: a2, min: 1, max: 1e5 },
      { key: 'level2', label: 'Emisora 2: intensidad respecto a la 1', type: 'number', unit: '%', default: 100, min: 0, max: 10_000 },
      { key: 'carrier3', label: 'Emisora 3: frecuencia (0 = ninguna)', type: 'number', unit: 'Hz', default: 0, min: 0, max: 1e9 },
      { key: 'audio3', label: 'Emisora 3: tono de audio', type: 'number', unit: 'Hz', default: a3, min: 1, max: 1e5 },
      { key: 'level3', label: 'Emisora 3: intensidad respecto a la 1', type: 'number', unit: '%', default: 100, min: 0, max: 10_000 },
      { key: 'carrier4', label: 'Emisora 4: frecuencia (0 = ninguna)', type: 'number', unit: 'Hz', default: 0, min: 0, max: 1e9 },
      { key: 'audio4', label: 'Emisora 4: tono de audio', type: 'number', unit: 'Hz', default: a4, min: 1, max: 1e5 },
      { key: 'level4', label: 'Emisora 4: intensidad respecto a la 1', type: 'number', unit: '%', default: 100, min: 0, max: 10_000 },
      { key: 'noise', label: 'Ruido de fondo (eficaz)', type: 'number', unit: 'V', default: 0, min: 0, max: 1000 },
      spec.modulation,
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
        text(0, 3, spec.band, 9),
        line(0, 4.5, 0, 6),
        line(-1, 6, 1, 6),
        line(-0.6, 6.4, 0.6, 6.4),
      ],
    },
    models: analog(`${spec.band}ANT`),
    docs: { description: spec.description },
  });
}

export const amAntenna = antenna({
  band: 'AM',
  resistance: 22_000,
  carriers: [1e6, 1.5e6],
  tones: [1000, 3000, 2000, 4000],
  modulation: { key: 'depth', label: 'Profundidad de modulación', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  description:
    'Antena que recibe de una a cuatro emisoras de AM a la vez, cada una con su intensidad, y si se quiere ruido de fondo: cada una es una portadora modulada por un tono de audio, amplitud · (1 + m·sen(2π·f_audio·t)) · sen(2π·f_portadora·t). Se comporta como esas señales en serie con la resistencia de la antena, entre Antena y Tierra. Usa el análisis transitorio con un paso de al menos 20 puntos por ciclo de la portadora (25 ns para 1 MHz).',
});

export const fmAntenna = antenna({
  band: 'FM',
  resistance: 4700,
  carriers: [10.7e6, 0],
  tones: [5000, 2000, 8000, 12_000],
  modulation: { key: 'deviation', label: 'Desviación de frecuencia', type: 'number', unit: 'Hz', default: 75_000, min: 0, max: 1e8 },
  description:
    'Antena que recibe de una a cuatro emisoras de FM a la vez, cada una con su intensidad, y si se quiere ruido de fondo: amplitud constante y frecuencia que oscila ± la desviación al ritmo del tono de audio, amplitud · sen(2π·f_portadora·t + (Δf/f_audio)·sen(2π·f_audio·t)). La emisora por defecto está en 10,7 MHz, la frecuencia intermedia de los receptores de FM, con un paso de unos 3 ns. La FM comercial (de 88 a 108 MHz) pide pasos de 0,25 ns y más de un millón de puntos: se simula en la versión de escritorio, con ngspice nativo.',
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
