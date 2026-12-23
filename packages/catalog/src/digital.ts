import { defineComponent, type ConnectionRule, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { line, text } from './shapes.js';

/**
 * Componentes digitales, con símbolos rectangulares IEC 60617 (el «&» de la AND, «≥1» de
 * la OR, «=1» de la XOR). Los simula el motor digital por eventos con lógica 0/1/X/Z.
 */

export const digital = (element: string, extra: Record<string, unknown> = {}) => ({ digital: { kind: 'digital', element, ...extra } }) as const;

export const input = (id: string, x: number, y: number, label = id): PinDef => ({ id, label, kind: 'digital-in', position: { x, y } });
export const output = (id: string, x: number, y: number, label = id): PinDef => ({ id, label, kind: 'digital-out', position: { x, y } });

/** Entradas obligatorias (al aire serían X); dos salidas no pueden ir a la misma red. */
export function rules(required: readonly string[], optional: readonly string[], outputs: readonly string[]): ConnectionRule[] {
  return [
    ...required.map((pinId) => ({ pinId, required: true })),
    ...optional.map((pinId) => ({ pinId, optional: true })),
    ...outputs.map((pinId) => ({ pinId, optional: true, forbidKinds: ['digital-out'] as const })),
  ];
}

/** Círculo de negación en la salida. */
const bubble = (x: number, y: number): SymbolShape => ({ type: 'circle', x, y, radius: 0.3 });

function gateSymbol(label: string, inverted: boolean): { width: number; height: number; shapes: SymbolShape[] } {
  return {
    width: 6,
    height: 4,
    shapes: [
      { type: 'rect', x: 1, y: -1, width: 4, height: 4 },
      line(0, 0, 1, 0),
      line(0, 2, 1, 2),
      ...(inverted ? [bubble(5.3, 1), line(5.6, 1, 6, 1)] : [line(5, 1, 6, 1)]),
      text(3, 1, label, 12),
    ],
  };
}

const TWO_INPUT_GATES = [
  { op: 'AND', id: 'and', name: 'Compuerta AND', label: '&', inverted: false, doc: 'La salida vale 1 solo si A y B valen 1.' },
  { op: 'OR', id: 'or', name: 'Compuerta OR', label: '≥1', inverted: false, doc: 'La salida vale 1 si A o B (o las dos) valen 1.' },
  { op: 'NAND', id: 'nand', name: 'Compuerta NAND', label: '&', inverted: true, doc: 'AND negada: la salida vale 0 solo si A y B valen 1.' },
  { op: 'NOR', id: 'nor', name: 'Compuerta NOR', label: '≥1', inverted: true, doc: 'OR negada: la salida vale 1 solo si A y B valen 0.' },
  { op: 'XOR', id: 'xor', name: 'Compuerta XOR', label: '=1', inverted: false, doc: 'O exclusiva: la salida vale 1 si A y B son distintas.' },
  { op: 'XNOR', id: 'xnor', name: 'Compuerta XNOR', label: '=1', inverted: true, doc: 'XOR negada: la salida vale 1 si A y B son iguales.' },
] as const;

export const GATES = TWO_INPUT_GATES.map((g) =>
  defineComponent({
    typeId: `logic.${g.id}`,
    version: 1,
    name: g.name,
    category: 'digital',
    refPrefix: 'U',
    pins: [input('A', 0, 0), input('B', 0, 2), output('Y', 6, 1)],
    properties: [],
    symbol: gateSymbol(g.label, g.inverted),
    connectionRules: rules(['A', 'B'], [], ['Y']),
    models: digital('GATE', { op: g.op }),
    docs: { description: `${g.doc} Retardo de 10 ns.` },
  }),
);

export const notGate = defineComponent({
  typeId: 'logic.not',
  version: 1,
  name: 'Inversor (NOT)',
  category: 'digital',
  refPrefix: 'U',
  pins: [input('A', 0, 0), output('Y', 6, 0)],
  properties: [],
  symbol: {
    width: 6,
    height: 2,
    shapes: [{ type: 'rect', x: 1.5, y: -1, width: 3, height: 2 }, line(0, 0, 1.5, 0), bubble(4.8, 0), line(5.1, 0, 6, 0), text(3, 0, '1', 12)],
  },
  connectionRules: rules(['A'], [], ['Y']),
  models: digital('GATE', { op: 'NOT' }),
  docs: { description: 'La salida es la negación de la entrada. Retardo de 10 ns.' },
});

const initialProperty = { key: 'initial', label: 'Estado inicial de Q', type: 'enum', default: '0', options: ['0', '1'] } as const;

/** Biestable: cuerpo 1..7 × -1..5, entradas a la izquierda, Q y Q̅ a la derecha, S arriba y R abajo. */
function flipFlopSymbol(title: string, left: readonly { y: number; label: string; clock?: boolean }[], withSetReset: boolean): { width: number; height: number; shapes: SymbolShape[] } {
  const shapes: SymbolShape[] = [{ type: 'rect', x: 1, y: -1, width: 6, height: 6 }, text(4, 2, title, 11), line(7, 0, 8, 0), line(7, 4, 8, 4), text(6.2, 0, 'Q', 10), text(6.2, 4, 'Q̅', 10)];
  for (const p of left) {
    shapes.push(line(0, p.y, 1, p.y));
    if (p.clock) shapes.push({ type: 'polygon', points: [1, p.y - 0.4, 1.6, p.y, 1, p.y + 0.4] });
    else shapes.push(text(1.8, p.y, p.label, 10));
  }
  if (withSetReset) shapes.push(line(4, -2, 4, -1), line(4, 5, 4, 6), text(4, -0.4, 'S', 9), text(4, 4.4, 'R', 9));
  return { width: 8, height: 8, shapes };
}

const flipFlopPins = (left: readonly PinDef[]): PinDef[] => [...left, input('S', 4, -2, 'S (puesta a 1)'), input('R', 4, 6, 'R (puesta a 0)'), output('Q', 8, 0), output('QN', 8, 4, 'Q̅')];

export const dFlipFlop = defineComponent({
  typeId: 'logic.d-flipflop',
  version: 1,
  name: 'Biestable D',
  category: 'digital',
  refPrefix: 'FF',
  pins: flipFlopPins([input('D', 0, 0), input('CLK', 0, 4)]),
  properties: [initialProperty],
  symbol: flipFlopSymbol('D', [{ y: 0, label: 'D' }, { y: 4, label: 'CLK', clock: true }], true),
  connectionRules: rules(['D', 'CLK'], ['S', 'R'], ['Q', 'QN']),
  models: digital('DFF'),
  docs: { description: 'En cada flanco de subida del reloj, Q toma el valor de D. S y R (activas a 1) fuerzan Q a 1 o a 0 sin esperar al reloj; sin conectar quedan inactivas.' },
});

export const tFlipFlop = defineComponent({
  typeId: 'logic.t-flipflop',
  version: 1,
  name: 'Biestable T',
  category: 'digital',
  refPrefix: 'FF',
  pins: flipFlopPins([input('T', 0, 0), input('CLK', 0, 4)]),
  properties: [initialProperty],
  symbol: flipFlopSymbol('T', [{ y: 0, label: 'T' }, { y: 4, label: 'CLK', clock: true }], true),
  connectionRules: rules(['T', 'CLK'], ['S', 'R'], ['Q', 'QN']),
  models: digital('TFF'),
  docs: { description: 'En cada flanco de subida del reloj, Q cambia si T vale 1 y se mantiene si vale 0. Con T a 1 divide la frecuencia del reloj entre dos.' },
});

export const jkFlipFlop = defineComponent({
  typeId: 'logic.jk-flipflop',
  version: 1,
  name: 'Biestable JK',
  category: 'digital',
  refPrefix: 'FF',
  pins: flipFlopPins([input('J', 0, 0), input('CLK', 0, 2), input('K', 0, 4)]),
  properties: [initialProperty],
  symbol: flipFlopSymbol(
    'JK',
    [
      { y: 0, label: 'J' },
      { y: 2, label: 'CLK', clock: true },
      { y: 4, label: 'K' },
    ],
    true,
  ),
  connectionRules: rules(['J', 'K', 'CLK'], ['S', 'R'], ['Q', 'QN']),
  models: digital('JKFF'),
  docs: { description: 'En cada flanco de subida: J=K=0 mantiene, J=1 pone Q a 1, K=1 la pone a 0 y J=K=1 la invierte.' },
});

export const srLatch = defineComponent({
  typeId: 'logic.sr-latch',
  version: 1,
  name: 'Biestable SR',
  category: 'digital',
  refPrefix: 'FF',
  pins: [input('S', 0, 0), input('R', 0, 4), output('Q', 8, 0), output('QN', 8, 4, 'Q̅')],
  properties: [initialProperty],
  symbol: flipFlopSymbol(
    'SR',
    [
      { y: 0, label: 'S' },
      { y: 4, label: 'R' },
    ],
    false,
  ),
  connectionRules: rules(['S', 'R'], [], ['Q', 'QN']),
  models: digital('SRLATCH'),
  docs: { description: 'Biestable asíncrono con compuertas NOR: S=1 pone Q a 1, R=1 la pone a 0 y S=R=0 la mantiene. S=R=1 es la combinación prohibida: Q y Q̅ valen 0.' },
});

export const counter4 = defineComponent({
  typeId: 'logic.counter-4bit',
  version: 1,
  name: 'Contador binario de 4 bits',
  category: 'digital',
  refPrefix: 'U',
  pins: [input('CLK', 0, 0), input('EN', 0, 2), input('CLR', 0, 4), output('Q0', 10, 0), output('Q1', 10, 2), output('Q2', 10, 4), output('Q3', 10, 6), output('CO', 10, 8)],
  properties: [],
  symbol: {
    width: 10,
    height: 10,
    shapes: [
      { type: 'rect', x: 1, y: -1, width: 8, height: 10 },
      text(5, 7.4, 'CTR4', 11),
      line(0, 0, 1, 0),
      { type: 'polygon', points: [1, -0.4, 1.6, 0, 1, 0.4] },
      line(0, 2, 1, 2),
      text(2.2, 2, 'EN', 9),
      line(0, 4, 1, 4),
      text(2.4, 4, 'CLR', 9),
      ...[0, 1, 2, 3].flatMap((i) => [line(9, 2 * i, 10, 2 * i), text(7.9, 2 * i, `Q${i}`, 9)]),
      line(9, 8, 10, 8),
      text(7.9, 8, 'CO', 9),
    ],
  },
  connectionRules: rules(['CLK'], ['EN', 'CLR'], ['Q0', 'Q1', 'Q2', 'Q3', 'CO']),
  models: digital('COUNTER4'),
  docs: {
    description:
      'Cuenta de 0 a 15 en cada flanco de subida del reloj mientras EN vale 1 (sin conectar, EN vale 1). CLR=1 lo pone a 0 al instante. CO vale 1 en la cuenta 15 para encadenar contadores.',
  },
});

export const logicSwitch = defineComponent({
  typeId: 'logic.input',
  version: 1,
  name: 'Entrada lógica',
  category: 'digital',
  refPrefix: 'IN',
  pins: [output('Y', 4, 0)],
  properties: [{ key: 'value', label: 'Valor', type: 'enum', default: '0', options: ['0', '1'] }],
  valueProperty: 'value',
  symbol: { width: 4, height: 2, shapes: [{ type: 'rect', x: 0, y: -1, width: 3, height: 2 }, line(3, 0, 4, 0)] },
  connectionRules: rules([], [], ['Y']),
  models: digital('SWITCH'),
  docs: { description: 'Fija un 0 o un 1. Durante la simulación digital, un clic sobre ella cambia su valor.' },
});

export const clockSource = defineComponent({
  typeId: 'logic.clock',
  version: 1,
  name: 'Reloj',
  category: 'digital',
  refPrefix: 'CLK',
  pins: [output('Y', 5, 0)],
  properties: [{ key: 'frequency', label: 'Frecuencia', type: 'number', default: 1000, unit: 'Hz', min: 0.001, max: 10_000_000 }],
  valueProperty: 'frequency',
  symbol: {
    width: 5,
    height: 2,
    shapes: [{ type: 'rect', x: 0, y: -1, width: 4, height: 2 }, line(0.6, 0.5, 1.4, 0.5, 1.4, -0.5, 2.2, -0.5, 2.2, 0.5, 3, 0.5, 3, -0.5, 3.4, -0.5), line(4, 0, 5, 0)],
  },
  connectionRules: rules([], [], ['Y']),
  models: digital('CLOCK'),
  docs: { description: 'Onda cuadrada del 50 % que empieza en 0. Cada flanco de subida dispara los biestables y contadores conectados.' },
});

export const logicProbe = defineComponent({
  typeId: 'logic.probe',
  version: 1,
  name: 'Sonda lógica',
  category: 'digital',
  refPrefix: 'P',
  pins: [input('A', 0, 0)],
  properties: [],
  symbol: { width: 3, height: 2, shapes: [line(0, 0, 1, 0), { type: 'circle', x: 2, y: 0, radius: 1 }] },
  connectionRules: rules(['A'], [], []),
  models: digital('PROBE'),
  docs: { description: 'Muestra el nivel de la red: se ilumina con 1. Sus señales salen en la tabla de verdad y en el cronograma.' },
});

export const hexDisplay = defineComponent({
  typeId: 'logic.hex-display',
  version: 1,
  name: 'Visualizador hexadecimal',
  category: 'display',
  refPrefix: 'DSP',
  pins: [input('D0', 0, 0), input('D1', 0, 2), input('D2', 0, 4), input('D3', 0, 6)],
  properties: [],
  symbol: {
    width: 6,
    height: 8,
    shapes: [{ type: 'rect', x: 1, y: -1, width: 5, height: 8 }, ...[0, 1, 2, 3].flatMap((i) => [line(0, 2 * i, 1, 2 * i), text(1.8, 2 * i, `${i}`, 9)])],
  },
  connectionRules: rules(['D0', 'D1', 'D2', 'D3'], [], []),
  models: digital('HEX'),
  docs: { description: 'Muestra en hexadecimal (0 a F) el número binario de sus cuatro entradas; D0 es el bit menos significativo.' },
});

export const DIGITAL_COMPONENTS = [...GATES, notGate, dFlipFlop, tFlipFlop, jkFlipFlop, srLatch, counter4, logicSwitch, clockSource, logicProbe, hexDisplay] as const;
