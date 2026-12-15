import { defineComponent, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { line, text } from './shapes.js';

/**
 * Placas Arduino con ATmega328P (Uno y Nano). El comportamiento lo da el motor AVR
 * (avr8js) co-simulado con el solver MNA: cada pin de E/S es un equivalente eléctrico
 * cuyo estado fija el programa. La correspondencia pin → puerto está en `@elab/arduino`.
 *
 * Los pines van cada 2 celdas para que cada uno tenga su propia zona de clic.
 */

const digital = (n: number, x: number, y: number): PinDef => ({ id: `D${n}`, label: `D${n}`, kind: 'digital-io', position: { x, y } });
const analogPin = (n: number, x: number, y: number, digitalCapable = true): PinDef => ({
  id: `A${n}`,
  label: `A${n}`,
  kind: digitalCapable ? 'digital-io' : 'analog-in',
  position: { x, y },
});
const power = (id: string, label: string, x: number, y: number): PinDef => ({ id, label, kind: 'power', position: { x, y } });
const ground = (id: string, x: number, y: number): PinDef => ({ id, label: 'GND', kind: 'power', position: { x, y }, ground: true });

/** Patillas cortas de cada pin hacia el cuerpo y su rótulo. */
function pinShapes(pins: readonly PinDef[], top: number, bottom: number): SymbolShape[] {
  return pins.flatMap((p) => {
    const atTop = p.position.y === top;
    const inner = atTop ? top + 1 : bottom - 1;
    const label = p.label.replace(/^D/, '');
    return [line(p.position.x, p.position.y, p.position.x, inner), text(p.position.x, atTop ? inner + 0.8 : inner - 0.8, label, 9)];
  });
}

/** Posición (coordenadas locales) del LED «L» y pin que lo enciende, igual en Uno y Nano. */
export const BOARD_LED = { x: 3, y: 3.6, pin: 'D13' } as const;

function board(width: number, height: number, title: string, pins: readonly PinDef[]): { width: number; height: number; shapes: SymbolShape[] } {
  return {
    width,
    height,
    shapes: [
      { type: 'rect', x: -1, y: 1, width: width + 2, height: height - 2 },
      // Conector USB, a la izquierda como en la placa real.
      { type: 'rect', x: -2, y: height / 2 - 2, width: 1, height: 3 },
      text(width / 2, height / 2 - 0.5, title, 12),
      text(width / 2, height / 2 + 1.3, 'ATmega328P · 16 MHz', 9),
      // LED «L» de la placa, junto al pin 13.
      { type: 'rect', x: BOARD_LED.x - 0.6, y: BOARD_LED.y - 0.4, width: 1.2, height: 0.8 },
      text(BOARD_LED.x + 1.4, BOARD_LED.y, 'L', 9),
      ...pinShapes(pins, 0, height),
    ],
  };
}

const UNO_PINS: readonly PinDef[] = [
  ground('GND2', 0, 0),
  ...Array.from({ length: 14 }, (_, i) => digital(13 - i, 2 + 2 * i, 0)),
  power('3V3', '3.3V', 0, 14),
  power('5V', '5V', 2, 14),
  ground('GND', 4, 14),
  ...Array.from({ length: 6 }, (_, i) => analogPin(i, 8 + 2 * i, 14)),
];

const avr = (board: string) => ({ kind: 'mcu', mcu: 'atmega328p', board }) as const;

export const arduinoUno = defineComponent({
  typeId: 'board.arduino-uno',
  version: 1,
  name: 'Arduino Uno',
  category: 'board',
  refPrefix: 'U',
  pins: UNO_PINS,
  properties: [],
  symbol: board(28, 14, 'ARDUINO UNO', UNO_PINS),
  connectionRules: UNO_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: avr('uno') },
  docs: {
    description:
      'ATmega328P a 16 MHz. Pines D0 a D13 y A0 a A5 de E/S (D3, D5, D6, D9, D10 y D11 con PWM), A0 a A5 con conversor analógico de 10 bits, salidas de 5 V y 3,3 V. El LED «L» de la placa sigue al pin D13. D0 y D1 son el puerto serie.',
  },
});

const NANO_PINS: readonly PinDef[] = [
  ground('GND2', 0, 0),
  ...Array.from({ length: 14 }, (_, i) => digital(13 - i, 2 + 2 * i, 0)),
  power('3V3', '3.3V', 0, 12),
  power('5V', '5V', 2, 12),
  ground('GND', 4, 12),
  ...Array.from({ length: 8 }, (_, i) => analogPin(i, 8 + 2 * i, 12, i < 6)),
];

export const arduinoNano = defineComponent({
  typeId: 'board.arduino-nano',
  version: 1,
  name: 'Arduino Nano',
  category: 'board',
  refPrefix: 'U',
  pins: NANO_PINS,
  properties: [],
  symbol: board(28, 12, 'ARDUINO NANO', NANO_PINS),
  connectionRules: NANO_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: avr('nano') },
  docs: {
    description:
      'Mismo microcontrolador que el Uno (ATmega328P a 16 MHz) en formato pequeño. Añade A6 y A7, que solo son entradas analógicas. El LED «L» sigue al pin D13.',
  },
});

export const BOARDS = [arduinoUno, arduinoNano] as const;
