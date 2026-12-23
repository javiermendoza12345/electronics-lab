import type { BoardSpec } from '@elab/arduino';
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import { t } from '../app/i18n';
import { pinOptions, type PinKind } from './pins';
import { LOOP_BLOCK, SETUP_BLOCK } from './state';

/** Los bloques propios. Los de cuentas, bucles, variables y funciones son los de Blockly. */

const boards = new WeakMap<Blockly.Workspace, BoardSpec>();
let fallbackBoard: BoardSpec | null = null;

/** Placa del área de trabajo: de ella salen los pines de las listas. */
export function setBoard(workspace: Blockly.Workspace, board: BoardSpec): void {
  boards.set(workspace, board);
  fallbackBoard = board;
}

function boardOfWorkspace(workspace: Blockly.Workspace | null | undefined): BoardSpec | null {
  // El cajón de bloques es otra área de trabajo, que apunta a la principal.
  const target = workspace instanceof Blockly.WorkspaceSvg ? workspace.targetWorkspace : null;
  return (workspace && boards.get(workspace)) ?? (target && boards.get(target)) ?? fallbackBoard;
}

interface PinFieldConfig extends Blockly.FieldDropdownConfig {
  readonly kind?: PinKind;
}

/** Lista con los pines de la placa que sirven para el bloque. */
class PinField extends Blockly.FieldDropdown {
  constructor(kind: PinKind) {
    super(function (this: Blockly.FieldDropdown) {
      const board = boardOfWorkspace(this.getSourceBlock()?.workspace);
      const options = board ? pinOptions(board, kind) : [];
      return options.length > 0 ? options.map(([label, code]): [string, string] => [label, code]) : [['?', '0']];
    });
  }

  static override fromJson(options: PinFieldConfig): PinField {
    return new PinField(options.kind ?? 'digital');
  }
}

type Json = Record<string, unknown>;

const value = (name: string, check: string | readonly string[] = 'Number'): Json => ({ type: 'input_value', name, check });
const body = (name = 'DO'): Json => ({ type: 'input_statement', name });
const pin = (name = 'PIN', kind: PinKind = 'digital'): Json => ({ type: 'field_elab_pin', name, kind });
const choice = (name: string, options: readonly (readonly [string, string])[]): Json => ({ type: 'field_dropdown', name, options });
const line = { type: 'input_dummy' };

const ORDER = { previousStatement: null, nextStatement: null, inputsInline: true };
const number = { output: 'Number', inputsInline: true };
const truth = { output: 'Boolean', inputsInline: true };
const NUMERIC = ['Number', 'Boolean'];
const ANY = ['Number', 'Boolean', 'String'];

const UNITS = () => choice('UNIT', [[t('segundos'), 'S'], [t('milisegundos'), 'MS']]);
export const COLOR_NAMES = (): [string, string][] => [
  [t('rojo'), 'red'],
  [t('naranja'), 'orange'],
  [t('amarillo'), 'yellow'],
  [t('verde'), 'green'],
  [t('cian'), 'cyan'],
  [t('azul'), 'blue'],
  [t('morado'), 'purple'],
  [t('rosa'), 'pink'],
  [t('blanco'), 'white'],
  [t('apagado'), 'off'],
];

