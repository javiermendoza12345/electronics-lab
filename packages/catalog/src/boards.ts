import { defineComponent, type PinDef, type SymbolShape } from '@elab/component-sdk';
import { line, text } from './shapes.js';

/**
 * Placas con microcontrolador: Arduino Uno y Nano, ATtiny85, Raspberry Pi Pico y ESP32. El
 * comportamiento lo da su programa (AVR emulado con avr8js, o MicroPython), co-simulado con el
 * solver MNA: cada pin de E/S es un equivalente eléctrico cuyo estado fija el programa. La
 * correspondencia pin → microcontrolador está en `@elab/arduino`.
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

export interface BoardLed {
  readonly x: number;
  readonly y: number;
  readonly pin: string;
}

/** LED «L» del Uno y del Nano. */
const ARDUINO_LED: BoardLed = { x: 3, y: 3.6, pin: 'D13' };
const PICO_LED: BoardLed = { x: 3, y: 4.6, pin: 'LED' };
const ESP32_LED: BoardLed = { x: 3, y: 4.6, pin: 'IO2' };

/** LED de cada placa: posición (coordenadas locales) y pin que lo enciende. */
export const BOARD_LEDS: Readonly<Record<string, BoardLed>> = {
  'board.arduino-uno': ARDUINO_LED,
  'board.arduino-nano': ARDUINO_LED,
  'board.raspberry-pi-pico': PICO_LED,
  'board.esp32-devkit': ESP32_LED,
};

interface BoardLook {
  readonly title: string;
  readonly chip: string;
  readonly led: BoardLed;
  readonly ledLabel: string;
}

function board(width: number, height: number, look: BoardLook, pins: readonly PinDef[]): { width: number; height: number; shapes: SymbolShape[] } {
  const { led } = look;
  return {
    width,
    height,
    shapes: [
      { type: 'rect', x: -1, y: 1, width: width + 2, height: height - 2 },
      // Conector USB, a la izquierda como en la placa real.
      { type: 'rect', x: -2, y: height / 2 - 2, width: 1, height: 3 },
      text(width / 2, height / 2 - 0.5, look.title, 12),
      text(width / 2, height / 2 + 1.3, look.chip, 9),
      { type: 'rect', x: led.x - 0.6, y: led.y - 0.4, width: 1.2, height: 0.8 },
      text(led.x + 1.4, led.y, look.ledLabel, 9),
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

const mcu = (chip: string, board: string) => ({ kind: 'mcu', mcu: chip, board }) as const;
const arduino = (title: string): BoardLook => ({ title, chip: 'ATmega328P · 16 MHz', led: ARDUINO_LED, ledLabel: 'L' });

export const arduinoUno = defineComponent({
  typeId: 'board.arduino-uno',
  version: 1,
  name: 'Arduino Uno',
  category: 'board',
  refPrefix: 'U',
  pins: UNO_PINS,
  properties: [],
  symbol: board(28, 14, arduino('ARDUINO UNO'), UNO_PINS),
  connectionRules: UNO_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: mcu('atmega328p', 'uno') },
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
  symbol: board(28, 12, arduino('ARDUINO NANO'), NANO_PINS),
  connectionRules: NANO_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: mcu('atmega328p', 'nano') },
  docs: {
    description:
      'Mismo microcontrolador que el Uno (ATmega328P a 16 MHz) en formato pequeño. Añade A6 y A7, que solo son entradas analógicas. El LED «L» sigue al pin D13.',
  },
});

// ───────────────────────── ATtiny85 ─────────────────────────

const attinyPin = (bit: number, x: number, y: number): PinDef => ({ id: `PB${bit}`, label: `PB${bit}`, kind: 'digital-io', position: { x, y } });

/** Encapsulado DIP de 8 patas, con la muesca a la izquierda: 1 a 4 abajo y 8 a 5 arriba. */
const ATTINY_PINS: readonly PinDef[] = [
  attinyPin(5, 0, 6),
  attinyPin(3, 2, 6),
  attinyPin(4, 4, 6),
  ground('GND', 6, 6),
  attinyPin(0, 6, 0),
  attinyPin(1, 4, 0),
  attinyPin(2, 2, 0),
  power('VCC', 'VCC', 0, 0),
];

export const attiny85 = defineComponent({
  typeId: 'board.attiny85',
  version: 1,
  name: 'ATtiny85',
  category: 'board',
  refPrefix: 'U',
  pins: ATTINY_PINS,
  properties: [],
  symbol: {
    width: 6,
    height: 6,
    shapes: [
      { type: 'rect', x: -1, y: 1, width: 8, height: 4 },
      text(3, 3, 'ATtiny85', 10),
      ...pinShapes(ATTINY_PINS, 0, 6),
    ],
  },
  connectionRules: ATTINY_PINS.filter((p) => p.id !== 'VCC').map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: mcu('attiny85', 'attiny85') },
  docs: {
    description:
      'Microcontrolador de 8 patas a 8 MHz que se programa en Arduino. Hay que alimentarlo (de 2,7 a 5,5 V) entre VCC y GND. En el programa los pines son 0 a 4 (PB0 a PB4); PB0 y PB1 tienen PWM, y PB2, PB3 y PB4 son también las entradas analógicas A1, A3 y A2. PB5 es el reinicio. No tiene puerto serie.',
  },
});

