import { defineComponent, type ConnectionRule, type GridPoint, type PinDef, type PinKind, type SymbolShape } from '@elab/component-sdk';
import { line, text } from './shapes.js';

/**
 * Módulos para Arduino: puente H L298N, encoder rotativo, registro 74HC595, teclado 4×4,
 * MPU6050, DS18B20, DS3231 y lector RFID RC522. El puente H es un circuito analógico completo;
 * el protocolo de los demás lo atiende la co-simulación con el microcontrolador.
 */

const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;
const pin = (id: string, x: number, y: number, kind: PinKind, label = id): PinDef => ({ id, label, kind, position: { x, y } });
const box = (x: number, y: number, width: number, height: number): SymbolShape => ({ type: 'rect', x, y, width, height });
const optional = (...ids: string[]): ConnectionRule[] => ids.map((pinId) => ({ pinId, optional: true }));

/** Patilla hacia la derecha (pin a la izquierda de la caja) o hacia la izquierda, con su rótulo. */
const leftPins = (pins: readonly PinDef[], textX = 2.2): SymbolShape[] => pins.flatMap((p) => [line(p.position.x, p.position.y, p.position.x + 1, p.position.y), text(p.position.x + textX, p.position.y, p.label, 8)]);
const rightPins = (pins: readonly PinDef[]): SymbolShape[] => pins.flatMap((p) => [line(p.position.x - 1, p.position.y, p.position.x, p.position.y), text(p.position.x - 2.3, p.position.y, p.label, 8)]);
const bottomPins = (pins: readonly PinDef[]): SymbolShape[] => pins.flatMap((p) => [line(p.position.x, p.position.y - 1, p.position.x, p.position.y), text(p.position.x, p.position.y - 1.6, p.label, 7)]);

// ───────────────────────── Motores ─────────────────────────

const l298Left = [
  pin('ENA', 0, 0, 'digital-in'),
  pin('IN1', 0, 2, 'digital-in'),
  pin('IN2', 0, 4, 'digital-in'),
  pin('IN3', 0, 6, 'digital-in'),
  pin('IN4', 0, 8, 'digital-in'),
  pin('ENB', 0, 10, 'digital-in'),
  pin('5V', 0, 12, 'power', '+5V'),
];
const l298Right = [pin('OUT1', 14, 0, 'analog-out'), pin('OUT2', 14, 2, 'analog-out'), pin('OUT3', 14, 6, 'analog-out'), pin('OUT4', 14, 8, 'analog-out'), pin('VS', 14, 10, 'power', '+12V'), pin('GND', 14, 12, 'power')];

export const l298n = defineComponent({
  typeId: 'actuator.motor-driver-l298n',
  version: 1,
  name: 'Puente H L298N',
  category: 'actuator',
  refPrefix: 'U',
  pins: [...l298Left, ...l298Right],
  properties: [],
  connectionRules: optional('ENA', 'ENB', '5V', 'IN1', 'IN2', 'IN3', 'IN4', 'OUT1', 'OUT2', 'OUT3', 'OUT4'),
  symbol: { width: 14, height: 12, shapes: [box(1, -1, 12, 14), ...leftPins(l298Left), ...rightPins(l298Right), text(7, 5, 'L298N', 11)] },
  models: analog('L298N'),
  docs: {
    description:
      'Doble puente H para mover dos motores de CC en los dos sentidos, o un motor paso a paso bipolar. IN1 e IN2 fijan el giro del motor A (OUT1 y OUT2): 1-0 hacia un lado, 0-1 hacia el otro, iguales frena. Con PWM en ENA se regula la velocidad; sin conectar, ENA y ENB hacen de puente (jumper) y el motor va a tope. IN3, IN4 y ENB gobiernan el motor B. El motor se alimenta por +12V (de 7 a 35 V) con la masa común a la de la placa, y +5V es una salida del regulador del módulo. El L298N pierde unos 2 V: con 12 V el motor recibe unos 10 V.',
  },
});

const encoderPins = [pin('CLK', 0, 0, 'digital-out'), pin('DT', 0, 2, 'digital-out'), pin('SW', 0, 4, 'digital-out'), pin('VCC', 0, 6, 'power', '+'), pin('GND', 0, 8, 'power')];

