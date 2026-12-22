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

type PythonBoard = 'pico' | 'esp32';
type Constants = Readonly<Record<string, string | number>>;

interface Example {
  readonly body: string;
  /** Constantes que cambian de una placa a otra: van al principio del programa. */
  readonly constants: Readonly<Record<PythonBoard, Constants>>;
}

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
} as const satisfies Readonly<Record<string, Example>>;

export type MicroPythonExampleId = keyof typeof EXAMPLES;
export const MICROPYTHON_EXAMPLES = Object.keys(EXAMPLES) as readonly MicroPythonExampleId[];

/** Programa de un ejemplo para una placa: el comentario inicial, sus pines y el resto. */
export function micropythonExample(id: MicroPythonExampleId, board: string): string {
  const { body, constants }: Example = EXAMPLES[id];
  const lines = Object.entries(constants[board === 'esp32' ? 'esp32' : 'pico']).map(([name, value]) => `${name} = ${value}`);
  // Las constantes van después de los import: RANGO, por ejemplo, usa ADC.
  const all = body.split('\n');
  const last = all.findLastIndex((l) => /^(import|from) /.test(l));
  return [...all.slice(0, last + 1), '', ...lines, ...all.slice(last + 1)].join('\n');
}
