import { defineComponent, type PinDef, type PinKind, type SymbolShape } from '@elab/component-sdk';
import { arc, line, text } from './shapes.js';

/**
 * Periféricos para Arduino: servo, motores paso a paso con driver, sensor de distancia por
 * ultrasonidos, sensores de temperatura y humedad, pantallas LCD y OLED con I2C y tira de LED
 * direccionables. Eléctricamente son su consumo; el protocolo lo simula la co-simulación
 * con el microcontrolador (solo en tiempo real).
 */

const analog = (element: string) => ({ ngspice: { kind: 'analog', element }, mna: { kind: 'analog', element } }) as const;
const pin = (id: string, x: number, y: number, kind: PinKind, label = id): PinDef => ({ id, label, kind, position: { x, y } });
const box = (x: number, y: number, width: number, height: number): SymbolShape => ({ type: 'rect', x, y, width, height });

/** Caja con los pines a la izquierda (x = 0), cada uno con su patilla y su rótulo. */
function leftPins(pins: readonly PinDef[]): SymbolShape[] {
  return pins.flatMap((p) => [line(0, p.position.y, 1, p.position.y), text(2.2, p.position.y, p.id, 8)]);
}

/** Pines en el borde inferior (y = bottom), con patilla hacia arriba y rótulo. */
function bottomPins(pins: readonly PinDef[], bottom: number): SymbolShape[] {
  return pins.flatMap((p) => [line(p.position.x, bottom, p.position.x, bottom - 1), text(p.position.x, bottom - 1.6, p.id, 7)]);
}

const servoPins = [pin('GND', 0, 0, 'power'), pin('VCC', 0, 2, 'power'), pin('SIG', 0, 4, 'digital-in')];

export const servo = defineComponent({
  typeId: 'actuator.servo',
  version: 1,
  name: 'Servomotor SG90',
  category: 'actuator',
  refPrefix: 'M',
  pins: servoPins,
  properties: [],
  symbol: { width: 9, height: 6, shapes: [box(1, -1, 7, 6), ...leftPins(servoPins), { type: 'circle', x: 6, y: 2, radius: 1.2 }, line(6, 2, 7.6, 0.8)] },
  models: analog('SERVO'),
  docs: {
    description:
      'Microservo de 180°: el ángulo lo fija el ancho del pulso de SIG (544 µs = 0°, 2400 µs = 180°, los límites de la biblioteca Servo), repetido cada 20 ms. Usa la biblioteca Servo y conecta SIG a un pin digital.',
  },
});

const stepperPins = [pin('IN1', 0, 0, 'digital-in'), pin('IN2', 0, 2, 'digital-in'), pin('IN3', 0, 4, 'digital-in'), pin('IN4', 0, 6, 'digital-in'), pin('VCC', 0, 8, 'power', '+5V'), pin('GND', 0, 10, 'power')];

export const stepper = defineComponent({
  typeId: 'actuator.stepper',
  version: 1,
  name: 'Motor paso a paso con driver',
  category: 'actuator',
  refPrefix: 'M',
  pins: stepperPins,
  properties: [],
  symbol: { width: 12, height: 10, shapes: [box(1, -1, 5, 12), ...leftPins(stepperPins), { type: 'circle', x: 9, y: 5, radius: 2.4 }, text(9, 5, 'M', 12), line(6, 5, 6.6, 5)] },
  models: analog('STEPPER'),
  docs: {
    description:
      'Motor unipolar 28BYJ-48 con su placa ULN2003: cada entrada IN1–IN4 activa una bobina. Con medio paso da 4096 pasos por vuelta (2048 a paso completo). Con la biblioteca Stepper usa el orden de pines IN1, IN3, IN2, IN4.',
  },
});

const a4988Pins = [
  pin('EN', 0, 0, 'digital-in'),
  pin('MS1', 0, 2, 'digital-in'),
  pin('MS2', 0, 4, 'digital-in'),
  pin('MS3', 0, 6, 'digital-in'),
  pin('STEP', 0, 8, 'digital-in'),
  pin('DIR', 0, 10, 'digital-in'),
  pin('VCC', 0, 12, 'power', 'VDD'),
  pin('GND', 0, 14, 'power'),
  pin('VMOT', 0, 16, 'power'),
];

