import { defineComponent, type ComponentDefinition, type PinDef, type PropertyDef, type SymbolShape } from '@elab/component-sdk';
import { arc, line, text } from './shapes.js';

/**
 * Piezas de instalaciones eléctricas de casas y empresas, en baja tensión y alterna.
 *
 * Los valores por defecto son los de México: 127 V entre fase y neutro, 220 V entre fases y
 * 60 Hz; se pueden cambiar. La corriente baja: entrada arriba y salida abajo, con los polos a
 * dos cuadros para que los cables de una pieza a la siguiente salgan rectos.
 */

const analog = (element: string, extra: Readonly<Record<string, string>> = {}) => ({ ngspice: { kind: 'analog', element, ...extra }, mna: { kind: 'analog', element, ...extra } }) as const;
const pin = (id: string, x: number, y: number, label: string): PinDef => ({ id, label, kind: 'passive', position: { x, y } });
const circle = (x: number, y: number, radius: number): SymbolShape => ({ type: 'circle', x, y, radius });
const rect = (x: number, y: number, width: number, height: number): SymbolShape => ({ type: 'rect', x, y, width, height });
const optional = (...ids: string[]) => ids.map((pinId) => ({ pinId, optional: true as const }));

const closedProp = (label: string, initial: boolean): PropertyDef => ({ key: 'closed', label, type: 'boolean', default: initial });
const speedProp: PropertyDef = {
  key: 'speed',
  label: 'Rapidez del disparo por calor',
  description: 'Una sobrecarga real tarda minutos en disparar la protección; con 10 se ve diez veces antes. Con 1, el tiempo real.',
  type: 'number',
  unit: '×',
  default: 10,
  min: 1,
  max: 100,
};

/** Fallas que se pueden ensayar en un aparato. */
export const APPLIANCE_FAULTS = ['ninguna', 'cortocircuito', 'fase tocando la carcasa', 'fuga por humedad', 'persona tocando la fase'] as const;
const faultProp: PropertyDef = { key: 'fault', label: 'Falla que ensayar', type: 'enum', default: 'ninguna', options: [...APPLIANCE_FAULTS] };

// ───────────────────────── Acometida ─────────────────────────

function service(typeId: string, name: string, phases: number, description: string): ComponentDefinition {
  const ids = phases === 1 ? ['L'] : Array.from({ length: phases }, (_, i) => `L${i + 1}`);
  const right = 2 * (phases + 1);
  return defineComponent({
    typeId,
    version: 1,
    name,
    category: 'installation',
    refPrefix: 'AC',
    pins: [
      ...ids.map((id, i) => pin(id, 2 * i, 6, phases === 1 ? 'Fase' : `Fase ${i + 1}`)),
      pin('N', 2 * phases, 6, 'Neutro'),
      { id: 'PE', label: 'Tierra física', kind: 'power', position: { x: right, y: 6 }, ground: true },
    ],
    properties: [
      { key: 'voltage', label: 'Tensión de fase a neutro', type: 'number', unit: 'V', default: 127, min: 1, max: 480 },
      { key: 'frequency', label: 'Frecuencia', type: 'number', unit: 'Hz', default: 60, min: 1, max: 400 },
    ],
    valueProperty: 'voltage',
    symbol: {
      width: right,
      height: 6,
      shapes: [
        rect(-1, 0, right + 2, 4),
        circle(right / 2, 1.7, 1.1),
        line(...Array.from({ length: 13 }, (_, i) => [right / 2 - 0.7 + (1.4 * i) / 12, 1.7 - 0.5 * Math.sin((i / 12) * 2 * Math.PI)]).flat()),
        ...[...ids, 'N', 'PE'].flatMap((id, i) => [line(2 * i, 4, 2 * i, 6), text(2 * i, 3.4, id, 8)]),
      ],
    },
    models: analog('SERVICE'),
    connectionRules: optional('PE'),
    docs: { description },
  });
}

export const service1 = service('wiring.service-1ph', 'Acometida monofásica', 1, 'Entrada de la compañía a una casa pequeña: una fase, el neutro y la tierra física. Entre fase y neutro hay 127 V eficaces (180 V de pico) a 60 Hz. El neutro está unido a la tierra física aquí, y solo aquí.');
export const service2 = service('wiring.service-2ph', 'Acometida bifásica', 2, 'Entrada de una casa con cargas de 220 V (clima, bomba, regadera): dos fases, neutro y tierra física. De cada fase al neutro hay 127 V y entre las dos fases, 220 V, porque van desfasadas 120°.');
export const service3 = service('wiring.service-3ph', 'Acometida trifásica', 3, 'Entrada de un taller, un local o una empresa: tres fases desfasadas 120°, neutro y tierra física. 127 V de cada fase al neutro y 220 V entre fases (127 × √3). Para 440 V entre fases, pon 254 V de fase a neutro.');

