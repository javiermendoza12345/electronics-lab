// Declaración ambiental: así la ven también los paquetes que compilan este archivo.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./raw.d.ts" />
import asyncio from '../../examples-micropython/tareas-asyncio.py?raw';
import brillo from '../../examples-micropython/brillo-pwm.py?raw';
import dht11 from '../../examples-micropython/dht11.py?raw';
import dht22 from '../../examples-micropython/dht22.py?raw';
import distancia from '../../examples-micropython/distancia-ultrasonidos.py?raw';
import lcd from '../../examples-micropython/lcd-i2c.py?raw';
import nema17 from '../../examples-micropython/nema17-a4988.py?raw';
import oled from '../../examples-micropython/oled-ssd1306.py?raw';
import parpadeo from '../../examples-micropython/parpadeo.py?raw';
import pulsador from '../../examples-micropython/pulsador.py?raw';
import servo from '../../examples-micropython/servo.py?raw';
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
  'oled-ssd1306': { body: oled, constants: { pico: { SDA: 4, SCL: 5, NOMBRE: '"Pico"' }, esp32: { SDA: 21, SCL: 22, NOMBRE: '"ESP32"' } } },
  'nema17-a4988': { body: nema17, constants: { pico: { STEP: 17, DIR: 16 }, esp32: { STEP: 5, DIR: 18 } } },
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
