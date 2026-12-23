// Declaración ambiental: así la ven también los paquetes que compilan este archivo.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./raw.d.ts" />
import brillo from '../../examples-micropython/brillo-pwm.py?raw';
import dht11 from '../../examples-micropython/dht11.py?raw';
import dht22 from '../../examples-micropython/dht22.py?raw';
import distancia from '../../examples-micropython/distancia-ultrasonidos.py?raw';
import encoder from '../../examples-micropython/encoder-rotativo.py?raw';
import mpu6050 from '../../examples-micropython/inclinacion-mpu6050.py?raw';
import lcd from '../../examples-micropython/lcd-i2c.py?raw';
import motorL298n from '../../examples-micropython/motor-l298n.py?raw';
import nema17 from '../../examples-micropython/nema17-a4988.py?raw';
import oled from '../../examples-micropython/oled-ssd1306.py?raw';
import parpadeo from '../../examples-micropython/parpadeo.py?raw';
import pulsador from '../../examples-micropython/pulsador.py?raw';
import registro from '../../examples-micropython/registro-74hc595.py?raw';
import ds3231 from '../../examples-micropython/reloj-ds3231.py?raw';
import rfid from '../../examples-micropython/rfid-rc522.py?raw';
import servo from '../../examples-micropython/servo.py?raw';
import asyncio from '../../examples-micropython/tareas-asyncio.py?raw';
import teclado from '../../examples-micropython/teclado-4x4.py?raw';
import ds18b20 from '../../examples-micropython/temperatura-ds18b20.py?raw';
import tira from '../../examples-micropython/tira-ws2812.py?raw';
import wifiMqtt from '../../examples-micropython/wifi-mqtt.py?raw';
import wifiPeticion from '../../examples-micropython/wifi-peticion.py?raw';
import wifiServidor from '../../examples-micropython/wifi-servidor-web.py?raw';
import { DEFAULT_WIFI } from '../network/wifi.js';

type PythonBoard = 'pico' | 'esp32';
type Constants = Readonly<Record<string, string | number>>;

interface Example {
  readonly body: string;
  /** Constantes que cambian de una placa a otra: van al principio del programa. Sin ellas, la placa no puede con él. */
  readonly constants: Readonly<Partial<Record<PythonBoard, Constants>>>;
}

const WIFI = { RED: `"${DEFAULT_WIFI.ssid}"`, CLAVE: `"${DEFAULT_WIFI.password}"` };

const EXAMPLES = {
  parpadeo: { body: parpadeo, constants: { pico: { LED: '"LED"' }, esp32: { LED: 2 } } },
  pulsador: { body: pulsador, constants: { pico: { LED: '"LED"', BOTON: 15 }, esp32: { LED: 2, BOTON: 4 } } },
  'brillo-pwm': { body: brillo, constants: { pico: { ENTRADA: 26, RANGO: 'None', LED_EXTERNO: 15 }, esp32: { ENTRADA: 34, RANGO: 'ADC.ATTN_11DB', LED_EXTERNO: 4 } } },
  servo: { body: servo, constants: { pico: { SENAL: 16 }, esp32: { SENAL: 18 } } },
  'lcd-i2c': { body: lcd, constants: { pico: { SDA: 4, SCL: 5, NOMBRE: '"Pico"' }, esp32: { SDA: 21, SCL: 22, NOMBRE: '"ESP32"' } } },
  'distancia-ultrasonidos': { body: distancia, constants: { pico: { TRIG: 17, ECHO: 16 }, esp32: { TRIG: 5, ECHO: 18 } } },
  dht11: { body: dht11, constants: { pico: { DATOS: 2 }, esp32: { DATOS: 15 } } },
  dht22: { body: dht22, constants: { pico: { DATOS: 2 }, esp32: { DATOS: 15 } } },
  'temperatura-ds18b20': { body: ds18b20, constants: { pico: { DATOS: 2 }, esp32: { DATOS: 15 } } },
  'inclinacion-mpu6050': { body: mpu6050, constants: { pico: { SDA: 4, SCL: 5 }, esp32: { SDA: 21, SCL: 22 } } },
  'reloj-ds3231': { body: ds3231, constants: { pico: { SDA: 4, SCL: 5 }, esp32: { SDA: 21, SCL: 22 } } },
  'rfid-rc522': { body: rfid, constants: { pico: { BUS: 0, CS: 17, RST: 20 }, esp32: { BUS: 2, CS: 5, RST: 4 } } },
  'oled-ssd1306': { body: oled, constants: { pico: { SDA: 4, SCL: 5, NOMBRE: '"Pico"' }, esp32: { SDA: 21, SCL: 22, NOMBRE: '"ESP32"' } } },
  'nema17-a4988': { body: nema17, constants: { pico: { STEP: 17, DIR: 16 }, esp32: { STEP: 5, DIR: 18 } } },
  'motor-l298n': { body: motorL298n, constants: { pico: { ENA: 15, IN1: 14, IN2: 13 }, esp32: { ENA: 25, IN1: 26, IN2: 27 } } },
  'encoder-rotativo': { body: encoder, constants: { pico: { CLK: 10, DT: 11, SW: 12 }, esp32: { CLK: 32, DT: 33, SW: 25 } } },
  'teclado-4x4': { body: teclado, constants: { pico: { FILAS: '(6, 7, 8, 9)', COLUMNAS: '(10, 11, 12, 13)' }, esp32: { FILAS: '(13, 14, 27, 26)', COLUMNAS: '(25, 33, 32, 4)' } } },
  'registro-74hc595': { body: registro, constants: { pico: { SER: 19, SRCLK: 18, RCLK: 17 }, esp32: { SER: 23, SRCLK: 18, RCLK: 5 } } },
  'tira-ws2812': { body: tira, constants: { pico: { DATOS: 6 }, esp32: { DATOS: 13 } } },
  'tareas-asyncio': { body: asyncio, constants: { pico: { LED: '"LED"' }, esp32: { LED: 2 } } },
  'wifi-servidor-web': { body: wifiServidor, constants: { esp32: { ...WIFI, LED: 2, ENTRADA: 34 } } },
  'wifi-mqtt': { body: wifiMqtt, constants: { esp32: { ...WIFI, BROKER: '"broker.lab"', LED: 2, ENTRADA: 34 } } },
  'wifi-peticion': { body: wifiPeticion, constants: { esp32: { ...WIFI, SERVIDOR: '"http://api.lab"' } } },
} as const satisfies Readonly<Record<string, Example>>;

export type MicroPythonExampleId = keyof typeof EXAMPLES;

const boardKey = (board: string): PythonBoard => (board === 'esp32' ? 'esp32' : 'pico');

/** Ejemplos que funcionan en una placa. */
export function micropythonExamples(board: string): readonly MicroPythonExampleId[] {
  return (Object.keys(EXAMPLES) as MicroPythonExampleId[]).filter((id) => {
    const { constants }: Example = EXAMPLES[id];
    return constants[boardKey(board)] !== undefined;
  });
}

/** Programa de un ejemplo para una placa: el comentario inicial, sus pines y el resto. */
export function micropythonExample(id: MicroPythonExampleId, board: string): string {
  const { body, constants }: Example = EXAMPLES[id];
  const lines = Object.entries(constants[boardKey(board)] ?? {}).map(([name, value]) => `${name} = ${value}`);
  // Las constantes van después de los import: RANGO, por ejemplo, usa ADC.
  const all = body.split('\n');
  const last = all.findLastIndex((l) => /^(import|from) /.test(l));
  return [...all.slice(0, last + 1), '', ...lines, ...all.slice(last + 1)].join('\n');
}
