import type { BoardSpec } from '@elab/arduino';
import { t } from '../app/i18n';
import { LOOP_BLOCK, SETUP_BLOCK, type BlockLink, type BlockState, type BlockVariable, type WorkspaceState } from './state';

export interface BlocksExample {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly workspace: WorkspaceState;
}

type Fields = Readonly<Record<string, unknown>>;
type Input = number | string | BlockState | readonly BlockState[];

/** Bloque con sus huecos: un número o un texto sueltos son el valor de relleno; una lista, una pila. */
function b(type: string, fields: Fields = {}, inputs: Readonly<Record<string, Input>> = {}, extraState?: unknown): BlockState {
  const links = Object.entries(inputs).flatMap(([name, v]): [string, BlockLink][] => {
    if (typeof v === 'number') return [[name, { shadow: { type: 'math_number', fields: { NUM: v } } }]];
    if (typeof v === 'string') return [[name, { shadow: { type: 'text', fields: { TEXT: v } } }]];
    const block = Array.isArray(v) ? stack(v as readonly BlockState[]) : (v as BlockState);
    return block ? [[name, { block }]] : [];
  });
  return { type, fields, inputs: Object.fromEntries(links), ...(extraState === undefined ? {} : { extraState }) };
}

function stack(blocks: readonly BlockState[]): BlockState | undefined {
  return blocks.reduceRight<BlockState | undefined>((next, block) => (next ? { ...block, next: { block: next } } : block), undefined);
}

const note = (block: BlockState, text: string): BlockState => ({ ...block, icons: { comment: { text } } });

function program(setup: readonly BlockState[], loop: readonly BlockState[], variables: readonly BlockVariable[] = [], functions: readonly BlockState[] = []): WorkspaceState {
  // «Al encender» crece hacia abajo con lo que lleva dentro: se deja sitio para que no tape al siguiente.
  const below = 150 + setup.length * 60;
  return {
    blocks: {
      languageVersion: 0,
      blocks: [
        { ...b(SETUP_BLOCK, {}, { DO: setup }), id: 'al-encender', x: 24, y: 24, deletable: false },
        { ...b(LOOP_BLOCK, {}, { DO: loop }), id: 'por-siempre', x: 24, y: below, deletable: false },
        ...functions.map((f, i) => ({ ...f, x: 560, y: 24 + i * 320 })),
      ],
    },
    ...(variables.length > 0 ? { variables } : {}),
  };
}

const VAR = (id: string) => ({ VAR: { id } });
const get = (id: string) => b('variables_get', VAR(id));
const set = (id: string, value: Input) => b('variables_set', VAR(id), { VALUE: value });
const led = (pin: string, state: 'HIGH' | 'LOW') => b('elab_digital_write', { PIN: pin, STATE: state });
const wait = (seconds: number) => b('elab_wait', { UNIT: 'S' }, { TIME: seconds });
const compare = (a: Input, op: string, c: Input) => b('elab_compare', { OP: op }, { A: a, B: c });
const map = (v: Input, a: number, z: number, lo: number, hi: number) => b('elab_map', {}, { VALUE: v, FROM_LOW: a, FROM_HIGH: z, TO_LOW: lo, TO_HIGH: hi });
const print = (text: Input, end: 'NEWLINE' | 'SAME' = 'NEWLINE') => b('elab_serial_print', { END: end }, { TEXT: text });
const lcd = (text: Input, row: '1' | '2', column: number) => b('elab_lcd_print', { ROW: row }, { TEXT: text, COLUMN: column });