export const rotaryEncoder = defineComponent({
  typeId: 'sensor.rotary-encoder',
  version: 1,
  name: 'Encoder rotativo KY-040',
  category: 'sensor',
  refPrefix: 'ENC',
  pins: encoderPins,
  properties: [],
  connectionRules: optional('SW'),
  symbol: { width: 11, height: 8, shapes: [box(1, -1, 10, 10), ...leftPins(encoderPins), { type: 'circle', x: 7.4, y: 4, radius: 2.4 }, line(7.4, 4, 7.4, 2)] },
  models: analog('ENCODER'),
  docs: {
    description:
      'Mando giratorio sin topes, de 20 pasos por vuelta. En cada paso, CLK y DT bajan a 0 uno detrás del otro: si CLK baja primero, gira a la derecha; si baja DT, a la izquierda. El eje también se pulsa y une SW con GND: usa INPUT_PULLUP en ese pin, porque el módulo solo lleva resistencias en CLK y DT. No se simulan los rebotes de los contactos.',
  },
});

// ───────────────────────── Expansión y entrada ─────────────────────────

const hc595Left = [pin('SER', 0, 0, 'digital-in'), pin('SRCLK', 0, 4, 'digital-in'), pin('RCLK', 0, 8, 'digital-in'), pin('OE', 0, 12, 'digital-in', 'O̅E̅'), pin('SRCLR', 0, 16, 'digital-in', 'S̅R̅C̅L̅R̅')];
const hc595Right = [...['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].map((id, i) => pin(id, 12, 2 * i, 'digital-out')), pin('QHS', 12, 16, 'digital-out', "QH'")];

export const shiftRegister = defineComponent({
  typeId: 'digital.shift-register-74hc595',
  version: 1,
  name: 'Registro de desplazamiento 74HC595',
  category: 'digital',
  refPrefix: 'U',
  pins: [...hc595Left, ...hc595Right, pin('VCC', 6, -2, 'power'), pin('GND', 6, 18, 'power')],
  properties: [],
  connectionRules: optional(...hc595Right.map((p) => p.id)),
  symbol: { width: 12, height: 20, shapes: [box(1, -1, 10, 18), ...leftPins(hc595Left, 2.6), ...rightPins(hc595Right), line(6, -2, 6, -1), line(6, 17, 6, 18), text(6, 0, 'VCC', 7), text(6, 16, 'GND', 7), text(6, 7, '74HC595', 9)] },
  models: analog('HC595'),
  docs: {
    description:
      'Ocho salidas con solo tres pines de la placa. Cada flanco de subida de SRCLK mete el bit de SER y desplaza los demás; al subir RCLK, los ocho pasan a la vez a QA…QH. Se usa con shiftOut() o por SPI. Une OE (activa a 0) con GND y SRCLR (borra a 0) con VCC. Para más salidas, lleva QH′ al SER del siguiente y comparte los dos relojes. Cada LED necesita su resistencia: el chip da unos 6 mA por salida y 70 mA en total.',
  },
});

/** Teclas del teclado, por filas. */
export const KEYPAD_KEYS = [
  ['1', '2', '3', 'A'],
  ['4', '5', '6', 'B'],
  ['7', '8', '9', 'C'],
  ['*', '0', '#', 'D'],
] as const;
/** Lado de una tecla y centro de cada una, en unidades de rejilla desde el origen de la pieza. */
export const KEYPAD_KEY_SIZE = 2.8;
export const keypadKeyCenter = (row: number, col: number): GridPoint => ({ x: 1.6 + 3.6 * col, y: 0.6 + 3.4 * row });

/** Tecla bajo un punto (en coordenadas de la pieza) como «fila-columna» desde 1, o null. */
export function keypadKeyAt(p: GridPoint): string | null {
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const c = keypadKeyCenter(row, col);
      if (Math.abs(p.x - c.x) <= KEYPAD_KEY_SIZE / 2 && Math.abs(p.y - c.y) <= KEYPAD_KEY_SIZE / 2) return `${row + 1}-${col + 1}`;
    }
  }
  return null;
}

const keypadPins = ['F1', 'F2', 'F3', 'F4', 'C1', 'C2', 'C3', 'C4'].map((id, i) => pin(id, 2 * i, 16, 'passive'));

