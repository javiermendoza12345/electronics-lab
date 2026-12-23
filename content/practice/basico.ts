import { CircuitBuilder, arduinoProgram, withProps, type ArduinoStep } from '@elab/academy';
import dadoHex from '@elab/arduino/examples/dado-electronico/dado-electronico.hex?raw';
import dadoIno from '@elab/arduino/examples/dado-electronico/dado-electronico.ino?raw';
import botonHex from '@elab/arduino/examples/boton-pull-down/boton-pull-down.hex?raw';
import botonIno from '@elab/arduino/examples/boton-pull-down/boton-pull-down.ino?raw';
import reflejosHex from '@elab/arduino/examples/juego-de-reflejos/juego-de-reflejos.hex?raw';
import reflejosIno from '@elab/arduino/examples/juego-de-reflejos/juego-de-reflejos.ino?raw';
import lecturaHex from '@elab/arduino/examples/lectura-analogica/lectura-analogica.hex?raw';
import lecturaIno from '@elab/arduino/examples/lectura-analogica/lectura-analogica.ino?raw';
import monitorHex from '@elab/arduino/examples/monitor-serie/monitor-serie.hex?raw';
import monitorIno from '@elab/arduino/examples/monitor-serie/monitor-serie.ino?raw';
import parpadeoHex from '@elab/arduino/examples/parpadeo/parpadeo.hex?raw';
import parpadeoIno from '@elab/arduino/examples/parpadeo/parpadeo.ino?raw';
import semaforoHex from '@elab/arduino/examples/semaforo/semaforo.hex?raw';
import semaforoIno from '@elab/arduino/examples/semaforo/semaforo.ino?raw';
import sieteHex from '@elab/arduino/examples/siete-segmentos/siete-segmentos.hex?raw';
import sieteIno from '@elab/arduino/examples/siete-segmentos/siete-segmentos.ino?raw';
import zumbadorHex from '@elab/arduino/examples/zumbador-tonos/zumbador-tonos.hex?raw';
import zumbadorIno from '@elab/arduino/examples/zumbador-tonos/zumbador-tonos.ino?raw';
import { between } from '../tutorials/shared';
import { DOWN, practiceProject } from './helpers';
import { apagadorEscalera, contactosSobrecarga } from './instalaciones';
import type { PracticeProject } from './model';
import { linterna } from './potencia';
import { BOTTOM, RIGHT_X, UNO_ID, addUno, buttonToGround, ledRows, potOnAnalog, rowOf } from './uno-layout';

const REALTIME = { analysis: 'interactive' } as const;
const RUN_STEPS = 'Pulsa **Iniciar simulación** (análisis *Tiempo real*): la placa ejecuta el programa compilado del sketch.';

// ───────────────────────── Blink ─────────────────────────

const blink: PracticeProject = {
  id: 'blink-arduino',
  level: 'basico',
  title: 'Blink con Arduino',
  summary: 'El «hola, mundo» de Arduino: un LED que se enciende y se apaga cada medio segundo.',
  concepts: ['Arduino', 'Salida digital', 'delay()'],
  explanation: [
    'Todo programa de Arduino tiene dos funciones: `setup()` se ejecuta una vez al arrancar y `loop()` se repite sin parar.',
    '`pinMode(13, OUTPUT)` convierte el pin en salida; `digitalWrite(13, HIGH)` le da 5 V y `LOW`, 0 V. `delay(500)` espera medio segundo.',
    'La resistencia de 220 Ω limita la corriente del LED a unos 13 mA.',
  ],
  steps: [RUN_STEPS, 'Cambia el número de `delay()` en el editor de código, compila y vuelve a iniciar.'],
  expected: 'El LED se enciende medio segundo y se apaga medio segundo.',
  variations: [{ text: 'Haz que parpadee el doble de rápido: `delay(250)`.' }, { text: 'Escribe el SOS en Morse: tres cortos, tres largos y tres cortos.' }],
  code: { language: 'arduino-cpp', text: parpadeoIno },
  project: practiceProject('blink-arduino', 'Blink', {
    kind: 'arduino',
    circuit: ledRows(addUno(new CircuitBuilder()), [{ pin: 13, led: 'led1', resistor: 'r1', color: 'rojo' }]).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Parpadeo', parpadeoIno, parpadeoHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'El LED parpadea cada medio segundo',
      steps: [{ run: 0.05 }, { run: 0.4 }, { expectLed: 'led1', lit: true }, { run: 0.15 }, { run: 0.35 }, { expectLed: 'led1', lit: false }, { run: 0.15 }, { run: 0.35 }, { expectLed: 'led1', lit: true }],
    },
  ],
};

