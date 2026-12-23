import type { BoardSpec } from '@elab/arduino';
import * as Blockly from 'blockly/core';
import { t } from '../app/i18n';
import { pinOptions, type PinKind } from './pins';
import type { BlockLink, BlockState } from './state';

/** Cajón de bloques, por categorías como en Scratch, con huecos ya rellenos de un valor útil. */

type Fields = Readonly<Record<string, string | number>>;
type Inputs = Readonly<Record<string, BlockLink>>;

const num = (n: number): BlockLink => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const txt = (s: string): BlockLink => ({ shadow: { type: 'text', fields: { TEXT: s } } });
const put = (type: string, fields: Fields = {}, inputs: Inputs = {}): BlockLink => ({ block: { type, fields, inputs } });

const item = (type: string, fields: Fields = {}, inputs: Inputs = {}, extraState?: unknown) => ({ kind: 'block', type, fields, inputs, ...(extraState === undefined ? {} : { extraState }) });
const category = (name: string, style: string, contents: readonly unknown[]) => ({ kind: 'category', name, categorystyle: style, contents });

/** El pin pedido si la placa lo tiene; si no, el primero que sirva. */
function choosePin(board: BoardSpec, kind: PinKind, wanted: string): string {
  const options = pinOptions(board, kind);
  return (options.find(([, code]) => code === wanted) ?? options[0])?.[1] ?? '0';
}

export function toolboxFor(board: BoardSpec): Blockly.utils.toolbox.ToolboxDefinition {
  const d = (wanted: string) => choosePin(board, 'digital', wanted);
  const pwm = choosePin(board, 'pwm', '9');
  const analog = choosePin(board, 'analog', 'A0');
  const reading = put('elab_analog_read', { PIN: analog });
  // El ATtiny85 solo tiene las bibliotecas más pequeñas: ni puerto serie, ni servo, ni pantallas.
  const small = board.mcu === 'attiny85';

  const contents = [
    category(t('Pines'), 'pin_category', [
      item('elab_digital_write', { PIN: d('13'), STATE: 'HIGH' }),
      item('elab_toggle', { PIN: d('13') }),
      item('elab_digital_set', { PIN: d('13') }),
      item('elab_analog_write', { PIN: pwm }, { VALUE: num(128) }),
      item('elab_digital_read', { PIN: d('2') }),
      item('elab_analog_read', { PIN: analog }),
    ]),
    category(t('Control'), 'loop_category', [
      item('elab_wait', { UNIT: 'S' }, { TIME: num(1) }),
      item('elab_every', { UNIT: 'S' }, { TIME: num(1) }),
      item('elab_wait_until'),
      item('controls_if'),
      item('controls_if', {}, {}, { hasElse: true }),
      item('controls_repeat_ext', {}, { TIMES: num(10) }),
      item('controls_whileUntil', { MODE: 'WHILE' }),
      item('controls_for', {}, { FROM: num(1), TO: num(10), BY: num(1) }),
      item('controls_flow_statements', { FLOW: 'BREAK' }),
      item('elab_millis'),
    ]),
    category(t('Sensores'), 'sensor_category', [
      item('elab_button', { PIN: d('2'), WHEN: 'DOWN' }),
      item('elab_distance', { TRIG: d(small ? '3' : '9'), ECHO: d(small ? '4' : '10') }),
      ...(small ? [] : [item('elab_dht', { WHAT: 'TEMPERATURE', MODEL: 'DHT11', PIN: d('2') })]),
    ]),
    category(t('Motores y sonido'), 'actuator_category', [
      ...(small ? [] : [item('elab_servo', { PIN: d('9') }, { ANGLE: num(90) })]),
      item('elab_motor', { EN: choosePin(board, 'pwm', '5'), IN1: d(small ? '3' : '7'), IN2: d(small ? '4' : '8') }, { SPEED: num(200) }),
      item('elab_tone', { PIN: d(small ? '1' : '8') }, { FREQUENCY: num(440), MS: num(250) }),
      item('elab_tone_on', { PIN: d(small ? '1' : '8') }, { FREQUENCY: num(440) }),
      item('elab_no_tone', { PIN: d(small ? '1' : '8') }),
    ]),
    ...(small
      ? []
      : [
          category(t('Pantallas y luces'), 'display_category', [
            item('elab_lcd_print', { ROW: '1' }, { TEXT: txt(t('Hola')), COLUMN: num(1) }),
            item('elab_lcd_clear'),
            item('elab_lcd_address', { ADDRESS: '0x3F' }),
            item('elab_strip_set', { PIN: d('6'), COLOR: 'red' }, { INDEX: num(1) }),
            item('elab_strip_rgb', { PIN: d('6') }, { INDEX: num(1), RED: num(255), GREEN: num(80), BLUE: num(0) }),
            item('elab_strip_all', { PIN: d('6'), COLOR: 'off' }),
            item('elab_strip_length', { PIN: d('6'), COUNT: 16 }),
          ]),
          category(t('Puerto serie'), 'serial_category', [
            item('elab_serial_print', { END: 'NEWLINE' }, { TEXT: txt(t('Hola')) }),
            item('elab_serial_print', { END: 'NEWLINE' }, { TEXT: reading }),
            item('text', { TEXT: '' }),
            item('elab_serial_available'),
            item('elab_serial_read'),
          ]),
        ]),
    category(t('Operaciones'), 'math_category', [
      item('math_number', { NUM: 0 }),
      item('math_arithmetic', { OP: 'ADD' }, { A: num(1), B: num(1) }),
      item('elab_compare', { OP: 'GT' }, { A: num(0), B: num(50) }),
      item('logic_operation', { OP: 'AND' }),
      item('logic_negate'),
      item('logic_boolean', { BOOL: 'TRUE' }),
      item('elab_map', {}, { VALUE: reading, FROM_LOW: num(0), FROM_HIGH: num(1023), TO_LOW: num(0), TO_HIGH: num(255) }),
      item('math_random_int', {}, { FROM: num(1), TO: num(6) }),
      item('math_constrain', {}, { VALUE: num(50), LOW: num(0), HIGH: num(255) }),
      item('math_modulo', {}, { DIVIDEND: num(64), DIVISOR: num(10) }),
      item('math_round', { OP: 'ROUND' }, { NUM: num(3.1) }),
      item('math_single', { OP: 'ROOT' }, { NUM: num(9) }),
    ]),
    { kind: 'category', name: t('Variables'), categorystyle: 'variable_category', custom: 'VARIABLE' },
    { kind: 'category', name: t('Funciones'), categorystyle: 'procedure_category', custom: 'PROCEDURE' },
  ];
  return { kind: 'categoryToolbox', contents } as Blockly.utils.toolbox.ToolboxDefinition;
}