// ───────────────────────── Tablero ─────────────────────────

/** Contacto de un polo: de (x, 0) a (x, 6), con la palanca abierta hacia la izquierda. */
const pole = (x: number): SymbolShape[] => [line(x, 0, x, 1.6), line(x - 0.9, 2, x, 4), line(x, 4, x, 6), circle(x, 1.6, 0.18)];
const breakerMark = (x: number): SymbolShape[] => [line(x - 0.25, 1.35, x + 0.25, 1.85), line(x + 0.25, 1.35, x - 0.25, 1.85), line(...arc(x, 4.75, 0.45, -90, 90, 8))];
const linkage = (poles: number): SymbolShape[] => (poles > 1 ? [line(-0.45, 3, 2 * (poles - 1) - 0.45, 3)] : []);

function breaker(poles: 1 | 2 | 3, rating: number, description: string): ComponentDefinition {
  return defineComponent({
    typeId: `wiring.breaker-${poles}p`,
    version: 1,
    name: `Termomagnético de ${poles} polo${poles > 1 ? 's' : ''}`,
    category: 'installation',
    refPrefix: 'QF',
    pins: Array.from({ length: poles }, (_, i) => [pin(`${2 * i + 1}`, 2 * i, 0, `Entrada ${i + 1}`), pin(`${2 * i + 2}`, 2 * i, 6, `Salida ${i + 1}`)]).flat(),
    properties: [{ key: 'rating', label: 'Corriente nominal', type: 'number', unit: 'A', default: rating, min: 0.5, max: 400 }, closedProp('Cerrado', true), speedProp],
    valueProperty: 'rating',
    symbol: { width: Math.max(2, 2 * (poles - 1)), height: 6, shapes: [...Array.from({ length: poles }, (_, i) => [...pole(2 * i), ...breakerMark(2 * i)]).flat(), ...linkage(poles)] },
    models: analog('BREAKER'),
    docs: { description },
  });
}

export const breaker1 = breaker(1, 15, 'Interruptor del centro de carga: protege el cable de un circuito de 127 V. Se dispara por calor si la corriente supera la nominal durante un rato y al instante en un cortocircuito. Va siempre en la fase, nunca en el neutro. Los de 15 A protegen cable del 14 AWG y los de 20 A, del 12 AWG.');
export const breaker2 = breaker(2, 30, 'Interruptor para un circuito de 220 V de dos fases: abre las dos a la vez, así el aparato no se queda con una fase viva.');
export const breaker3 = breaker(3, 30, 'Interruptor trifásico: abre las tres fases a la vez aunque la falla esté en una sola. Para un motor se elige de 2 a 2,5 veces su corriente nominal, porque tiene que aguantar el arranque.');

export const residual = defineComponent({
  typeId: 'wiring.rcd',
  version: 1,
  name: 'Interruptor diferencial (ICFT)',
  category: 'installation',
  refPrefix: 'ID',
  pins: [pin('L', 0, 0, 'Entrada de fase'), pin('N', 2, 0, 'Entrada de neutro'), pin('L2', 0, 6, 'Salida de fase'), pin('N2', 2, 6, 'Salida de neutro')],
  properties: [{ key: 'sensitivity', label: 'Sensibilidad', type: 'enum', default: '5 mA', options: ['5 mA', '30 mA', '300 mA'] }, closedProp('Cerrado', true)],
  valueProperty: 'sensitivity',
  symbol: { width: 2, height: 6, shapes: [...pole(0), ...pole(2), ...linkage(2), { type: 'polygon', points: arc(1, 4.9, 1, 0, 360, 24).map((v, i) => (i % 2 === 1 ? 4.9 + (v - 4.9) * 0.3 : 1 + (v - 1) * 1.5)) }] },
  models: analog('RCD'),
  docs: {
    description:
      'Protege a las personas: compara la corriente que sale por la fase con la que vuelve por el neutro y, si falta algo, corta en centésimas de segundo, porque esa corriente se está yendo a tierra, quizá a través de alguien. Con 5 mA (ICFT, GFCI) para contactos de baño, cocina y exteriores. No protege contra sobrecargas: lleva su termomagnético. El neutro de su salida no debe juntarse con otro.',
  },
});