// ───────────────────────── Semáforo ─────────────────────────

const semaforoLeds = [
  { pin: 12, led: 'rojo', resistor: 'r1', color: 'rojo' },
  { pin: 10, led: 'ambar', resistor: 'r2', color: 'amarillo' },
  { pin: 8, led: 'verde', resistor: 'r3', color: 'verde' },
];

const lights = (verde: boolean, ambar: boolean, rojo: boolean): ArduinoStep[] => [
  { expectLed: 'verde', lit: verde },
  { expectLed: 'ambar', lit: ambar },
  { expectLed: 'rojo', lit: rojo },
];

const semaforo: PracticeProject = {
  id: 'semaforo-arduino',
  level: 'basico',
  title: 'Semáforo con 3 LEDs',
  summary: 'Verde, ámbar y rojo con los tiempos de un semáforo real, controlados por Arduino.',
  concepts: ['Secuencias', 'Funciones', 'Varias salidas'],
  explanation: [
    'Cada LED va a su pin con su propia resistencia. La función `luz()` enciende solo el LED que le pasas y apaga los otros dos: así nunca hay dos luces a la vez.',
    'El programa es una **secuencia** de estados con su duración: verde 3 s, ámbar 1 s y rojo 3 s.',
  ],
  steps: [RUN_STEPS, 'Abre el **monitor serie**: el programa dice qué luz está encendida.'],
  expected: 'Verde durante 3 s, ámbar 1 s y rojo 3 s, y vuelta a empezar.',
  variations: [{ text: 'Añade un LED verde para peatones que se encienda solo con el rojo de los coches.' }, { text: 'Haz que el ámbar parpadee tres veces antes del rojo.' }],
  code: { language: 'arduino-cpp', text: semaforoIno },
  project: practiceProject('semaforo-arduino', 'Semáforo', {
    kind: 'arduino',
    circuit: ledRows(addUno(new CircuitBuilder()), semaforoLeds).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Semáforo', semaforoIno, semaforoHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Verde 3 s, ámbar 1 s y rojo 3 s',
      // Cada lectura es la media desde el paso anterior: se mide dentro de cada fase.
      steps: [
        { run: 0.2 },
        { run: 2.5 },
        ...lights(true, false, false),
        { run: 0.5 },
        { run: 0.6 },
        ...lights(false, true, false),
        { run: 0.4 },
        { run: 2.5 },
        ...lights(false, false, true),
        { expectSerial: 'Rojo' },
        { run: 0.5 },
        { run: 1 },
        ...lights(true, false, false),
      ],
    },
  ],
};

// ───────────────────────── Botón con pull-down ─────────────────────────

function botonCircuit() {
  const b = ledRows(addUno(new CircuitBuilder()), [{ pin: 13, led: 'led1', resistor: 'r1', color: 'rojo' }], [2, 3, 4]);
  const row = rowOf(2, [2, 3, 4, 13]);
  return b
    .add('r2', 'passive.resistor', RIGHT_X, row, { resistance: 10_000 })
    .add('sw1', 'electromechanical.pushbutton', RIGHT_X, row - 5)
    .wire('r2.1', `${UNO_ID}.D2`)
    .wire('sw1.1', 'r2.1')
    .wire('r2.2', `${UNO_ID}.GND`, [
      { x: RIGHT_X + 10, y: row },
      { x: RIGHT_X + 10, y: BOTTOM.y + 4 },
      { x: BOTTOM.gnd, y: BOTTOM.y + 4 },
    ])
    .wire('sw1.2', `${UNO_ID}.5V`, [
      { x: RIGHT_X + 14, y: row - 5 },
      { x: RIGHT_X + 14, y: BOTTOM.y + 6 },
      { x: BOTTOM.v5, y: BOTTOM.y + 6 },
    ])
    .build();
}

