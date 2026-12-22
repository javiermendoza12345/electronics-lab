import ecoSerieHex from '@elab/arduino/examples/eco-serie/eco-serie.hex?raw';
import ecoSerieIno from '@elab/arduino/examples/eco-serie/eco-serie.ino?raw';
import lecturaHex from '@elab/arduino/examples/lectura-analogica/lectura-analogica.hex?raw';
import lecturaIno from '@elab/arduino/examples/lectura-analogica/lectura-analogica.ino?raw';
import parpadeoHex from '@elab/arduino/examples/parpadeo/parpadeo.hex?raw';
import parpadeoIno from '@elab/arduino/examples/parpadeo/parpadeo.ino?raw';
import pulsadorHex from '@elab/arduino/examples/pulsador/pulsador.hex?raw';
import pulsadorIno from '@elab/arduino/examples/pulsador/pulsador.ino?raw';
import servoBarridoHex from '@elab/arduino/examples/servo-barrido/servo-barrido.hex?raw';
import servoBarridoIno from '@elab/arduino/examples/servo-barrido/servo-barrido.ino?raw';
import pasoAPasoHex from '@elab/arduino/examples/paso-a-paso/paso-a-paso.hex?raw';
import pasoAPasoIno from '@elab/arduino/examples/paso-a-paso/paso-a-paso.ino?raw';
import distanciaHex from '@elab/arduino/examples/distancia-ultrasonidos/distancia-ultrasonidos.hex?raw';
import distanciaIno from '@elab/arduino/examples/distancia-ultrasonidos/distancia-ultrasonidos.ino?raw';
import dht11Hex from '@elab/arduino/examples/dht11-serie/dht11-serie.hex?raw';
import dht11Ino from '@elab/arduino/examples/dht11-serie/dht11-serie.ino?raw';
import lcdHex from '@elab/arduino/examples/lcd-i2c/lcd-i2c.hex?raw';
import lcdIno from '@elab/arduino/examples/lcd-i2c/lcd-i2c.ino?raw';
import tiraHex from '@elab/arduino/examples/tira-ws2812/tira-ws2812.hex?raw';
import tiraIno from '@elab/arduino/examples/tira-ws2812/tira-ws2812.ino?raw';
import dht22Hex from '@elab/arduino/examples/dht22-serie/dht22-serie.hex?raw';
import dht22Ino from '@elab/arduino/examples/dht22-serie/dht22-serie.ino?raw';
import oledHex from '@elab/arduino/examples/oled-ssd1306/oled-ssd1306.hex?raw';
import oledIno from '@elab/arduino/examples/oled-ssd1306/oled-ssd1306.ino?raw';
import nema17Hex from '@elab/arduino/examples/nema17-a4988/nema17-a4988.hex?raw';
import nema17Ino from '@elab/arduino/examples/nema17-a4988/nema17-a4988.ino?raw';
import { t } from './i18n';

export interface ArduinoExample {
  readonly id: string;
  readonly name: string;
  readonly summary: string;
  readonly sketch: string;
  /** Compilado del mismo sketch (engines-build/arduino-examples/build.sh). */
  readonly hex: string;
}

/** Ejemplos incluidos: sketches reales compilados con avr-gcc 7.3.0 y ArduinoCore-avr 1.8.6. */
export const ARDUINO_EXAMPLES: readonly ArduinoExample[] = [
  { id: 'parpadeo', name: t('Parpadeo'), summary: t('El LED del pin 13 se enciende y apaga cada medio segundo.'), sketch: parpadeoIno, hex: parpadeoHex },
  { id: 'pulsador', name: t('Pulsador y LED'), summary: t('Pulsador del pin 2 a GND; el LED del pin 13 sigue al pulsador.'), sketch: pulsadorIno, hex: pulsadorHex },
  { id: 'eco-serie', name: t('Eco serie'), summary: t('Devuelve en mayúsculas lo que escribas en el monitor serie.'), sketch: ecoSerieIno, hex: ecoSerieHex },
  { id: 'lectura-analogica', name: t('Lectura analógica'), summary: t('Lee A0, lo envía por serie y regula con PWM el brillo de un LED en el pin 9.'), sketch: lecturaIno, hex: lecturaHex },
  { id: 'servo-barrido', name: t('Servo SG90'), summary: t('Barre el servo del pin 9 de 0° a 180° en pasos de 30°.'), sketch: servoBarridoIno, hex: servoBarridoHex },
  { id: 'paso-a-paso', name: t('Motor paso a paso'), summary: t('Hace girar el 28BYJ-48 con la placa ULN2003 en los pines 8 a 11.'), sketch: pasoAPasoIno, hex: pasoAPasoHex },
  { id: 'distancia-ultrasonidos', name: t('Distancia HC-SR04'), summary: t('Mide la distancia (TRIG en 9, ECHO en 10) y la envía por serie.'), sketch: distanciaIno, hex: distanciaHex },
  { id: 'dht11-serie', name: t('Temperatura y humedad DHT11'), summary: t('Lee el DHT11 del pin 2 cada segundo y lo envía por serie.'), sketch: dht11Ino, hex: dht11Hex },
  { id: 'lcd-i2c', name: t('Pantalla LCD I2C'), summary: t('Escribe un saludo y los segundos en una LCD 16x2 en A4 y A5.'), sketch: lcdIno, hex: lcdHex },
  { id: 'dht22-serie', name: t('Temperatura y humedad DHT22'), summary: t('Lee el DHT22 del pin 2 con la biblioteca DHT, con un decimal, y lo envía por serie.'), sketch: dht22Ino, hex: dht22Hex },
  { id: 'oled-ssd1306', name: t('Pantalla OLED 128×64'), summary: t('Dibuja los segundos y una barra que avanza en una OLED en A4 y A5.'), sketch: oledIno, hex: oledHex },
  { id: 'nema17-a4988', name: t('NEMA 17 con A4988'), summary: t('Una vuelta en cada sentido, con aceleración: STEP en 3, DIR en 4 y EN en 5. VMOT va a una fuente aparte.'), sketch: nema17Ino, hex: nema17Hex },
  { id: 'tira-ws2812', name: t('Tira WS2812'), summary: t('Arcoíris que avanza en 8 LED direccionables del pin 6.'), sketch: tiraIno, hex: tiraHex },
];