export const busbar = defineComponent({
  typeId: 'wiring.busbar',
  version: 1,
  name: 'Barra de neutros o tierras',
  category: 'installation',
  refPrefix: 'BN',
  pins: Array.from({ length: 8 }, (_, i) => pin(`${i + 1}`, 2 * i, 0, `Borne ${i + 1}`)),
  properties: [{ key: 'use', label: 'Uso', type: 'enum', default: 'neutros', options: ['neutros', 'tierras'] }],
  valueProperty: 'use',
  connectionRules: optional(...Array.from({ length: 8 }, (_, i) => `${i + 1}`)),
  buses: [Array.from({ length: 8 }, (_, i) => `${i + 1}`)],
  symbol: { width: 14, height: 1, shapes: [line(0, 0, 14, 0), rect(-0.8, -0.6, 15.6, 1.2), ...Array.from({ length: 8 }, (_, i) => circle(2 * i, 0, 0.25))] },
  models: analog('BUS'),
  docs: { description: 'Barra de cobre del tablero con ocho bornes unidos entre sí. Usa una para los neutros y otra para las tierras: solo se juntan en la acometida.' },
});

// ───────────────────────── Apagadores y contactos ─────────────────────────

const terminal = (x: number, y: number): SymbolShape => circle(x, y, 0.22);

export const wallSwitch = defineComponent({
  typeId: 'wiring.switch-1way',
  version: 1,
  name: 'Apagador sencillo',
  category: 'installation',
  refPrefix: 'SA',
  pins: [pin('1', 0, 0, 'Fase'), pin('2', 6, 0, 'Retorno')],
  properties: [closedProp('Encendido', false)],
  symbol: { width: 6, height: 2, shapes: [line(0, 0, 1.6, 0), terminal(1.8, 0), line(2, -0.1, 4.2, -1.3), terminal(4.2, 0), line(4.4, 0, 6, 0)] },
  models: analog('WSWITCH', { contacts: 'sencillo' }),
  docs: { description: 'Apagador de pared de un solo lugar. Corta la fase, nunca el neutro: si cortara el neutro, el foco se apagaría pero seguiría con tensión y daría toque al cambiarlo. El cable que va del apagador al foco se llama retorno.' },
});

export const wallSwitch3 = defineComponent({
  typeId: 'wiring.switch-3way',
  version: 1,
  name: 'Apagador de tres vías (escalera)',
  category: 'installation',
  refPrefix: 'SA',
  pins: [pin('COM', 0, 0, 'Común'), pin('1', 6, -1, 'Viajero 1'), pin('2', 6, 1, 'Viajero 2')],
  properties: [closedProp('Palanca arriba', false)],
  symbol: { width: 6, height: 4, shapes: [line(0, 0, 1.6, 0), terminal(1.8, 0), line(2, -0.05, 4, -0.9), terminal(4.2, -1), terminal(4.2, 1), line(4.4, -1, 6, -1), line(4.4, 1, 6, 1), text(0.8, -0.7, 'C', 8)] },
  models: analog('WSWITCH', { contacts: 'escalera' }),
  docs: { description: 'Une el común con uno u otro viajero. Con dos se enciende y se apaga el mismo foco desde dos lugares, como los dos extremos de una escalera: la fase va al común del primero, los dos viajeros unen los apagadores y el común del segundo va al foco.' },
});

export const wallSwitch4 = defineComponent({
  typeId: 'wiring.switch-4way',
  version: 1,
  name: 'Apagador de cuatro vías',
  category: 'installation',
  refPrefix: 'SA',
  pins: [pin('A1', 0, -1, 'Viajero A1'), pin('A2', 0, 1, 'Viajero A2'), pin('B1', 6, -1, 'Viajero B1'), pin('B2', 6, 1, 'Viajero B2')],
  properties: [closedProp('Cruzado', false)],
  symbol: { width: 6, height: 4, shapes: [line(0, -1, 1.6, -1), line(0, 1, 1.6, 1), line(4.4, -1, 6, -1), line(4.4, 1, 6, 1), terminal(1.8, -1), terminal(1.8, 1), terminal(4.2, -1), terminal(4.2, 1), line(2, -1, 4, -1), line(2, 1, 4, 1), line(2.9, -0.4, 3.1, 0.4)] },
  models: analog('WSWITCH', { contacts: 'cruce' }),
  docs: { description: 'Cruza los dos viajeros. Se intercala entre dos apagadores de tres vías para mandar el mismo foco desde un tercer lugar, por ejemplo a mitad de un pasillo largo.' },
});