const boton: PracticeProject = {
  id: 'boton-pull-down',
  level: 'basico',
  title: 'Botón con resistencia pull-down',
  summary: 'Un pulsador enciende un LED. La resistencia pull-down evita que la entrada quede «flotando».',
  concepts: ['Entrada digital', 'Pull-down', 'digitalRead()'],
  explanation: [
    'Una entrada sin nada conectado no está ni a 0 ni a 5 V: **flota** y lee valores al azar. La resistencia de 10 kΩ a GND (*pull-down*) la mantiene en `LOW` mientras el botón está suelto.',
    'Al pulsar, el botón une el pin con 5 V y se lee `HIGH`. La resistencia es grande para que por ella apenas circulen 0,5 mA.',
    'El programa detecta el **flanco**: cuenta una pulsación cuando el estado pasa de `LOW` a `HIGH`, no mientras se mantiene pulsado.',
  ],
  steps: [RUN_STEPS, 'Mantén pulsado el botón `SW1` (haz clic sobre él) y mira el LED.', 'Abre el monitor serie: cuenta las pulsaciones.'],
  expected: 'El LED se enciende mientras el botón está pulsado y el monitor serie cuenta cada pulsación.',
  variations: [
    { text: 'Cambia el programa para que cada pulsación encienda o apague el LED (como un interruptor).' },
    { text: 'Quita la resistencia y usa `INPUT_PULLUP` con el botón a GND: la lógica se invierte.' },
  ],
  code: { language: 'arduino-cpp', text: botonIno },
  project: practiceProject('boton-pull-down', 'Botón con pull-down', { kind: 'arduino', circuit: botonCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Botón', botonIno, botonHex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'El LED sigue al botón y se cuentan las pulsaciones',
      steps: [
        { run: 0.1 },
        { expectPin: 'D2', level: 'low' },
        { expectLed: 'led1', lit: false },
        { press: 'sw1', closed: true },
        { run: 0.1 },
        { expectLed: 'led1', lit: true },
        { press: 'sw1', closed: false },
        { run: 0.1 },
        { expectLed: 'led1', lit: false },
        { expectSerial: 'Pulsaciones: 1' },
      ],
    },
  ],
};

// ───────────────────────── PWM con potenciómetro ─────────────────────────

const pwm: PracticeProject = {
  id: 'pwm-potenciometro',
  level: 'basico',
  title: 'Atenuar un LED con PWM y potenciómetro',
  summary: 'El potenciómetro de A0 regula el brillo del LED del pin 9: lectura analógica y salida PWM.',
  concepts: ['analogRead()', 'PWM', 'analogWrite()'],
  explanation: [
    '`analogRead(A0)` convierte la tensión del cursor (0 a 5 V) en un número de 0 a 1023.',
    'Un pin digital no puede dar 2,5 V, pero puede encenderse y apagarse muy deprisa: eso es el **PWM**. `analogWrite(9, valor)` fija la fracción del tiempo que está en alto (0 a 255) y el LED brilla según la media.',
    'Por eso el programa divide la lectura entre 4: pasa de 0–1023 a 0–255.',
  ],
  steps: [RUN_STEPS, 'Gira el mando del potenciómetro sobre el lienzo y mira el LED.', 'Abre el monitor serie para ver la lectura.'],
  expected: 'Con el potenciómetro al máximo el LED brilla del todo y el monitor muestra 1023; al mínimo se apaga.',
  variations: [{ text: 'Invierte el sentido: `analogWrite(9, 255 - valor / 4)`.' }, { text: 'Cambia el LED por un motor con un transistor: el mismo PWM regula la velocidad.' }],
  code: { language: 'arduino-cpp', text: lecturaIno },
  project: practiceProject('pwm-potenciometro', 'PWM con potenciómetro', {
    kind: 'arduino',
    circuit: potOnAnalog(ledRows(addUno(new CircuitBuilder()), [{ pin: 9, led: 'led1', resistor: 'r1', color: 'verde' }]), 'rv1', 0, { position: 100 }).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Lectura analógica', lecturaIno, lecturaHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Al máximo, lectura de 1023 y LED encendido',
      steps: [{ run: 0.35 }, { expectSerialValue: between(1015, 1023) }, { run: 0.2 }, { expectLed: 'led1', lit: true }],
    },
    {
      kind: 'arduino',
      label: 'Al mínimo, lectura de 0 y LED apagado',
      steps: [{ pot: 'rv1', position: 0 }, { run: 0.35 }, { expectSerialValue: between(0, 8) }, { run: 0.2 }, { expectLed: 'led1', lit: false }],
    },
  ],
};

// ───────────────────────── Luz nocturna ─────────────────────────