export const nema17 = defineComponent({
  typeId: 'actuator.stepper-a4988',
  version: 1,
  name: 'Motor NEMA 17 con driver A4988',
  category: 'actuator',
  refPrefix: 'M',
  pins: a4988Pins,
  properties: [],
  symbol: { width: 14, height: 16, shapes: [box(1, -1, 5, 18), ...leftPins(a4988Pins), { type: 'circle', x: 10.5, y: 8, radius: 3 }, text(10.5, 8, 'M', 12), line(6, 8, 7.5, 8)] },
  models: analog('A4988'),
  docs: {
    description:
      'Motor bipolar NEMA 17 de 200 pasos por vuelta (1,8°) con su driver A4988: cada pulso de STEP avanza un paso en el sentido de DIR. MS1–MS3 eligen el micropaso (000 paso completo, 100 medio, 010 cuarto, 110 octavo, 111 dieciseisavo) y EN en alto suelta el motor. VMOT necesita de 8 a 35 V de una fuente aparte, con la masa común; VDD, de 3 a 5,5 V. RESET y SLEEP ya van unidos en la placa. No se simula la pérdida de pasos por exceso de velocidad o de carga.',
  },
});

const sonarPins = [pin('VCC', 0, 4, 'power'), pin('TRIG', 2, 4, 'digital-in'), pin('ECHO', 4, 4, 'digital-out'), pin('GND', 6, 4, 'power')];

export const sonar = defineComponent({
  typeId: 'sensor.ultrasonic',
  version: 1,
  name: 'Sensor de distancia HC-SR04',
  category: 'sensor',
  refPrefix: 'U',
  pins: sonarPins,
  properties: [{ key: 'distance', label: 'Distancia al obstáculo', type: 'number', unit: 'cm', default: 50, min: 2, max: 400 }],
  valueProperty: 'distance',
  symbol: {
    width: 6,
    height: 5,
    shapes: [box(-1, -2, 8, 5), { type: 'circle', x: 1, y: -0.5, radius: 1.1 }, { type: 'circle', x: 5, y: -0.5, radius: 1.1 }, ...bottomPins(sonarPins, 4)],
  },
  models: analog('SONAR'),
  docs: {
    description:
      'Sensor de distancia por ultrasonidos: tras un pulso de 10 µs en TRIG, ECHO se pone en alto durante 58 µs por centímetro (ida y vuelta del sonido). Mídelo con pulseIn(ECHO, HIGH). La distancia se cambia con su mando en tiempo real.',
  },
});

const dhtPins = [pin('VCC', 0, 6, 'power'), pin('DATA', 2, 6, 'digital-io'), pin('GND', 4, 6, 'power')];

export const dht11 = defineComponent({
  typeId: 'sensor.dht11',
  version: 1,
  name: 'Sensor de temperatura y humedad DHT11',
  category: 'sensor',
  refPrefix: 'U',
  pins: dhtPins,
  properties: [
    { key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: 0, max: 50 },
    { key: 'humidity', label: 'Humedad relativa', type: 'number', unit: '%', default: 50, min: 20, max: 90 },
  ],
  symbol: { width: 4, height: 6, shapes: [box(-1, -1, 6, 6), ...bottomPins(dhtPins, 6), text(2, 1.4, 'DHT11', 9)] },
  models: analog('DHT'),
  docs: {
    description:
      'Sensor digital de un solo hilo: el Arduino tira de DATA a 0 durante 18 ms y el sensor responde con 40 bits (humedad, temperatura y suma de control) codificados por la duración de cada pulso. Usa la biblioteca DHT. El módulo lleva la resistencia de pull-up.',
  },
});

export const dht22 = defineComponent({
  ...dht11,
  typeId: 'sensor.dht22',
  name: 'Sensor de temperatura y humedad DHT22',
  properties: [
    { key: 'temperature', label: 'Temperatura', type: 'number', unit: '°C', default: 25, min: -40, max: 80 },
    { key: 'humidity', label: 'Humedad relativa', type: 'number', unit: '%', default: 50, min: 0, max: 100 },
  ],
  symbol: { width: 4, height: 6, shapes: [box(-1, -1, 6, 6), ...bottomPins(dhtPins, 6), text(2, 1.4, 'DHT22', 9)] },
  models: analog('DHT22'),
  docs: {
    description:
      'El hermano preciso del DHT11 (también AM2302): mide de −40 a 80 °C y de 0 a 100 % de humedad con un decimal, incluidas temperaturas bajo cero. Usa el mismo hilo y la misma biblioteca DHT, con DHT dht(pin, DHT22). El módulo lleva la resistencia de pull-up. El sensor real necesita 2 s entre lecturas.',
  },
});