function definitions(): Json[] {
  return [
    { type: SETUP_BLOCK, message0: t('al encender la placa %1 %2'), args0: [line, body()], style: 'event_blocks', tooltip: t('Se hace una sola vez, al arrancar. En el código es setup().') },
    { type: LOOP_BLOCK, message0: t('por siempre %1 %2'), args0: [line, body()], style: 'event_blocks', tooltip: t('Se repite sin parar mientras la placa tiene corriente. En el código es loop().') },

    // Pines
    { type: 'elab_digital_write', message0: t('poner el pin %1 %2'), args0: [pin(), choice('STATE', [[t('encendido (HIGH)'), 'HIGH'], [t('apagado (LOW)'), 'LOW']])], ...ORDER, style: 'pin_blocks', tooltip: t('Da 5 V o 0 V en un pin: enciende o apaga un LED, un relé…') },
    { type: 'elab_digital_set', message0: t('poner el pin %1 encendido si %2'), args0: [pin(), value('VALUE', 'Boolean')], ...ORDER, style: 'pin_blocks', tooltip: t('Enciende el pin si la condición se cumple y lo apaga si no.') },
    { type: 'elab_toggle', message0: t('cambiar el pin %1 (encendido ↔ apagado)'), args0: [pin()], ...ORDER, style: 'pin_blocks', tooltip: t('Si estaba encendido lo apaga, y al revés.') },
    { type: 'elab_analog_write', message0: t('poner el pin %1 al nivel %2 (0 a 255)'), args0: [pin('PIN', 'pwm'), value('VALUE')], ...ORDER, style: 'pin_blocks', tooltip: t('Regula el brillo o la velocidad con PWM: 0 es apagado y 255, al máximo.') },
    { type: 'elab_digital_read', message0: t('¿el pin %1 está encendido?'), args0: [pin()], ...truth, style: 'pin_blocks', tooltip: t('Verdadero si llegan 5 V al pin.') },
    { type: 'elab_analog_read', message0: t('leer el pin analógico %1'), args0: [pin('PIN', 'analog')], ...number, style: 'pin_blocks', tooltip: t('Un número de 0 (0 V) a 1023 (5 V): un potenciómetro, una LDR…') },

    // Control
    { type: 'elab_wait', message0: t('esperar %1 %2'), args0: [value('TIME'), UNITS()], ...ORDER, style: 'loop_blocks', tooltip: t('Para el programa ese tiempo. Mientras tanto no lee pulsadores ni hace nada más.') },
    { type: 'elab_every', message0: t('cada %1 %2 hacer %3 %4'), args0: [value('TIME'), UNITS(), line, body()], ...ORDER, style: 'loop_blocks', tooltip: t('Ponlo dentro de «por siempre»: hace algo cada cierto tiempo sin parar el resto del programa.') },
    { type: 'elab_wait_until', message0: t('esperar hasta que %1'), args0: [value('BOOL', 'Boolean')], ...ORDER, style: 'loop_blocks', tooltip: t('Para el programa hasta que la condición se cumpla.') },
    { type: 'elab_millis', message0: t('milisegundos desde el encendido'), ...number, style: 'loop_blocks', tooltip: t('El tiempo que lleva encendida la placa.') },

    // Operaciones
    { type: 'elab_compare', message0: '%1 %2 %3', args0: [value('A', NUMERIC), choice('OP', [['=', 'EQ'], ['≠', 'NEQ'], ['<', 'LT'], ['≤', 'LTE'], ['>', 'GT'], ['≥', 'GTE']]), value('B', NUMERIC)], ...truth, style: 'logic_blocks', tooltip: t('Compara dos números.') },
    { type: 'elab_map', message0: t('convertir %1 de %2 – %3 a %4 – %5'), args0: [value('VALUE'), value('FROM_LOW'), value('FROM_HIGH'), value('TO_LOW'), value('TO_HIGH')], ...number, style: 'math_blocks', tooltip: t('Cambia de escala: por ejemplo, de la lectura de un potenciómetro (0 a 1023) a un ángulo (0 a 180).') },

    // Sensores
    { type: 'elab_button', message0: t('¿pulsador del pin %1 %2?'), args0: [pin(), choice('WHEN', [[t('apretado'), 'DOWN'], [t('recién apretado'), 'EDGE']])], ...truth, style: 'sensor_blocks', tooltip: t('Conecta el pulsador entre el pin y GND, sin resistencia: usa la que lleva dentro la placa. «Recién apretado» solo es verdadero una vez por pulsación.') },
    { type: 'elab_distance', message0: t('distancia en cm (HC-SR04) TRIG %1 ECHO %2'), args0: [pin('TRIG'), pin('ECHO')], ...number, style: 'sensor_blocks', tooltip: t('Mide con ultrasonidos. Si no hay nada delante, da 999.') },
    { type: 'elab_dht', message0: t('%1 del sensor %2 en el pin %3'), args0: [choice('WHAT', [[t('temperatura (°C)'), 'TEMPERATURE'], [t('humedad (%)'), 'HUMIDITY']]), choice('MODEL', [['DHT11', 'DHT11'], ['DHT22', 'DHT22']]), pin()], ...number, style: 'sensor_blocks', tooltip: t('El DHT11 da un dato nuevo cada segundo y el DHT22, cada dos.') },

    // Motores y sonido
    { type: 'elab_servo', message0: t('girar el servo del pin %1 a %2 grados'), args0: [pin(), value('ANGLE')], ...ORDER, style: 'actuator_blocks', tooltip: t('De 0 a 180 grados.') },
    { type: 'elab_motor', message0: t('motor con puente H EN %1 IN1 %2 IN2 %3 a velocidad %4'), args0: [pin('EN', 'pwm'), pin('IN1'), pin('IN2'), value('SPEED')], ...ORDER, style: 'actuator_blocks', tooltip: t('Para un L298N: de −255 (atrás a tope) a 255 (adelante a tope). Con 0 se para.') },
    { type: 'elab_tone', message0: t('tocar en el pin %1 la nota de %2 Hz durante %3 ms'), args0: [pin(), value('FREQUENCY'), value('MS')], ...ORDER, style: 'actuator_blocks', tooltip: t('Hace sonar un zumbador pasivo y espera a que termine la nota.') },
    { type: 'elab_tone_on', message0: t('sonido continuo en el pin %1 de %2 Hz'), args0: [pin(), value('FREQUENCY')], ...ORDER, style: 'actuator_blocks', tooltip: t('Suena hasta que se calle con el bloque «silenciar».') },
    { type: 'elab_no_tone', message0: t('silenciar el pin %1'), args0: [pin()], ...ORDER, style: 'actuator_blocks', tooltip: t('Para el sonido de ese pin.') },

    // Pantallas y luces
    { type: 'elab_lcd_print', message0: t('escribir en la LCD %1 en la fila %2 columna %3'), args0: [value('TEXT', ANY), choice('ROW', [['1', '1'], ['2', '2']]), value('COLUMN')], ...ORDER, style: 'display_blocks', tooltip: t('Pantalla LCD 16x2 con adaptador I2C: SDA a A4 y SCL a A5. Las columnas van de 1 a 16.') },
    { type: 'elab_lcd_clear', message0: t('borrar la LCD'), ...ORDER, style: 'display_blocks', tooltip: t('Deja la pantalla en blanco.') },
    { type: 'elab_lcd_address', message0: t('la LCD tiene la dirección %1'), args0: [choice('ADDRESS', [['0x27', '0x27'], ['0x3F', '0x3F'], ['0x20', '0x20']])], ...ORDER, style: 'display_blocks', tooltip: t('Solo hace falta si no es la 0x27. Vale para todo el programa.') },
    { type: 'elab_strip_set', message0: t('tira de LED del pin %1: LED %2 de color %3'), args0: [pin(), value('INDEX'), choice('COLOR', COLOR_NAMES())], ...ORDER, style: 'display_blocks', tooltip: t('Tira WS2812 (NeoPixel). El primer LED es el 1.') },
    { type: 'elab_strip_rgb', message0: t('tira de LED del pin %1: LED %2 rojo %3 verde %4 azul %5'), args0: [pin(), value('INDEX'), value('RED'), value('GREEN'), value('BLUE')], ...ORDER, style: 'display_blocks', tooltip: t('Mezcla de rojo, verde y azul, cada uno de 0 a 255.') },
    { type: 'elab_strip_all', message0: t('tira de LED del pin %1: todos de color %2'), args0: [pin(), choice('COLOR', COLOR_NAMES())], ...ORDER, style: 'display_blocks', tooltip: t('Pinta toda la tira. Con «apagado», la apaga.') },
    { type: 'elab_strip_length', message0: t('la tira del pin %1 tiene %2 LED'), args0: [pin(), { type: 'field_number', name: 'COUNT', value: 8, min: 1, max: 200, precision: 1 }], ...ORDER, style: 'display_blocks', tooltip: t('Solo hace falta si no son 8. Vale para todo el programa.') },

    // Puerto serie
    { type: 'elab_serial_print', message0: t('enviar al monitor serie %1 %2'), args0: [value('TEXT', ANY), choice('END', [[t('y saltar de línea'), 'NEWLINE'], [t('sin saltar de línea'), 'SAME']])], ...ORDER, style: 'serial_blocks', tooltip: t('El texto o el número aparece en la pestaña «Monitor serie».') },
    { type: 'elab_serial_available', message0: t('¿ha llegado algo por el puerto serie?'), ...truth, style: 'serial_blocks', tooltip: t('Verdadero si hay datos sin leer.') },
    { type: 'elab_serial_read', message0: t('número recibido por el puerto serie'), ...number, style: 'serial_blocks', tooltip: t('Lee el siguiente número que se haya escrito en el monitor serie.') },
  ];
}

let defined = false;

/** Registra los bloques. Se llama antes de crear la primera área de trabajo. */
export function defineBlocks(): void {
  if (defined) return;
  defined = true;
  Blockly.fieldRegistry.register('field_elab_pin', PinField);
  Blockly.defineBlocksWithJsonArray(definitions());
  // El de Blockly acepta también textos; aquí las variables guardan números (o verdadero/falso).
  extend('variables_set', (b) => b.getInput('VALUE')?.setCheck(NUMERIC));
  // «Si» está en la categoría Control: lleva su color.
  extend('controls_if', (b) => b.setStyle('loop_blocks'));
}

function extend(type: string, change: (block: Blockly.Block) => void): void {
  const definition = Blockly.Blocks[type] as { init: (this: Blockly.Block) => void };
  const init = definition.init;
  definition.init = function (this: Blockly.Block) {
    init.call(this);
    change(this);
  };
}