const luzNocturna: PracticeProject = {
  id: 'luz-nocturna-ldr',
  level: 'basico',
  title: 'Luz nocturna automática',
  summary: 'Una LDR y un transistor encienden un LED cuando se hace de noche, sin microcontrolador.',
  concepts: ['Transistor NPN', 'LDR', 'Interruptor electrónico'],
  explanation: [
    'R1 (47 kΩ) y la LDR forman un divisor que alimenta la **base** del transistor. Con luz, la LDR baja a menos de 1 kΩ y la base se queda casi a 0 V: el transistor no conduce.',
    'A oscuras la LDR sube a unos 100 kΩ, la base pasa de 0,7 V y el transistor se satura: deja pasar la corriente del LED de colector a emisor.',
    'Una corriente de base pequeña (0,2 mA) controla una de colector mucho mayor (14 mA): esa es la ganancia del transistor.',
  ],
  steps: ['Simula el **Punto de operación**: con 1 lx (de noche) el LED se enciende.', 'Sube la iluminación de la LDR a 1000 lx y vuelve a simular.'],
  expected: 'A oscuras (1 lx) el LED se enciende; con luz (1000 lx) se apaga.',
  variations: [
    {
      text: 'Pon la LDR a 1000 lx (de día): el LED se apaga.',
      apply: (p) => withProps(p, 'ldr1', { lux: 1000 }),
      checks: [{ kind: 'led', label: 'De día el LED está apagado', component: 'led1', lit: false }],
    },
    { text: 'Cambia R1 por un potenciómetro para ajustar a qué nivel de luz se enciende.' },
  ],
  project: practiceProject('luz-nocturna-ldr', 'Luz nocturna', {
    kind: 'analog',
    circuit: new CircuitBuilder()
      .add('v1', 'power.dc-voltage', 0, 0, { voltage: 9 })
      .add('r2', 'passive.resistor', 16, -18, { resistance: 470 }, DOWN)
      .add('led1', 'semiconductor.led', 16, -10, { color: 'amarillo' }, DOWN)
      .add('r1', 'passive.resistor', 8, -6, { resistance: 47_000 }, DOWN)
      .add('q1', 'semiconductor.npn', 12, 0, { model: '2N2222' })
      .add('ldr1', 'sensor.ldr', 8, 2, { lux: 1 }, DOWN)
      .add('gnd', 'power.ground', 0, 12)
      .wire('v1.+', 'r2.1', [{ x: 0, y: -18 }])
      .wire('r1.1', 'v1.+', [{ x: 8, y: -18 }, { x: 0, y: -18 }])
      .chain('r2.2', 'led1.A')
      .chain('led1.K', 'q1.C')
      .chain('r1.2', 'q1.B')
      .chain('r1.2', 'ldr1.1')
      .wire('v1.-', 'ldr1.2', [{ x: 0, y: 10 }, { x: 8, y: 10 }])
      .wire('q1.E', 'ldr1.2', [{ x: 16, y: 10 }, { x: 8, y: 10 }])
      .wire('v1.-', 'gnd.G')
      .build(),
  }),
  checks: [{ kind: 'led', label: 'A oscuras el LED está encendido', component: 'led1', lit: true }],
};

// ───────────────────────── Zumbador ─────────────────────────

function buzzerCircuit() {
  const row = rowOf(8, [8]);
  return addUno(new CircuitBuilder())
    .add('bz1', 'actuator.buzzer', RIGHT_X, row)
    .wire('bz1.+', `${UNO_ID}.D8`)
    .wire('bz1.-', `${UNO_ID}.GND2`, [
      { x: RIGHT_X + 10, y: row },
      { x: RIGHT_X + 10, y: row - 4 },
      { x: 0, y: row - 4 },
    ])
    .build();
}