const lcdPins = [pin('GND', 0, 0, 'power'), pin('VCC', 0, 2, 'power'), pin('SDA', 0, 4, 'digital-io'), pin('SCL', 0, 6, 'digital-in')];

export const lcdI2c = defineComponent({
  typeId: 'display.lcd-i2c',
  version: 1,
  name: 'Pantalla LCD 16×2 I2C',
  category: 'display',
  refPrefix: 'LCD',
  pins: lcdPins,
  properties: [{ key: 'address', label: 'Dirección I2C', type: 'enum', default: '0x27', options: ['0x27', '0x3F', '0x20'] }],
  valueProperty: 'address',
  symbol: { width: 20, height: 6, shapes: [box(1, -1, 19, 8), ...leftPins(lcdPins), box(5, 0.5, 13, 5)] },
  models: analog('LCD_I2C'),
  docs: {
    description:
      'LCD de 2 líneas de 16 caracteres (controlador HD44780) con adaptador I2C PCF8574. Conecta SDA a A4 y SCL a A5 y usa la biblioteca LiquidCrystal_I2C. Simula la escritura de texto, el borrado, el cursor y la luz de fondo.',
  },
});

export const oledI2c = defineComponent({
  typeId: 'display.oled-ssd1306',
  version: 1,
  name: 'Pantalla OLED 128×64 I2C',
  category: 'display',
  refPrefix: 'OLED',
  pins: lcdPins,
  properties: [{ key: 'address', label: 'Dirección I2C', type: 'enum', default: '0x3C', options: ['0x3C', '0x3D'] }],
  valueProperty: 'address',
  symbol: { width: 14, height: 6, shapes: [box(1, -1, 13, 8), ...leftPins(lcdPins), box(4.6, 0.4, 8.6, 5), text(8.9, 2.9, 'OLED', 10)] },
  models: analog('OLED_I2C'),
  docs: {
    description:
      'Pantalla gráfica de 0,96" con controlador SSD1306: 128×64 puntos que brillan solos. Conecta SDA a A4 y SCL a A5 y usa las bibliotecas Adafruit_SSD1306 y Adafruit_GFX, con display.begin(SSD1306_SWITCHCAPVCC, 0x3C). Lo dibujado aparece al llamar a display.display(). No se simula el desplazamiento automático (startscroll).',
  },
});

const pixelPins = [pin('GND', 0, 0, 'power'), pin('VCC', 0, 2, 'power', '+5V'), pin('DIN', 0, 4, 'digital-in')];

export const neopixel = defineComponent({
  typeId: 'display.ws2812-strip',
  version: 1,
  name: 'Tira de LED RGB WS2812',
  category: 'display',
  refPrefix: 'LED',
  pins: pixelPins,
  properties: [{ key: 'count', label: 'Número de LED', type: 'number', default: 8, min: 1, max: 64 }],
  valueProperty: 'count',
  symbol: {
    width: 18,
    height: 4,
    shapes: [box(1, -1, 17, 6), ...leftPins(pixelPins), ...[0, 1, 2, 3, 4, 5].map((i): SymbolShape => ({ type: 'circle', x: 6 + 2 * i, y: 2, radius: 0.7 })), line(...arc(4.2, 2, 0.4, 0, 360, 8))],
  },
  models: analog('NEOPIXEL'),
  docs: {
    description:
      'LED RGB direccionables en cadena (WS2812B, «NeoPixel»): reciben 24 bits por LED (verde, rojo, azul) por un solo hilo a 800 kHz. Usa la biblioteca Adafruit NeoPixel. Cada LED gasta hasta 60 mA en blanco: alimenta una tira larga aparte.',
  },
});

export const ARDUINO_PARTS = [servo, stepper, nema17, sonar, dht11, dht22, lcdI2c, oledI2c, neopixel] as const;