// ───────────────────────── Raspberry Pi Pico y ESP32 ─────────────────────────

/** Fila de pines de una placa, de izquierda a derecha; los huecos (null) son patas sin simular. */
function row(ids: readonly (string | null)[], y: number, pin: (id: string, x: number) => PinDef): PinDef[] {
  return ids.flatMap((id, i) => (id === null ? [] : [pin(id, 2 * i)])).map((p) => ({ ...p, position: { x: p.position.x, y } }));
}

const picoPin = (id: string, x: number): PinDef => {
  if (id.startsWith('GND')) return ground(id, x, 0);
  if (id.startsWith('GP')) return { id, label: id, kind: 'digital-io', position: { x, y: 0 } };
  return power(id, id === '3V3' ? '3.3V' : id, x, 0);
};

/** Con el USB a la izquierda: patas 40 a 21 arriba y 1 a 20 abajo, como en la placa real. */
const PICO_PINS: readonly PinDef[] = [
  ...row(['VBUS', null, 'GND8', null, '3V3', null, 'GP28', 'GND7', 'GP27', 'GP26', null, 'GP22', 'GND6', 'GP21', 'GP20', 'GP19', 'GP18', 'GND5', 'GP17', 'GP16'], 0, picoPin),
  ...row(['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND2', 'GP6', 'GP7', 'GP8', 'GP9', 'GND3', 'GP10', 'GP11', 'GP12', 'GP13', 'GND4', 'GP14', 'GP15'], 12, picoPin),
];

export const raspberryPiPico = defineComponent({
  typeId: 'board.raspberry-pi-pico',
  version: 1,
  name: 'Raspberry Pi Pico',
  category: 'board',
  refPrefix: 'U',
  pins: PICO_PINS,
  properties: [],
  symbol: board(38, 12, { title: 'RASPBERRY PI PICO', chip: 'RP2040 · MicroPython', led: PICO_LED, ledLabel: 'LED' }, PICO_PINS),
  connectionRules: PICO_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: mcu('rp2040', 'pico') },
  docs: {
    description:
      'Placa con RP2040 que se programa en MicroPython. Sus pines trabajan a 3,3 V y no aguantan 5 V. Todos los GP tienen PWM; GP26, GP27 y GP28 tienen conversor analógico. VBUS da los 5 V del USB. El LED de la placa es Pin("LED").',
  },
});

const esp32Pin = (id: string, x: number): PinDef => {
  if (id.startsWith('GND')) return ground(id, x, 0);
  if (id === 'VIN' || id === '3V3') return power(id, id === '3V3' ? '3.3V' : id, x, 0);
  const n = Number(id);
  return { id: `IO${n}`, label: `IO${n}`, kind: n >= 34 ? 'analog-in' : 'digital-io', position: { x, y: 0 } };
};

const ESP32_PINS: readonly PinDef[] = [
  ...row(['VIN', 'GND2', '13', '12', '14', '27', '26', '25', '33', '32', '35', '34', '39', '36', null], 0, esp32Pin),
  ...row(['3V3', 'GND', '15', '2', '4', '16', '17', '5', '18', '19', '21', '3', '1', '22', '23'], 12, esp32Pin),
];

export const esp32DevKit = defineComponent({
  typeId: 'board.esp32-devkit',
  version: 1,
  name: 'ESP32 DevKit V1',
  category: 'board',
  refPrefix: 'U',
  pins: ESP32_PINS,
  properties: [],
  symbol: board(28, 12, { title: 'ESP32 DEVKIT V1', chip: 'ESP32 · MicroPython', led: ESP32_LED, ledLabel: 'IO2' }, ESP32_PINS),
  connectionRules: ESP32_PINS.map((p) => ({ pinId: p.id, optional: true })),
  models: { mna: { kind: 'analog', element: 'MCU' }, avr: mcu('esp32', 'esp32') },
  docs: {
    description:
      'Placa de 30 pines con ESP32 que se programa en MicroPython. Sus pines trabajan a 3,3 V y no aguantan 5 V. IO34, IO35, IO36 e IO39 solo son entradas; IO25 e IO26 tienen salida analógica (DAC). VIN da los 5 V del USB. El LED de la placa está en IO2. El WiFi es simulado, sin salida a Internet; no hay Bluetooth.',
  },
});

export const BOARDS = [arduinoUno, arduinoNano, attiny85, raspberryPiPico, esp32DevKit] as const;