const zumbador: PracticeProject = {
  id: 'zumbador-tonos',
  level: 'basico',
  title: 'Zumbador con tonos',
  summary: 'La escala musical Do-Re-Mi en un zumbador con la función tone().',
  concepts: ['tone()', 'Frecuencia', 'Arrays'],
  explanation: [
    'Un sonido es una vibración: cuantas más veces por segundo, más agudo. `tone(8, 440)` hace que el pin 8 cambie de nivel 440 veces por segundo: la nota La.',
    'Las frecuencias y los nombres de las notas están en dos **arrays**, y un bucle `for` los recorre en orden.',
    '`noTone()` corta el sonido entre nota y nota para que se distingan.',
  ],
  steps: [RUN_STEPS, 'Abre el monitor serie: muestra la nota y su frecuencia.'],
  expected: 'Suenan las ocho notas de la escala, una cada 400 ms, y se repiten tras un segundo de silencio.',
  variations: [{ text: 'Escribe una melodía conocida con sus notas y duraciones en dos arrays.' }, { text: 'Añade un botón para que la melodía suene solo al pulsarlo (un timbre).' }],
  code: { language: 'arduino-cpp', text: zumbadorIno },
  project: practiceProject('zumbador-tonos', 'Zumbador con tonos', { kind: 'arduino', circuit: buzzerCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, 'Zumbador', zumbadorIno, zumbadorHex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'Suena la escala Do, Re, Mi…',
      steps: [{ run: 0.2 }, { expectSerial: 'Do: 262 Hz' }, { run: 1.6 }, { expectSerial: 'Sol: 392 Hz' }, { run: 1.4 }, { expectSerial: 'Do agudo: 523 Hz' }],
    },
  ],
};

// ───────────────────────── Dado electrónico ─────────────────────────

const DADO_PINS = [2, 3, 4, 5, 6, 7, 8];
const dadoLeds = DADO_PINS.map((pin, i) => ({ pin, led: `led${i + 1}`, resistor: `r${i + 1}`, color: 'rojo' }));

const dado: PracticeProject = {
  id: 'dado-electronico',
  level: 'basico',
  title: 'Dado electrónico',
  summary: 'Siete LED colocados como los puntos de un dado y un botón para tirar.',
  concepts: ['random()', 'Bits', 'INPUT_PULLUP'],
  explanation: [
    'Cada cara del dado es un número de 7 bits: el bit 0 es el LED del pin 2, el bit 1 el del pin 3… El array `CARAS` guarda qué LED se encienden para cada número.',
    '`random(1, 7)` da un número del 1 al 6. Para que no salga siempre la misma serie, `randomSeed(micros())` usa como semilla el instante exacto en que pulsas.',
    'El botón va a GND y usa la resistencia **pull-up interna** (`INPUT_PULLUP`): suelto lee `HIGH` y pulsado, `LOW`. No hace falta resistencia externa.',
  ],
  steps: [RUN_STEPS, 'Pulsa el botón y suéltalo: los LED dan vueltas y se quedan con un número.', 'En la vista realista, coloca los LED como en un dado: pines 2 y 3 arriba, 4, 5 y 6 en medio, 7 y 8 abajo.'],
  expected: 'Tras cada pulsación sale un número del 1 al 6 en los LED y en el monitor serie.',
  variations: [{ text: 'Cuenta cuántas veces sale cada número en 60 tiradas: ¿es un dado justo?' }],
  code: { language: 'arduino-cpp', text: dadoIno },
  project: practiceProject('dado-electronico', 'Dado electrónico', {
    kind: 'arduino',
    circuit: buttonToGround(ledRows(addUno(new CircuitBuilder()), dadoLeds, [9]), 9, 'sw1', [...DADO_PINS, 9]).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Dado', dadoIno, dadoHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Al pulsar sale un número del 1 al 6',
      steps: [
        { run: 0.2 },
        { expectSerial: 'Pulsa el boton' },
        { press: 'sw1', closed: true },
        { run: 0.1 },
        { press: 'sw1', closed: false },
        { run: 1 },
        { expectSerial: 'Dado: ' },
        { expectSerialValue: between(1, 6) },
      ],
    },
  ],
};

// ───────────────────────── Monitor serie ─────────────────────────

