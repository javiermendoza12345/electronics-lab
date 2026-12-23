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
import motorL298nHex from '@elab/arduino/examples/motor-l298n/motor-l298n.hex?raw';
import motorL298nIno from '@elab/arduino/examples/motor-l298n/motor-l298n.ino?raw';
import encoderHex from '@elab/arduino/examples/encoder-rotativo/encoder-rotativo.hex?raw';
import encoderIno from '@elab/arduino/examples/encoder-rotativo/encoder-rotativo.ino?raw';
import tecladoHex from '@elab/arduino/examples/teclado-4x4/teclado-4x4.hex?raw';
import tecladoIno from '@elab/arduino/examples/teclado-4x4/teclado-4x4.ino?raw';
import registroHex from '@elab/arduino/examples/registro-74hc595/registro-74hc595.hex?raw';
import registroIno from '@elab/arduino/examples/registro-74hc595/registro-74hc595.ino?raw';
import ds18b20Hex from '@elab/arduino/examples/temperatura-ds18b20/temperatura-ds18b20.hex?raw';
import ds18b20Ino from '@elab/arduino/examples/temperatura-ds18b20/temperatura-ds18b20.ino?raw';
import mpu6050Hex from '@elab/arduino/examples/inclinacion-mpu6050/inclinacion-mpu6050.hex?raw';
import mpu6050Ino from '@elab/arduino/examples/inclinacion-mpu6050/inclinacion-mpu6050.ino?raw';
import ds3231Hex from '@elab/arduino/examples/reloj-ds3231/reloj-ds3231.hex?raw';
import ds3231Ino from '@elab/arduino/examples/reloj-ds3231/reloj-ds3231.ino?raw';
import rfidHex from '@elab/arduino/examples/rfid-rc522/rfid-rc522.hex?raw';
import rfidIno from '@elab/arduino/examples/rfid-rc522/rfid-rc522.ino?raw';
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
  { id: 'temperatura-ds18b20', name: t('Temperatura DS18B20'), summary: t('Lee todos los DS18B20 del pin 2. Necesitan una resistencia de 4,7 kΩ entre DQ y 5 V.'), sketch: ds18b20Ino, hex: ds18b20Hex },
  { id: 'inclinacion-mpu6050', name: t('Inclinación MPU6050'), summary: t('Calcula la inclinación y la velocidad de giro con la biblioteca de Adafruit, en A4 y A5.'), sketch: mpu6050Ino, hex: mpu6050Hex },
  { id: 'reloj-ds3231', name: t('Reloj DS3231'), summary: t('Escribe la fecha, la hora y la temperatura cada segundo con RTClib, en A4 y A5.'), sketch: ds3231Ino, hex: ds3231Hex },
  { id: 'rfid-rc522', name: t('Tarjetas RFID RC522'), summary: t('Lee el UID, enciende el LED del pin 6 si está autorizado y cuenta las visitas en la tarjeta. Aliméntalo a 3,3 V.'), sketch: rfidIno, hex: rfidHex },
  { id: 'oled-ssd1306', name: t('Pantalla OLED 128×64'), summary: t('Dibuja los segundos y una barra que avanza en una OLED en A4 y A5.'), sketch: oledIno, hex: oledHex },
  { id: 'nema17-a4988', name: t('NEMA 17 con A4988'), summary: t('Una vuelta en cada sentido, con aceleración: STEP en 3, DIR en 4 y EN en 5. VMOT va a una fuente aparte.'), sketch: nema17Ino, hex: nema17Hex },
  { id: 'motor-l298n', name: t('Motor con puente H L298N'), summary: t('Acelera un motor en los dos sentidos y lo frena: ENA en 9, IN1 en 8 e IN2 en 7. La pila del motor va a +12V.'), sketch: motorL298nIno, hex: motorL298nHex },
  { id: 'encoder-rotativo', name: t('Encoder rotativo'), summary: t('Cuenta los pasos con una interrupción: CLK en 2, DT en 3 y SW en 4, que pone la cuenta a cero.'), sketch: encoderIno, hex: encoderHex },
  { id: 'teclado-4x4', name: t('Teclado 4×4'), summary: t('Cerradura con clave (1234 y #), con la biblioteca Keypad: filas en 9 a 6 y columnas en 5 a 2.'), sketch: tecladoIno, hex: tecladoHex },
  { id: 'registro-74hc595', name: t('Ocho LED con un 74HC595'), summary: t('Una luz que corre y una cuenta en binario con solo tres pines: SER en 11, SRCLK en 13 y RCLK en 10.'), sketch: registroIno, hex: registroHex },
  { id: 'tira-ws2812', name: t('Tira WS2812'), summary: t('Arcoíris que avanza en 8 LED direccionables del pin 6.'), sketch: tiraIno, hex: tiraHex },
];