export const outlet = defineComponent({
  typeId: 'wiring.outlet',
  version: 1,
  name: 'Contacto con aparato',
  category: 'installation',
  refPrefix: 'TC',
  pins: [pin('L', 0, 0, 'Fase'), pin('N', 2, 0, 'Neutro'), pin('PE', 4, 0, 'Tierra física')],
  properties: [
    { key: 'appliance', label: 'Aparato', type: 'enum', default: 'televisor', options: ['cargador de celular', 'televisor', 'refrigerador', 'lavadora', 'plancha', 'horno de microondas', 'calefactor eléctrico', 'otro'] },
    { key: 'power', label: 'Potencia, si es otro', type: 'number', unit: 'W', default: 180, min: 1, max: 5000 },
    { key: 'plugged', label: 'Enchufado y encendido', type: 'boolean', default: false },
    faultProp,
  ],
  valueProperty: 'appliance',
  symbol: { width: 4, height: 6, shapes: [line(0, 0, 0, 1), line(2, 0, 2, 1), line(4, 0, 4, 1), rect(-1, 1, 6, 5), line(1, 2.2, 1, 3.6), line(3, 2.2, 3, 3.6), circle(2, 4.6, 0.45), text(0, 1.6, 'L', 7), text(2, 1.6, 'N', 7), text(4, 1.6, 'T', 7)] },
  models: analog('OUTLET'),
  docs: {
    description:
      'Contacto de pared de 127 V con tierra y un aparato que se enchufa durante la simulación. Se puede ensayar una falla: cortocircuito, la fase tocando la carcasa, una fuga por humedad o una persona tocando la fase, para ver qué protección actúa y cuál no. Para calcular un circuito se cuentan 180 VA por contacto.',
  },
});

export const lamp = defineComponent({
  typeId: 'wiring.lamp',
  version: 1,
  name: 'Foco de techo',
  category: 'installation',
  refPrefix: 'E',
  pins: [pin('1', 0, 0, 'Retorno (fase)'), pin('2', 2, 0, 'Neutro')],
  properties: [
    { key: 'power', label: 'Potencia', type: 'number', unit: 'W', default: 60, min: 0.5, max: 2000 },
    { key: 'voltage', label: 'Tensión nominal', type: 'number', unit: 'V', default: 127, min: 1, max: 480 },
  ],
  valueProperty: 'power',
  symbol: { width: 2, height: 6, shapes: [line(0, 0, 0, 2.6), line(2, 0, 2, 2.6), circle(1, 4, 1.7), line(-0.2, 2.8, 2.2, 5.2), line(2.2, 2.8, -0.2, 5.2)] },
  models: analog('LAMP'),
  docs: { description: 'Lámpara de alterna. Brilla según la potencia que recibe: con la mitad de la tensión da la cuarta parte. Conéctalo entre el retorno del apagador y el neutro. Dos focos de 127 V en serie quedan a media tensión; en paralelo, cada uno recibe la suya.' },
});

export const appliance = defineComponent({
  typeId: 'wiring.appliance',
  version: 1,
  name: 'Equipo fijo (220 V)',
  category: 'installation',
  refPrefix: 'EQ',
  pins: [pin('1', 0, 0, 'Fase 1'), pin('2', 2, 0, 'Fase 2 (o neutro)'), pin('PE', 4, 0, 'Tierra física')],
  properties: [
    { key: 'power', label: 'Potencia', type: 'number', unit: 'W', default: 1500, min: 1, max: 50000 },
    { key: 'voltage', label: 'Tensión nominal', type: 'number', unit: 'V', default: 220, min: 1, max: 480 },
    { key: 'pf', label: 'Factor de potencia', type: 'number', default: 0.9, min: 0.2, max: 1 },
    { key: 'plugged', label: 'Encendido', type: 'boolean', default: true },
    faultProp,
  ],
  valueProperty: 'power',
  symbol: { width: 4, height: 6, shapes: [line(0, 0, 0, 1), line(2, 0, 2, 1), line(4, 0, 4, 1), rect(-1, 1, 6, 5), line(0.2, 4.4, 1, 2.8, 1.8, 4.4, 2.6, 2.8, 3.4, 4.4), text(4, 1.6, 'T', 7)] },
  models: analog('APPLIANCE'),
  docs: { description: 'Aire acondicionado, bomba, regadera o cualquier equipo con conexión fija: se le dice su potencia, su tensión y su factor de potencia. A 220 V va entre dos fases; a 127 V, entre fase y neutro. Su carcasa va a tierra física.' },
});

