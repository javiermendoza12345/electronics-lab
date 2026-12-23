import { defineComponent, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { HEATSINK } from './heatsink.js';
import { arrow, line, text } from './shapes.js';

/** Control de cargas de alterna (tiristor, triac, optoacopladores) y energía (batería y panel solar). */

const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;
const pin = (id: string, x: number, y: number, label: string): PinDef => ({ id, label, kind: 'passive', position: { x, y } });
const triangle = (points: number[]): SymbolShape => ({ type: 'polygon', points, filled: true });

export const thyristor = defineComponent({
  typeId: 'semiconductor.thyristor',
  version: 1,
  name: 'Tiristor (SCR)',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [pin('A', 0, 0, 'Ánodo'), pin('K', 6, 0, 'Cátodo'), pin('G', 5, 2, 'Puerta')],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: 'BT151', options: ['BT151', '2N5064'] }, HEATSINK],
  valueProperty: 'model',
  symbol: { width: 6, height: 3, shapes: [line(0, 0, 2.2, 0), triangle([2.2, -1, 2.2, 1, 3.8, 0]), line(3.8, -1, 3.8, 1), line(3.8, 0, 6, 0), line(3.8, 0.3, 5, 1.2, 5, 2)] },
  models: analog('SCR'),
  docs: {
    description:
      'Diodo que no conduce hasta que recibe un pulso en la puerta; después sigue conduciendo sin ella, hasta que su corriente cae por debajo de la de mantenimiento. En continua hace de memoria (alarmas); en alterna se apaga solo en cada semiciclo. No modela el disparo por exceso de tensión ni por dV/dt.',
  },
});

export const triac = defineComponent({
  typeId: 'semiconductor.triac',
  version: 1,
  name: 'Triac',
  category: 'semiconductor',
  refPrefix: 'Q',
  pins: [pin('MT2', 0, 0, 'MT2'), pin('MT1', 6, 0, 'MT1'), pin('G', 5, 2, 'Puerta')],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: 'BT136', options: ['BT136', 'BTA16', 'MAC97A8'] }, HEATSINK],
  valueProperty: 'model',
  symbol: {
    width: 6,
    height: 3,
    shapes: [line(0, 0, 2.2, 0), line(2.2, -1.3, 2.2, 1.3), line(3.8, -1.3, 3.8, 1.3), triangle([2.2, -1.2, 2.2, -0.1, 3.8, -0.65]), triangle([3.8, 0.1, 3.8, 1.2, 2.2, 0.65]), line(3.8, 0, 6, 0), line(3.8, 0.9, 5, 1.4, 5, 2)],
  },
  models: analog('TRIAC'),
  docs: {
    description:
      'Interruptor para corriente alterna: conduce en los dos sentidos desde que la puerta recibe corriente (respecto a MT1) hasta que la corriente pasa por cero. Disparándolo antes o después en cada semiciclo se regula la potencia de una lámpara o un calefactor. No modela el disparo por exceso de tensión ni por dV/dt.',
  },
});

const optoBody = (output: readonly SymbolShape[]): SymbolShape[] => [
  { type: 'rect', x: 1, y: -1, width: 6, height: 6 },
  line(0, 0, 2.2, 0, 2.2, 1.3),
  triangle([1.6, 1.3, 2.8, 1.3, 2.2, 2.5]),
  line(1.6, 2.5, 2.8, 2.5),
  line(2.2, 2.5, 2.2, 4, 0, 4),
  ...arrow(3.1, 1.5, 4, 1.5, 0.3),
  ...arrow(3.1, 2.3, 4, 2.3, 0.3),
  ...output,
];

export const optocoupler = defineComponent({
  typeId: 'semiconductor.optocoupler',
  version: 1,
  name: 'Optoacoplador (PC817)',
  category: 'semiconductor',
  refPrefix: 'U',
  pins: [pin('A', 0, 0, 'Ánodo'), pin('K', 0, 4, 'Cátodo'), pin('C', 8, 0, 'Colector'), pin('E', 8, 4, 'Emisor')],
  properties: [{ key: 'ctr', label: 'Relación de transferencia (CTR)', type: 'number', unit: '%', default: 100, min: 1, max: 1000 }],
  symbol: { width: 8, height: 6, shapes: optoBody([line(4.7, 0.9, 4.7, 3.1), line(4.7, 1.5, 6, 0.6, 6, 0, 8, 0), line(6, 3.4, 6, 4, 8, 4), ...arrow(4.7, 2.5, 6, 3.4, 0.4)]) },
  models: analog('OPTO'),
  docs: {
    description:
      'Un LED infrarrojo y un fototransistor en la misma cápsula: la señal pasa con luz y los dos lados quedan aislados. La corriente de salida es la del LED por el CTR, hasta que el transistor se satura. El LED cae 1,2 V y necesita su resistencia. No modela la velocidad (unos 4 µs en uno real).',
  },
});