export const keypad = defineComponent({
  typeId: 'electromechanical.keypad-4x4',
  version: 1,
  name: 'Teclado matricial 4×4',
  category: 'electromechanical',
  refPrefix: 'KP',
  pins: keypadPins,
  properties: [],
  symbol: {
    width: 14,
    height: 16,
    shapes: [
      box(-1, -1.4, 16, 16.4),
      ...bottomPins(keypadPins),
      ...KEYPAD_KEYS.flatMap((keys, row) =>
        keys.flatMap((k, col): SymbolShape[] => {
          const c = keypadKeyCenter(row, col);
          return [box(c.x - KEYPAD_KEY_SIZE / 2, c.y - KEYPAD_KEY_SIZE / 2, KEYPAD_KEY_SIZE, KEYPAD_KEY_SIZE), text(c.x, c.y, k, 12)];
        }),
      ),
    ],
  },
  models: analog('KEYPAD'),
  docs: {
    description:
      'Dieciséis teclas con ocho cables: cada tecla une su fila (F1–F4) con su columna (C1–C4). El programa activa una columna cada vez y mira qué fila responde; la biblioteca Keypad ya lo hace. Durante la ejecución, pulsa las teclas en el esquema o en Mandos. Si se pulsan tres teclas en esquina, aparece una cuarta fantasma, como en el teclado real.',
  },
});

// ───────────────────────── Sensores y módulos ─────────────────────────

const mpuPins = [pin('VCC', 0, 0, 'power'), pin('GND', 0, 2, 'power'), pin('SCL', 0, 4, 'digital-in'), pin('SDA', 0, 6, 'digital-io'), pin('XDA', 0, 8, 'digital-io'), pin('XCL', 0, 10, 'digital-io'), pin('AD0', 0, 12, 'digital-in'), pin('INT', 0, 14, 'digital-out')];

export const mpu6050 = defineComponent({
  typeId: 'sensor.mpu6050',
  version: 1,
  name: 'Acelerómetro y giroscopio MPU6050',
  category: 'sensor',
  refPrefix: 'U',
  pins: mpuPins,
  properties: [
    { key: 'roll', label: 'Alabeo (giro sobre X)', type: 'number', unit: '°', default: 0, min: -180, max: 180 },
    { key: 'pitch', label: 'Cabeceo (giro sobre Y)', type: 'number', unit: '°', default: 0, min: -90, max: 90 },
  ],
  connectionRules: optional('XDA', 'XCL', 'AD0', 'INT'),
  symbol: { width: 11, height: 14, shapes: [box(1, -1, 10, 16), ...leftPins(mpuPins), text(7.4, 11, 'MPU6050', 9), line(7, 7, 10, 7), line(7, 7, 7, 3.6), text(10.3, 7.8, 'X', 8), text(6.4, 3.8, 'Y', 8)] },
  models: analog('MPU6050'),
  docs: {
    description:
      'Módulo GY-521: mide la aceleración en tres ejes (la gravedad delata la inclinación) y la velocidad de giro. Va por I2C en la dirección 0x68, o 0x69 con AD0 a VCC. Usa la biblioteca Adafruit_MPU6050 o lee sus registros con Wire. Inclínalo con sus mandos en tiempo real; mientras se mueve, el giroscopio marca la velocidad. Arranca dormido, como el real: hay que despertarlo. No se simulan el pin INT, el procesador DMP ni el ruido.',
  },
});

const dsPins = [pin('GND', 0, 6, 'power'), pin('DATA', 2, 6, 'digital-io', 'DQ'), pin('VCC', 4, 6, 'power', 'VDD')];

export const ds18b20 = defineComponent({
  typeId: 'sensor.ds18b20',
  version: 1,
  name: 'Sensor de temperatura DS18B20',
  category: 'sensor',
  refPrefix: 'U',
  pins: dsPins,
  properties: [{ key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: -55, max: 125 }],
  valueProperty: 'temperature',
  symbol: { width: 4, height: 6, shapes: [box(-1, 0, 6, 5), ...bottomPins(dsPins), text(2, 1.4, 'DS18B20', 8)] },
  models: analog('DS18B20'),
  docs: {
    description:
      'Termómetro digital de un solo hilo (1-Wire), de −55 a 125 °C con 12 bits. Necesita una resistencia de 4,7 kΩ entre DQ y VDD: sin ella no responde. Usa las bibliotecas OneWire y DallasTemperature. Cada sensor lleva un número de serie único, así que varios comparten el mismo pin. Una medida de 12 bits tarda 750 ms; antes de la primera, el sensor guarda 85 °C, que DallasTemperature muestra como −127. No se simula la alimentación parásita: conecta VDD.',
  },
});

