import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/parpadeo/parpadeo.hex?raw';
import sketch from '@elab/arduino/examples/parpadeo/parpadeo.ino?raw';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  .add('r1', 'passive.resistor', 2, 4, { resistance: 1000 })
  .add('led1', 'semiconductor.led', 10, 4, { color: 'rojo' })
  .add('am1', 'instrument.ammeter', 18, 4)
  .wire('u1.D13', 'r1.1')
  .wire('r1.2', 'led1.A')
  .wire('led1.K', 'am1.+')
  .wire('am1.-', 'u1.GND2', [{ x: 24, y: 0 }, { x: -2, y: 0 }, { x: -2, y: 10 }])
  .build();

export const arduino: Tutorial = {
  id: 'arduino',
  level: 'intermedio',
  order: 6,
  title: 'Arduino',
  summary: 'Tu primer programa: el parpadeo de un LED con digitalWrite() y delay().',
  objective: 'Entender la estructura de un programa de Arduino (`setup()` y `loop()`), usar un pin como **salida digital** y ver en la co-simulación cómo el programa enciende y apaga un LED real del circuito.',
  materials: ['Arduino Uno', 'Resistencia de 1 kΩ', 'LED rojo', 'Amperímetro'],
  components: [
    { name: 'Arduino Uno', description: 'Placa con el microcontrolador ATmega328P a 16 MHz, emulado instrucción a instrucción con avr8js.' },
    { name: 'Pin D13', description: 'Salida digital: con `digitalWrite(13, HIGH)` da 5 V y con `LOW`, 0 V.' },
    { name: 'Resistencia y LED', description: 'El LED se enciende cuando D13 está en alto; la resistencia limita la corriente.' },
  ],
  steps: [
    'Abre el proyecto: la placa ya tiene cargado el programa compilado del sketch de abajo.',
    'Elige el análisis **Tiempo real (Arduino y mandos)** y pulsa **Iniciar**.',
    'El LED se enciende medio segundo y se apaga medio segundo, como manda `loop()`.',
    'Observa la corriente del amperímetro: unos 3 mA cuando el LED está encendido.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'D13 está en alto durante el primer medio segundo (LED encendido) y en bajo durante el siguiente (LED apagado), y así sucesivamente.',
  commonErrors: [
    { error: 'Olvidar `pinMode(13, OUTPUT)`.', fix: 'Sin configurarlo como salida, el pin queda como entrada y el LED apenas recibe corriente.' },
    { error: 'Conectar el LED sin resistencia al pin.', fix: 'Un pin del ATmega328P admite como mucho unos 20 mA: usa siempre una resistencia en serie.' },
  ],
  project: tutorialProject({
    id: 'tut-arduino',
    name: 'Tutorial: Arduino',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'Parpadeo', sketch, hex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'El LED parpadea cada medio segundo',
      steps: [
        { run: 0.3 },
        { expectPin: 'D13', level: 'high' },
        { expectLed: 'led1', lit: true },
        { run: 0.45 },
        { expectPin: 'D13', level: 'low' },
        { expectLed: 'led1', lit: false },
        { run: 0.5 },
        { expectPin: 'D13', level: 'high' },
      ],
    },
    { kind: 'arduino', label: 'Con el LED encendido circulan unos 3 mA', steps: [{ run: 0.05 }, { run: 0.4 }, { expectReading: 'am1', range: between(2.6e-3, 3.4e-3) }] },
  ],
  exercises: [
    {
      id: 'mas-brillo',
      prompt: 'El LED luce poco. Cambia `R1` para que conduzca entre 11 y 14 mA cuando está encendido.',
      hint: 'El pin da 5 V y el LED rojo se queda unos 1,9 V: R ≈ 3,1 V / 0,013 A. Prueba con 220 Ω.',
      checks: [{ kind: 'arduino', label: 'LED encendido con 11–14 mA', steps: [{ run: 0.05 }, { run: 0.4 }, { expectReading: 'AM1', range: between(11e-3, 14e-3) }] }],
      solve: (p) => withProps(p, 'r1', { resistance: 220 }),
    },
  ],
  quiz: [
    {
      question: '¿Cuántas veces se ejecuta `setup()`?',
      options: ['Una vez, al arrancar', 'Sin parar', 'Cada medio segundo'],
      answer: 0,
      explanation: '`setup()` se ejecuta una vez; después `loop()` se repite indefinidamente.',
    },
    {
      question: '`delay(500)` detiene el programa…',
      options: ['500 segundos', '500 milisegundos', '500 microsegundos'],
      answer: 1,
      explanation: 'delay() recibe milisegundos.',
    },
    {
      question: '¿Qué tensión da un pin en `HIGH` en el Arduino Uno?',
      options: ['3,3 V', '5 V', '12 V'],
      answer: 1,
      explanation: 'El ATmega328P del Uno trabaja a 5 V.',
    },
  ],
};