export const optotriac = defineComponent({
  typeId: 'semiconductor.optotriac',
  version: 1,
  name: 'Optotriac (MOC30xx)',
  category: 'semiconductor',
  refPrefix: 'U',
  pins: [pin('A', 0, 0, 'Ánodo'), pin('K', 0, 4, 'Cátodo'), pin('T2', 8, 0, 'MT2'), pin('T1', 8, 4, 'MT1')],
  properties: [{ key: 'model', label: 'Modelo', type: 'enum', default: 'MOC3021 (disparo inmediato)', options: ['MOC3021 (disparo inmediato)', 'MOC3041 (cruce por cero)'] }],
  symbol: { width: 8, height: 6, shapes: optoBody([line(4.6, 1.2, 6.8, 1.2), line(4.6, 2.8, 6.8, 2.8), triangle([4.7, 1.2, 5.6, 1.2, 5.15, 2.8]), triangle([5.8, 2.8, 6.7, 2.8, 6.25, 1.2]), line(5.7, 1.2, 5.7, 0, 8, 0), line(5.7, 2.8, 5.7, 4, 8, 4)]) },
  models: analog('OPTOTRIAC'),
  docs: {
    description:
      'Optoacoplador con salida de triac: deja que un Arduino dispare un triac conectado a la red sin tocarla. Con unos 10 mA en el LED conduce hasta el siguiente paso por cero. El MOC3041 espera a que la tensión esté cerca de cero, así que sirve para encender y apagar; para regular hace falta el MOC3021.',
  },
});

const plate = (y: number, half: number): SymbolShape => line(-half, y, half, y);

/** Los mismos nombres que BATTERY_TYPES de @elab/analog (una prueba lo comprueba). */
export const BATTERY_OPTIONS = ['AA alcalina (1,5 V)', 'AAA alcalina (1,5 V)', 'Pila de 9 V', 'Botón CR2032 (3 V)', 'AA NiMH (1,2 V)', 'Li-ion 18650 (3,7 V)', 'Plomo-ácido (12 V)'] as const;

const polar = [
  { id: '+', label: '+', kind: 'power', position: { x: 0, y: 0 }, polarity: '+' },
  { id: '-', label: '−', kind: 'power', position: { x: 0, y: 6 }, polarity: '-' },
] as const satisfies readonly PinDef[];

export const battery = defineComponent({
  typeId: 'power.battery',
  version: 1,
  name: 'Batería que se descarga',
  category: 'power',
  refPrefix: 'BT',
  pins: [...polar],
  properties: [
    { key: 'type', label: 'Tipo', type: 'enum', default: 'Pila de 9 V', options: BATTERY_OPTIONS },
    { key: 'cells', label: 'Pilas en serie', type: 'number', default: 1, min: 1, max: 100 },
    { key: 'charge', label: 'Carga inicial', type: 'number', unit: '%', default: 100, min: 0, max: 100 },
    { key: 'capacity', label: 'Capacidad (0 = la típica)', type: 'number', unit: 'mAh', default: 0, min: 0, max: 1e7 },
    { key: 'resistance', label: 'Resistencia interna (0 = la típica)', type: 'number', unit: 'Ω', default: 0, min: 0, max: 1e4 },
    { key: 'speed', label: 'Acelerar la descarga (×)', type: 'number', default: 1, min: 1, max: 1e6 },
  ],
  valueProperty: 'type',
  symbol: { width: 3, height: 6, shapes: [line(0, 0, 0, 2.1), plate(2.1, 1.2), plate(2.7, 0.6), plate(3.3, 1.2), plate(3.9, 0.6), line(0, 3.9, 0, 6), text(-1.1, 1.4, '+')] },
  models: analog('BATTERY'),
  docs: {
    description:
      'Pila o batería real: su tensión baja a medida que se gasta y cae con la corriente por su resistencia interna. Para ver la descarga, haz un transitorio de horas (paso de 10 s, por ejemplo) o acelérala. La pestaña «Consumo» dice cuánto durará. No modela la capacidad que se pierde con mucha corriente o con frío.',
  },
});

export const solarPanel = defineComponent({
  typeId: 'power.solar-panel',
  version: 1,
  name: 'Panel solar',
  category: 'power',
  refPrefix: 'PS',
  pins: [...polar],
  properties: [
    { key: 'voc', label: 'Tensión en vacío', type: 'number', unit: 'V', default: 7.2, min: 0.3, max: 1000 },
    { key: 'isc', label: 'Corriente de cortocircuito', type: 'number', unit: 'A', default: 0.2, min: 1e-6, max: 100 },
    { key: 'irradiance', label: 'Luz (sol pleno = 1000)', type: 'number', unit: 'W/m²', default: 1000, min: 0, max: 1500 },
  ],
  valueProperty: 'voc',
  symbol: {
    width: 3,
    height: 6,
    shapes: [{ type: 'rect', x: -1.4, y: 1, width: 2.8, height: 4 }, line(0, 0, 0, 2.7), plate(2.7, 0.9), plate(3.3, 0.45), line(0, 3.3, 0, 6), ...arrow(-2.6, 0.2, -1.6, 1.4, 0.35), ...arrow(-2.6, 1.6, -1.6, 2.8, 0.35), text(0.8, 1.8, '+')],
  },
  models: analog('SOLAR'),
  docs: {
    description:
      'Panel fotovoltaico: da una corriente proporcional a la luz y su tensión se desploma si se le pide más. Rinde el máximo hacia el 80 % de su tensión en vacío. Para cargar una batería ponle un diodo en serie, o de noche se descargará por él. No modela la temperatura ni las sombras parciales.',
  },
});

export const POWER_CONTROL_PARTS = [thyristor, triac, optocoupler, optotriac] as const;
export const ENERGY_PARTS = [battery, solarPanel] as const;
