import { defineComponent, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { digital, input, output, rules } from './digital.js';
import { line, text } from './shapes.js';

/** Bloques combinacionales: multiplexores, decodificadores y sumador, con los terminales de los 74HC reales. */

const TITLE = 11;
const PIN = 9;

/** Caja con los rótulos de sus terminales por dentro: izquierda, derecha y abajo. En las estrechas, el título va entre dos filas. */
function block(title: string, width: number, height: number, pins: readonly PinDef[], titleY = height / 2 - 1.5): { width: number; height: number; shapes: SymbolShape[] } {
  const right = width - 1;
  const bottom = height - 1;
  const lead = ({ position: { x, y }, label }: PinDef): SymbolShape[] => {
    const name = label.split(' ')[0] ?? label;
    if (x === 0) return [line(0, y, 1, y), text(2, y, name, PIN)];
    if (x === width) return [line(right, y, width, y), text(right - 1, y, name, PIN)];
    return [line(x, bottom, x, bottom + 1), text(x, bottom - 0.8, name, PIN)];
  };
  return { width, height: height + 1, shapes: [{ type: 'rect', x: 1, y: -1, width: width - 2, height }, text(width / 2, titleY, title, TITLE), ...pins.flatMap(lead)] };
}

const column = (make: typeof input, prefix: string, count: number, x: number, y0: number): PinDef[] => Array.from({ length: count }, (_, i) => make(`${prefix}${i}`, x, y0 + 2 * i));
const ids = (pins: readonly PinDef[]): string[] => pins.map((p) => p.id);

const ENABLE_LOW = 'E̅ (habilitación, activa a 0)';

const mux4Data = [...column(input, 'D', 4, 0, 0), input('S0', 2, 9), input('S1', 4, 9)];
const mux4Pins = [...mux4Data, input('E', 6, 9, ENABLE_LOW), output('Y', 8, 3)];

export const mux4 = defineComponent({
  typeId: 'logic.mux-4',
  version: 1,
  name: 'Multiplexor de 4 a 1',
  category: 'digital',
  refPrefix: 'U',
  pins: mux4Pins,
  properties: [],
  symbol: block('MUX', 8, 9, mux4Pins, 1),
  connectionRules: rules(ids(mux4Data), ['E'], ['Y']),
  models: digital('MUX4'),
  docs: { description: 'Lleva a Y la entrada D que eligen S1 y S0 (en binario, S0 es el bit menos significativo). Como medio 74HC153: con E̅ a 1, Y vale 0; sin conectar, E̅ queda habilitada.' },
});

const mux8Data = [...column(input, 'D', 8, 0, 0), input('S0', 2, 17), input('S1', 4, 17), input('S2', 6, 17)];
const mux8Pins = [...mux8Data, input('E', 8, 17, ENABLE_LOW), output('Y', 10, 6), output('YN', 10, 8, 'Y̅')];

export const mux8 = defineComponent({
  typeId: 'logic.mux-8',
  version: 1,
  name: 'Multiplexor de 8 a 1',
  category: 'digital',
  refPrefix: 'U',
  pins: mux8Pins,
  properties: [],
  symbol: block('MUX', 10, 17, mux8Pins),
  connectionRules: rules(ids(mux8Data), ['E'], ['Y', 'YN']),
  models: digital('MUX8'),
  docs: { description: 'Lleva a Y la entrada D que eligen S2, S1 y S0, y a Y̅ su negación, como el 74HC151. Con E̅ a 1, Y vale 0; sin conectar, E̅ queda habilitada. Con las D fijas a 0 o a 1 hace cualquier función de 3 variables.' },
});

const activeProperty = { key: 'active', label: 'La salida elegida vale', type: 'enum', default: '0', options: ['0', '1'] } as const;

const decoder4Address = column(input, 'A', 2, 0, 0);
const decoder4Outputs = column(output, 'Y', 4, 8, 0);
const decoder4Pins = [...decoder4Address, input('E', 0, 6, ENABLE_LOW), ...decoder4Outputs];

export const decoder4 = defineComponent({
  typeId: 'logic.decoder-2to4',
  version: 1,
  name: 'Decodificador de 2 a 4',
  category: 'digital',
  refPrefix: 'U',
  pins: decoder4Pins,
  properties: [activeProperty],
  symbol: block('DEC', 8, 8, decoder4Pins, 4),
  connectionRules: rules(ids(decoder4Address), ['E'], ids(decoder4Outputs)),
  models: digital('DECODER4'),
  docs: { description: 'Activa solo la salida cuyo número está en A1 y A0 (A0 es el bit menos significativo). La elegida vale 0 y las demás 1, como en medio 74HC139; con la propiedad en 1 es al revés (74HC239). Con E̅ a 1 no elige ninguna; sin conectar queda habilitado.' },
});

const decoder8Address = column(input, 'A', 3, 0, 0);
const decoder8Outputs = column(output, 'Y', 8, 10, 0);
const decoder8Enables = [input('E1', 0, 10, 'E̅1 (habilitación, activa a 0)'), input('E2', 0, 12, 'E̅2 (habilitación, activa a 0)'), input('E3', 0, 14, 'E3 (habilitación, activa a 1)')];
const decoder8Pins = [...decoder8Address, ...decoder8Enables, ...decoder8Outputs];

export const decoder8 = defineComponent({
  typeId: 'logic.decoder-3to8',
  version: 1,
  name: 'Decodificador de 3 a 8',
  category: 'digital',
  refPrefix: 'U',
  pins: decoder8Pins,
  properties: [activeProperty],
  symbol: block('DEC', 10, 16, decoder8Pins),
  connectionRules: rules(ids(decoder8Address), ids(decoder8Enables), ids(decoder8Outputs)),
  models: digital('DECODER8'),
  docs: { description: 'Activa solo la salida cuyo número está en A2, A1 y A0 (A0 es el bit menos significativo). La elegida vale 0 y las demás 1, como en el 74HC138; con la propiedad en 1 es al revés (74HC238). Funciona con E̅1 y E̅2 a 0 y E3 a 1; sin conectar quedan habilitadas.' },
});

const adderInputs = [...column(input, 'A', 4, 0, 0), ...column(input, 'B', 4, 0, 8)];
const adderOutputs = [...column(output, 'S', 4, 10, 4), output('CO', 10, 16, 'CO (acarreo de salida)')];
const adderPins = [...adderInputs, input('CI', 0, 16, 'CI (acarreo de entrada)'), ...adderOutputs];

export const adder4 = defineComponent({
  typeId: 'logic.adder-4bit',
  version: 1,
  name: 'Sumador de 4 bits',
  category: 'digital',
  refPrefix: 'U',
  pins: adderPins,
  properties: [],
  symbol: block('Σ', 10, 18, adderPins),
  connectionRules: rules(ids(adderInputs), ['CI'], ids(adderOutputs)),
  models: digital('ADDER4'),
  docs: { description: 'Suma dos números de 4 bits, A3…A0 y B3…B0, más el acarreo CI (sin conectar vale 0), como el 74HC283. El resultado sale en S3…S0 y CO vale 1 si pasa de 15. Une CO con el CI de otro para sumar 8 bits.' },
});

export const COMBINATIONAL_COMPONENTS = [mux4, mux8, decoder4, decoder8, adder4] as const;