const monitor: PracticeProject = {
  id: 'monitor-serie-potenciometro',
  level: 'basico',
  title: 'Monitor serie: leer un potenciómetro',
  summary: 'Envía al ordenador la lectura del conversor analógico y la tensión en milivoltios.',
  concepts: ['Monitor serie', 'Conversor A/D', 'Escalado'],
  explanation: [
    'El conversor analógico-digital del ATmega328P tiene 10 bits: divide 0–5 V en 1024 escalones de unos 4,9 mV.',
    'Para pasar a milivoltios se multiplica por 5000 y se divide entre 1023. Se usa `long` porque 1023 · 5000 no cabe en un `int` de 16 bits (máximo 32767).',
    '`Serial.print()` escribe sin salto de línea y `Serial.println()` termina la línea.',
  ],
  steps: [RUN_STEPS, 'Abre el **monitor serie**.', 'Gira el potenciómetro: la lectura y la tensión cambian.'],
  expected: 'Con el cursor al 50 % el monitor muestra unos **512** y **2500 mV**.',
  variations: [{ text: 'Muestra también la posición en tanto por ciento (0–100 %) con `map()`.' }],
  code: { language: 'arduino-cpp', text: monitorIno },
  project: practiceProject('monitor-serie-potenciometro', 'Monitor serie', {
    kind: 'arduino',
    circuit: potOnAnalog(addUno(new CircuitBuilder()), 'rv1', 0, { position: 50 }).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Monitor serie', monitorIno, monitorHex)],
  }),
  checks: [
    { kind: 'arduino', label: 'Al 50 % llegan unos 2500 mV', steps: [{ run: 0.6 }, { expectSerial: 'A0 = 51' }, { expectSerialValue: between(2450, 2550) }] },
    { kind: 'arduino', label: 'Al 100 % llegan 5000 mV', steps: [{ pot: 'rv1', position: 100 }, { run: 0.6 }, { expectSerialValue: between(4950, 5000) }] },
  ],
};

// ───────────────────────── Display de 7 segmentos ─────────────────────────

const SEGMENT_PINS = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
/** Pin de cada segmento (como en el sketch): elegidos para que ningún cable se cruce. */
const SEGMENT_TO_PIN: Readonly<Record<string, number>> = { a: 7, b: 8, c: 2, d: 3, e: 4, f: 6, g: 5 };
/** Altura a la que cada cable cruza hacia su pin del display: los de arriba por encima, los de abajo por debajo. */
const SEGMENT_LEVEL: Readonly<Record<string, number>> = { b: -42, a: -40, f: -38, g: -36, e: -22, d: -20, c: -18 };
const DISPLAY_X = RIGHT_X + 24;
/** Columna de cada pin del display colocado en DISPLAY_X (g f COM a b arriba; e d COM c dp abajo). */
const SEGMENT_X: Readonly<Record<string, number>> = { g: 0, f: 2, a: 6, b: 8, e: 0, d: 2, c: 6 };

function sieteCircuit() {
  const pins = Object.values(SEGMENT_TO_PIN);
  const b = addUno(new CircuitBuilder()).add('ds1', 'display.seven-segment', DISPLAY_X, -34, { common: 'cátodo', color: 'rojo' });
  SEGMENT_PINS.forEach((seg, i) => {
    const pin = SEGMENT_TO_PIN[seg] ?? 2;
    const row = rowOf(pin, pins);
    const column = RIGHT_X + 8 + 2 * (8 - pin);
    const level = SEGMENT_LEVEL[seg] ?? 0;
    b.add(`r${i + 1}`, 'passive.resistor', RIGHT_X, row, { resistance: 220 });
    b.wire(`r${i + 1}.1`, `${UNO_ID}.D${pin}`);
    b.wire(`r${i + 1}.2`, `ds1.${seg}`, [
      { x: column, y: row },
      { x: column, y: level },
      { x: DISPLAY_X + (SEGMENT_X[seg] ?? 0), y: level },
    ]);
  });
  return b.wire('ds1.COM', `${UNO_ID}.GND2`, [{ x: DISPLAY_X + 4, y: -46 }, { x: 0, y: -46 }]).build();
}

const digit = (on: string): ArduinoStep[] => SEGMENT_PINS.map((s) => ({ expectPin: `D${SEGMENT_TO_PIN[s] ?? 0}`, level: on.includes(s) ? 'high' : 'low' }));