const unoExamples = (): BlocksExample[] => [
  {
    id: 'parpadeo',
    name: t('Parpadeo'),
    summary: t('El LED de la placa (pin 13) se enciende y se apaga cada segundo.'),
    workspace: program([], [led('13', 'HIGH'), wait(1), led('13', 'LOW'), wait(1)]),
  },
  {
    id: 'interruptor',
    name: t('Pulsador que enciende y apaga'),
    summary: t('Cada pulsación cambia el LED del pin 13. Pulsador entre el pin 2 y GND.'),
    workspace: program([], [b('controls_if', {}, { IF0: b('elab_button', { PIN: '2', WHEN: 'EDGE' }), DO0: [b('elab_toggle', { PIN: '13' })] })]),
  },
  {
    id: 'brillo',
    name: t('Brillo con potenciómetro'),
    summary: t('Un potenciómetro en A0 regula el brillo de un LED en el pin 9.'),
    workspace: program(
      [],
      [
        set('v-brillo', map(b('elab_analog_read', { PIN: 'A0' }), 0, 1023, 0, 255)),
        b('elab_analog_write', { PIN: '9' }, { VALUE: get('v-brillo') }),
        b('elab_every', { UNIT: 'S' }, { TIME: 0.5, DO: [print(get('v-brillo'))] }),
      ],
      [{ id: 'v-brillo', name: 'brillo' }],
    ),
  },
  {
    id: 'semaforo',
    name: t('Semáforo'),
    summary: t('Rojo en el pin 4, amarillo en el 3 y verde en el 2, con el amarillo parpadeando.'),
    workspace: program(
      [],
      [
        led('4', 'HIGH'),
        wait(3),
        led('4', 'LOW'),
        led('2', 'HIGH'),
        wait(3),
        led('2', 'LOW'),
        note(b('controls_repeat_ext', {}, { TIMES: 3, DO: [led('3', 'HIGH'), wait(0.3), led('3', 'LOW'), wait(0.3)] }), 'El amarillo avisa antes del rojo.'),
      ],
    ),
  },
  {
    id: 'servo',
    name: t('Servo con potenciómetro'),
    summary: t('El servo del pin 9 sigue al potenciómetro de A0.'),
    workspace: program([], [b('elab_servo', { PIN: '9' }, { ANGLE: map(b('elab_analog_read', { PIN: 'A0' }), 0, 1023, 0, 180) }), b('elab_wait', { UNIT: 'MS' }, { TIME: 20 })]),
  },
  {
    id: 'alarma',
    name: t('Alarma de distancia'),
    summary: t('HC-SR04 con TRIG en 9 y ECHO en 10; el zumbador del pin 8 pita si algo está a menos de 20 cm.'),
    workspace: program(
      [],
      [
        set('v-distancia', b('elab_distance', { TRIG: '9', ECHO: '10' })),
        print('Distancia: ', 'SAME'),
        print(get('v-distancia')),
        b('controls_if', {}, { IF0: compare(get('v-distancia'), 'LT', 20), DO0: [b('elab_tone', { PIN: '8' }, { FREQUENCY: 880, MS: 100 })] }),
        wait(0.2),
      ],
      [{ id: 'v-distancia', name: 'distancia' }],
    ),
  },
  {
    id: 'termometro',
    name: t('Termómetro con LCD'),
    summary: t('DHT11 en el pin 2 y pantalla LCD 16x2 por I2C (SDA a A4 y SCL a A5).'),
    workspace: program(
      [lcd('Temperatura', '1', 1), lcd('Humedad', '2', 1)],
      [
        b('elab_every', { UNIT: 'S' }, {
          TIME: 2,
          DO: [
            lcd(b('elab_dht', { WHAT: 'TEMPERATURE', MODEL: 'DHT11', PIN: '2' }), '1', 12),
            lcd(b('elab_dht', { WHAT: 'HUMIDITY', MODEL: 'DHT11', PIN: '2' }), '2', 12),
          ],
        }),
      ],
    ),
  },
  {
    id: 'funcion',
    name: t('Función con parámetro'),
    summary: t('El LED de la placa da 1, 2 y 3 destellos con una función propia.'),
    workspace: program(
      [],
      [
        b('controls_for', VAR('v-vuelta'), {
          FROM: 1,
          TO: 3,
          BY: 1,
          DO: [b('procedures_callnoreturn', {}, { ARG0: get('v-vuelta') }, { name: 'destellos', params: ['veces'] }), wait(1)],
        }),
      ],
      [
        { id: 'v-vuelta', name: 'vuelta' },
        { id: 'v-veces', name: 'veces' },
      ],
      [
        b(
          'procedures_defnoreturn',
          { NAME: 'destellos' },
          { STACK: [b('controls_repeat_ext', {}, { TIMES: get('v-veces'), DO: [led('13', 'HIGH'), wait(0.2), led('13', 'LOW'), wait(0.2)] })] },
          { params: [{ name: 'veces', id: 'v-veces' }] },
        ),
      ],
    ),
  },
];

const attinyExamples = (): BlocksExample[] => [
  {
    id: 'parpadeo',
    name: t('Parpadeo'),
    summary: t('Un LED en PB1 se enciende y apaga cada medio segundo.'),
    workspace: program([], [led('1', 'HIGH'), wait(0.5), led('1', 'LOW'), wait(0.5)]),
  },
  {
    id: 'brillo',
    name: t('Brillo con potenciómetro'),
    summary: t('Un potenciómetro en PB2 regula el brillo de un LED en PB0.'),
    workspace: program([], [b('elab_analog_write', { PIN: '0' }, { VALUE: map(b('elab_analog_read', { PIN: 'A1' }), 0, 1023, 0, 255) })]),
  },
];

/** Programas de bloques ya hechos, con los pines de la placa. */
export const blocksExamples = (board: BoardSpec): readonly BlocksExample[] => (board.mcu === 'attiny85' ? attinyExamples() : unoExamples());