// ───────────────────────── Fuerza y control ─────────────────────────

const moving = (x: number, closed = false): SymbolShape[] => (closed ? [line(x, 0, x, 2), line(x, 2, x + 0.7, 2), line(x + 0.6, 1.8, x, 4), line(x, 4, x, 6)] : [line(x, 0, x, 2), line(x - 0.9, 2.2, x, 4), line(x, 4, x, 6)]);
const terminalTexts = (names: readonly (readonly [string, number])[], y: number): SymbolShape[] => names.map(([name, x]) => text(x + 0.65, y, name, 6));

export const contactor = defineComponent({
  typeId: 'wiring.contactor',
  version: 1,
  name: 'Contactor',
  category: 'installation',
  refPrefix: 'KM',
  pins: [
    pin('A1', -4, 0, 'Bobina A1'),
    pin('A2', -4, 6, 'Bobina A2'),
    ...[1, 2, 3].flatMap((n) => [pin(`${2 * n - 1}`, 2 * n - 2, 0, `Entrada ${n}`), pin(`${2 * n}`, 2 * n - 2, 6, `Salida ${n}`)]),
    pin('13', 7, 0, 'Auxiliar NA 13'),
    pin('14', 7, 6, 'Auxiliar NA 14'),
    pin('21', 10, 0, 'Auxiliar NC 21'),
    pin('22', 10, 6, 'Auxiliar NC 22'),
  ],
  properties: [{ key: 'coil', label: 'Bobina', type: 'enum', default: '127 V', options: ['127 V', '220 V', '24 V'] }],
  valueProperty: 'coil',
  connectionRules: optional('1', '2', '3', '4', '5', '6', '13', '14', '21', '22'),
  symbol: {
    width: 14,
    height: 6,
    shapes: [
      line(-4, 0, -4, 2.2),
      rect(-5, 2.2, 2, 1.8),
      line(-4, 4, -4, 6),
      line(-3, 3.1, 10, 3.1),
      ...[0, 2, 4, 7].flatMap((x) => moving(x)),
      ...moving(10, true),
      ...terminalTexts([['A1', -4], ['1', 0], ['3', 2], ['5', 4], ['13', 7], ['21', 10]], 0.6),
      ...terminalTexts([['A2', -4], ['2', 0], ['4', 2], ['6', 4], ['14', 7], ['22', 10]], 5.5),
    ],
  },
  models: analog('CONTACTOR'),
  docs: { description: 'Interruptor que mueve una bobina: con poca corriente en A1 y A2 se conectan tres polos de fuerza. El auxiliar 13-14 se cierra con él y sirve para que se quede enclavado al soltar el botón; el 21-22 se abre y sirve para impedir que otro contactor entre a la vez. Se suelta si falta la tensión, y al volver la luz no arranca solo.' },
});

export const overloadRelay = defineComponent({
  typeId: 'wiring.overload',
  version: 1,
  name: 'Relé de sobrecarga',
  category: 'installation',
  refPrefix: 'FR',
  pins: [
    ...[1, 2, 3].flatMap((n) => [pin(`${2 * n - 1}`, 2 * n - 2, 0, `Entrada ${n}`), pin(`${2 * n}`, 2 * n - 2, 6, `Salida ${n}`)]),
    pin('95', 7, 0, 'Disparo NC 95'),
    pin('96', 7, 6, 'Disparo NC 96'),
    pin('97', 10, 0, 'Aviso NA 97'),
    pin('98', 10, 6, 'Aviso NA 98'),
  ],
  properties: [{ key: 'setting', label: 'Ajuste', type: 'number', unit: 'A', default: 6, min: 0.1, max: 200 }, speedProp],
  valueProperty: 'setting',
  connectionRules: optional('97', '98'),
  symbol: {
    width: 10,
    height: 6,
    shapes: [
      ...[0, 2, 4].map((x) => line(x, 0, x, 2.2, x - 0.5, 2.2, x - 0.5, 3.4, x, 3.4, x, 6)),
      rect(-1, 1.7, 5.7, 2.2),
      ...moving(7, true),
      ...moving(10),
      ...terminalTexts([['1', 0], ['3', 2], ['5', 4], ['95', 7], ['97', 10]], 0.6),
      ...terminalTexts([['2', 0], ['4', 2], ['6', 4], ['96', 7], ['98', 10]], 5.5),
    ],
  },
  models: analog('OVERLOAD'),
  docs: { description: 'Cuida el motor: se ajusta a su corriente nominal y, si toma más durante un rato (eje trabado, falta una fase), abre el contacto 95-96, que va en serie con la bobina del contactor. No corta la fuerza por sí mismo ni protege de un cortocircuito. Después se rearma a mano.' },
});