/** Bloques de una categoría normal del cajón: los usan las pruebas para comprobar que todos generan código. */
export function toolboxBlocks(board: BoardSpec): BlockState[] {
  const out: BlockState[] = [];
  const visit = (node: unknown): void => {
    const n = node as { readonly kind?: string; readonly contents?: readonly unknown[] };
    if (n.kind === 'block') out.push(node as BlockState);
    n.contents?.forEach(visit);
  };
  visit(toolboxFor(board));
  return out;
}

const zero = (): Blockly.serialization.blocks.ConnectionState => ({ shadow: { type: 'math_number', fields: { NUM: 0 } } });

/** Rellena con un número los huecos de «establecer» y de las llamadas a funciones. */
function filled(node: Blockly.utils.toolbox.FlyoutItemInfo): Blockly.utils.toolbox.FlyoutItemInfo {
  const block = node as Blockly.utils.toolbox.BlockInfo;
  if (block.type === 'variables_set') return { ...block, inputs: { VALUE: zero() } };
  const params = (block.extraState as { readonly params?: unknown } | undefined)?.params;
  if (!block.type?.startsWith('procedures_call') || !Array.isArray(params)) return node;
  return { ...block, inputs: Object.fromEntries(params.map((_, i) => [`ARG${i}`, zero()])) };
}

/** Variables y funciones: sus bloques dependen de las que haya creado el usuario. */
export function registerCategories(workspace: Blockly.WorkspaceSvg): void {
  workspace.registerToolboxCategoryCallback('VARIABLE', (w) => Blockly.Variables.flyoutCategory(w).map(filled));
  workspace.registerToolboxCategoryCallback('PROCEDURE', (w) => Blockly.Procedures.flyoutCategory(w).map(filled));
}