const sieteSegmentos: PracticeProject = {
  id: 'contador-7-segmentos',
  level: 'basico',
  title: 'Display de 7 segmentos: contador de 0 a 9',
  summary: 'Siete LED en forma de 8 forman cualquier cifra. Un Arduino cuenta de 0 a 9.',
  concepts: ['Display', 'Tablas de bits', 'Cátodo común'],
  explanation: [
    'Un display de 7 segmentos son 7 LED (de la `a` a la `g`) con el **cátodo común** unido a GND. Cada segmento necesita su resistencia. El array `SEGMENTOS` dice a qué pin va cada uno.',
    'Para cada cifra hay que saber qué segmentos se encienden: el array `CIFRAS` lo guarda en binario (bit 0 = a, bit 6 = g). El 0 enciende todos menos la `g`.',
    'La función `mostrar()` recorre los 7 bits y escribe cada uno en su pin.',
  ],
  steps: [RUN_STEPS, 'Mira el display: cambia de cifra cada segundo.'],
  expected: 'El display muestra 0, 1, 2… 9 y vuelve a empezar, una cifra por segundo.',
  variations: [{ text: 'Añade un botón para contar pulsaciones en vez de segundos.' }, { text: 'Amplía la tabla con las letras A, b, C, d, E y F para contar en hexadecimal.' }],
  code: { language: 'arduino-cpp', text: sieteIno },
  project: practiceProject('contador-7-segmentos', 'Contador 7 segmentos', { kind: 'arduino', circuit: sieteCircuit(), simulation: REALTIME, code: [arduinoProgram(UNO_ID, '7 segmentos', sieteIno, sieteHex)] }),
  checks: [
    { kind: 'arduino', label: 'Muestra el 0 y luego el 1', steps: [{ run: 0.5 }, ...digit('abcdef'), { run: 1 }, ...digit('bc'), { expectSerial: 'Cifra: 1' }] },
    { kind: 'arduino', label: 'A los 8 s muestra el 8 con todos los segmentos', steps: [{ run: 8.5 }, ...digit('abcdefg')] },
  ],
};

// ───────────────────────── Juego de reflejos ─────────────────────────

const REFLEJOS_PINS = [2, 3, 11, 12, 13];

const reflejos: PracticeProject = {
  id: 'juego-de-reflejos',
  level: 'basico',
  title: 'Juego de reflejos para dos jugadores',
  summary: 'Cuando se enciende el LED central, gana quien antes pulse su botón. ¡Sin salidas falsas!',
  concepts: ['millis()', 'Estados', 'Varias entradas'],
  explanation: [
    'El programa espera un tiempo al azar (2 a 3 s) con `millis()` en lugar de `delay()`: así puede vigilar los botones mientras espera y detectar una **salida falsa**.',
    'Al encenderse el LED «¡Ya!» mide el tiempo de reacción restando dos lecturas de `millis()`.',
    'Los botones van a GND con `INPUT_PULLUP`; el LED del jugador que gana se queda encendido 2 s.',
  ],
  steps: [RUN_STEPS, 'Espera a que se encienda el LED central (`YA`) y pulsa `J1` o `J2`.', 'El monitor serie dice quién gana y su tiempo de reacción.'],
  expected: 'Gana el primero que pulsa después de que se encienda el LED central; si alguien pulsa antes, pierde.',
  variations: [{ text: 'Guarda el mejor tiempo de la partida y muéstralo en el monitor serie.' }, { text: 'Juega al mejor de cinco rondas con un marcador.' }],
  code: { language: 'arduino-cpp', text: reflejosIno },
  project: practiceProject('juego-de-reflejos', 'Juego de reflejos', {
    kind: 'arduino',
    circuit: buttonToGround(
      buttonToGround(
        ledRows(
          addUno(new CircuitBuilder()),
          [
            { pin: 11, led: 'led_j1', resistor: 'r1', color: 'azul' },
            { pin: 12, led: 'led_j2', resistor: 'r2', color: 'verde' },
            { pin: 13, led: 'led_ya', resistor: 'r3', color: 'rojo' },
          ],
          [2, 3],
        ),
        2,
        'j1',
        REFLEJOS_PINS,
        'J1',
      ),
      3,
      'j2',
      REFLEJOS_PINS,
      'J2',
    ).build(),
    simulation: REALTIME,
    code: [arduinoProgram(UNO_ID, 'Reflejos', reflejosIno, reflejosHex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'Se enciende el LED central y gana el jugador 1',
      steps: [
        { run: 3.1 },
        { expectSerial: 'YA!' },
        { expectLed: 'led_ya', lit: true },
        { press: 'j1', closed: true },
        { run: 0.1 },
        { expectSerial: 'Gana el jugador 1' },
        { expectLed: 'led_j1', lit: true },
        { expectLed: 'led_ya', lit: false },
      ],
    },
    {
      kind: 'arduino',
      label: 'Una salida falsa del jugador 2 da la victoria al 1',
      steps: [{ run: 0.5 }, { press: 'j2', closed: true }, { run: 0.1 }, { expectSerial: 'salida falsa del 2' }, { expectLed: 'led_j1', lit: true }],
    },
  ],
};

export const BASICO: readonly PracticeProject[] = [blink, semaforo, boton, pwm, luzNocturna, zumbador, dado, monitor, sieteSegmentos, reflejos, linterna, apagadorEscalera, contactosSobrecarga];