export const motor3 = defineComponent({
  typeId: 'wiring.motor-3ph',
  version: 1,
  name: 'Motor trifásico',
  category: 'installation',
  refPrefix: 'MT',
  pins: [pin('U', 0, 0, 'U'), pin('V', 2, 0, 'V'), pin('W', 4, 0, 'W'), pin('PE', 6, 0, 'Tierra física')],
  properties: [
    { key: 'power', label: 'Potencia', type: 'number', unit: 'HP', default: 2, min: 0.1, max: 200 },
    { key: 'voltage', label: 'Tensión entre fases', type: 'number', unit: 'V', default: 220, min: 24, max: 600 },
    { key: 'rpm', label: 'Velocidad nominal', type: 'number', unit: 'rpm', default: 1740, min: 100, max: 3600 },
  ],
  valueProperty: 'power',
  symbol: { width: 6, height: 9, shapes: [line(0, 0, 0, 2.8), line(2, 0, 2, 2), line(4, 0, 4, 2.8), line(6, 0, 6, 5, 5, 5), circle(2, 5, 3), text(2, 4.6, 'M', 16), text(2, 6.3, '3~', 10)] },
  models: analog('MOTOR3'),
  docs: { description: 'Motor de inducción de jaula de ardilla a plena carga. Al arrancar toma unas seis veces su corriente nominal durante un instante. Gira según el orden de las fases: cambiando dos cables cualesquiera gira al revés. Sin una fase, o con menos del 78 % de su tensión, no arranca: se queda zumbando y tomando corriente de arranque hasta que lo salva el relé de sobrecarga.' },
});

export const station = defineComponent({
  typeId: 'wiring.push-button',
  version: 1,
  name: 'Botón de arranque o paro',
  category: 'installation',
  refPrefix: 'SB',
  pins: [pin('1', 0, 0, '1'), pin('2', 0, 4, '2')],
  properties: [{ key: 'contact', label: 'Tipo', type: 'enum', default: 'arranque (NA)', options: ['arranque (NA)', 'paro (NC)'] }],
  valueProperty: 'contact',
  symbol: { width: 3, height: 4, shapes: [line(0, 0, 0, 1.2), circle(0, 1.2, 0.18), circle(0, 2.8, 0.18), line(0, 2.8, 0, 4), line(0.6, 0.9, 0.6, 3.1), line(0.6, 2, 1.8, 2), line(1.8, 1.4, 1.8, 2.6)] },
  models: analog('STATION'),
  docs: { description: 'Botón de una estación de mando: vuelve solo al soltarlo. El verde de arranque está abierto en reposo (NA) y cierra al pulsarlo. El rojo de paro está cerrado (NC) y abre: así, si se rompe su cable, la máquina se para en vez de quedarse sin paro.' },
});

export const pilot = defineComponent({
  typeId: 'wiring.pilot-light',
  version: 1,
  name: 'Luz piloto',
  category: 'installation',
  refPrefix: 'HL',
  pins: [pin('1', 0, 0, '1'), pin('2', 0, 4, '2')],
  properties: [
    { key: 'color', label: 'Color', type: 'enum', default: 'verde', options: ['verde', 'rojo', 'amarillo'] },
    { key: 'voltage', label: 'Tensión nominal', type: 'number', unit: 'V', default: 127, min: 1, max: 480 },
  ],
  valueProperty: 'color',
  symbol: { width: 2, height: 4, shapes: [line(0, 0, 0, 1), circle(0, 2, 1), line(0, 3, 0, 4), line(-0.7, 1.3, 0.7, 2.7), line(0.7, 1.3, -0.7, 2.7)] },
  models: analog('PILOT'),
  docs: { description: 'Señal luminosa de tablero de 1 W: verde, motor en marcha; rojo, falla o paro; amarillo, aviso.' },
});

export const INSTALLATION_PARTS: readonly ComponentDefinition[] = [service1, service2, service3, breaker1, breaker2, breaker3, residual, busbar, wallSwitch, wallSwitch3, wallSwitch4, outlet, lamp, appliance, station, pilot, contactor, overloadRelay, motor3];
