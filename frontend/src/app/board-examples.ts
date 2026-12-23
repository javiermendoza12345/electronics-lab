import tinyBrillo from '@elab/arduino/examples-attiny85/brillo-pwm.ino?raw';
import tinyParpadeo from '@elab/arduino/examples-attiny85/parpadeo.ino?raw';
import tinySerie from '@elab/arduino/examples-attiny85/serie-por-programa.ino?raw';
import { micropythonExample, micropythonExamples, type BoardSpec, type MicroPythonExampleId } from '@elab/arduino';
import type { ProgramExample } from '../stores/programs';
import { ARDUINO_EXAMPLES } from './arduino-examples';
import { t } from './i18n';

export interface BoardExample extends ProgramExample {
  readonly id: string;
  readonly summary: string;
}

const ATTINY85_EXAMPLES: readonly BoardExample[] = [
  { id: 'parpadeo', name: t('Parpadeo'), summary: t('Un LED en PB1 se enciende y apaga cada medio segundo.'), sketch: tinyParpadeo },
  { id: 'brillo-pwm', name: t('Brillo con PWM'), summary: t('Un potenciómetro en PB2 regula el brillo de un LED en PB0.'), sketch: tinyBrillo },
  { id: 'serie-por-programa', name: t('Serie por programa'), summary: t('Envía texto por PB3 con SoftwareSerial: se ve en el analizador lógico.'), sketch: tinySerie },
];

const PYTHON_TEXTS: Readonly<Record<MicroPythonExampleId, Pick<BoardExample, 'name' | 'summary'>>> = {
  parpadeo: { name: t('Parpadeo'), summary: t('El LED de la placa se enciende y apaga cada medio segundo.') },
  pulsador: { name: t('Pulsador con interrupción'), summary: t('Un pulsador a GND enciende el LED y cuenta las pulsaciones.') },
  'brillo-pwm': { name: t('Brillo con PWM'), summary: t('Un potenciómetro regula el brillo de un LED.') },
  servo: { name: t('Servo SG90'), summary: t('Barre un servo de 0° a 180° en pasos de 30°.') },
  'lcd-i2c': { name: t('Pantalla LCD I2C'), summary: t('Escribe un saludo y los segundos en una LCD 16x2.') },
  'distancia-ultrasonidos': { name: t('Distancia HC-SR04'), summary: t('Mide la distancia y la escribe en la consola.') },
  dht11: { name: t('Temperatura y humedad DHT11'), summary: t('Lee el sensor cada segundo y lo escribe en la consola.') },
  dht22: { name: t('Temperatura y humedad DHT22'), summary: t('Lee el sensor cada dos segundos, con un decimal.') },
  'temperatura-ds18b20': { name: t('Temperatura DS18B20'), summary: t('Lee todos los DS18B20 de un pin. Necesitan una resistencia de 4,7 kΩ entre DQ y 3,3 V.') },
  'inclinacion-mpu6050': { name: t('Inclinación MPU6050'), summary: t('Calcula la inclinación con el acelerómetro, por I2C.') },
  'reloj-ds3231': { name: t('Reloj DS3231'), summary: t('Escribe la fecha, la hora y la temperatura cada segundo, por I2C.') },
  'rfid-rc522': { name: t('Tarjetas RFID RC522'), summary: t('Lee el UID y cuenta las visitas en la propia tarjeta, por SPI.') },
  'oled-ssd1306': { name: t('Pantalla OLED 128×64'), summary: t('Dibuja los segundos y una barra que avanza en una OLED por I2C.') },
  'nema17-a4988': { name: t('NEMA 17 con A4988'), summary: t('Una vuelta en cada sentido, con aceleración. VMOT va a una fuente aparte de 8 a 35 V.') },
  'motor-l298n': { name: t('Motor con puente H L298N'), summary: t('Acelera un motor en los dos sentidos y lo frena. La pila del motor va a +12V.') },
  'encoder-rotativo': { name: t('Encoder rotativo'), summary: t('Cuenta los pasos con una interrupción; el pulsador del eje pone la cuenta a cero.') },
  'teclado-4x4': { name: t('Teclado 4×4'), summary: t('Lee las teclas activando una fila cada vez y las escribe en la consola.') },
  'registro-74hc595': { name: t('Ocho LED con un 74HC595'), summary: t('Una luz que corre y una cuenta en binario con solo tres pines.') },
  'tira-ws2812': { name: t('Tira WS2812'), summary: t('Arcoíris que avanza en 8 LED direccionables.') },
  'tareas-asyncio': { name: t('Dos tareas con asyncio'), summary: t('Un LED que parpadea y un contador, a la vez.') },
  'wifi-servidor-web': { name: t('WiFi: página web'), summary: t('El ESP32 sirve una página que enciende su LED. Ábrela en la pestaña WiFi.') },
  'wifi-mqtt': { name: t('WiFi: MQTT'), summary: t('Publica una medida cada 2 s y obedece las órdenes que le llegan por MQTT.') },
  'wifi-peticion': { name: t('WiFi: pedir datos'), summary: t('Lee el tiempo y la hora de un servidor web, en JSON.') },
};

/** Ejemplos para una placa, con sus pines. */
export function examplesFor(board: BoardSpec): readonly BoardExample[] {
  if (board.language === 'micropython') return micropythonExamples(board.id).map((id) => ({ id, ...PYTHON_TEXTS[id], sketch: micropythonExample(id, board.id) }));
  return board.mcu === 'attiny85' ? ATTINY85_EXAMPLES : ARDUINO_EXAMPLES;
}