const rtcPins = [pin('32K', 0, 0, 'digital-out'), pin('SQW', 0, 2, 'digital-out'), pin('SCL', 0, 4, 'digital-in'), pin('SDA', 0, 6, 'digital-io'), pin('VCC', 0, 8, 'power'), pin('GND', 0, 10, 'power')];

export const ds3231 = defineComponent({
  typeId: 'sensor.rtc-ds3231',
  version: 1,
  name: 'Reloj de tiempo real DS3231',
  category: 'sensor',
  refPrefix: 'U',
  pins: rtcPins,
  properties: [
    { key: 'start', label: 'Hora al empezar', type: 'enum', default: 'la del ordenador', options: ['la del ordenador', 'sin poner en hora'] },
    { key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: -40, max: 85 },
  ],
  connectionRules: optional('32K', 'SQW'),
  symbol: { width: 11, height: 10, shapes: [box(1, -1, 10, 12), ...leftPins(rtcPins), { type: 'circle', x: 7.2, y: 4.4, radius: 2.4 }, line(7.2, 2.8, 7.2, 4.4, 8.4, 5.2), text(7.2, 8.6, 'DS3231', 9)] },
  models: analog('DS3231'),
  docs: {
    description:
      'Reloj con pila que guarda fecha y hora, con dos alarmas y termómetro. Va por I2C en la dirección 0x68 (la misma que el MPU6050: si usas los dos, pon AD0 del MPU6050 a VCC). Usa la biblioteca RTClib. Empieza con la hora del ordenador, o sin poner en hora para probar rtc.lostPower() y rtc.adjust(). SQW da una onda cuadrada o avisa de las alarmas. No se simulan la salida de 32 kHz ni la memoria AT24C32 del módulo.',
  },
});

const rfidPins = [pin('SDA', 0, 0, 'digital-in', 'SDA (SS)'), pin('SCK', 0, 2, 'digital-in'), pin('MOSI', 0, 4, 'digital-in'), pin('MISO', 0, 6, 'digital-out'), pin('IRQ', 0, 8, 'digital-out'), pin('GND', 0, 10, 'power'), pin('RST', 0, 12, 'digital-in'), pin('VCC', 0, 14, 'power', '3.3V')];

export const rc522 = defineComponent({
  typeId: 'sensor.rfid-rc522',
  version: 1,
  name: 'Lector RFID RC522',
  category: 'sensor',
  refPrefix: 'U',
  pins: rfidPins,
  properties: [
    { key: 'present', label: 'Delante del lector al empezar', type: 'enum', default: 'ninguna', options: ['ninguna', 'tarjeta', 'llavero'] },
    { key: 'cardUid', label: 'UID de la tarjeta', type: 'string', default: 'DE AD BE EF', maxLength: 16 },
    { key: 'tagUid', label: 'UID del llavero', type: 'string', default: 'A3 5F 21 9C', maxLength: 16 },
  ],
  connectionRules: optional('IRQ', 'RST'),
  symbol: { width: 14, height: 14, shapes: [box(1, -1, 13, 16), ...leftPins(rfidPins, 3), box(6.4, 1, 6.6, 9), box(7.4, 2, 4.6, 7), text(9.7, 12.4, 'RFID RC522', 9)] },
  models: analog('RC522'),
  docs: {
    description:
      'Lector de tarjetas de 13,56 MHz por SPI. Se alimenta a 3,3 V, no a 5 V. En el Uno: SDA a 10, SCK a 13, MOSI a 11, MISO a 12 y RST a 9. Usa la biblioteca MFRC522. Durante la ejecución, acerca en Mandos la tarjeta o el llavero: son MIFARE Classic de 1 KB, con su UID, y sus bloques se leen y se escriben (claves de fábrica, FF FF FF FF FF FF). Lo escrito se pierde al detener. No se simulan IRQ ni los bloques de valor.',
  },
});

export const ARDUINO_MODULES = [l298n, rotaryEncoder, shiftRegister, keypad, mpu6050, ds18b20, ds3231, rc522] as const;
