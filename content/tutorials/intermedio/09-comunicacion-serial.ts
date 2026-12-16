import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/pulsador/pulsador.hex?raw';
import sketch from '@elab/arduino/examples/pulsador/pulsador.ino?raw';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  .add('sw1', 'electromechanical.pushbutton', 24, 4)
  .add('r1', 'passive.resistor', 2, 4, { resistance: 10_000 })
  .add('led1', 'semiconductor.led', 10, 4, { color: 'verde' })
  .wire('u1.D13', 'r1.1')
  .wire('r1.2', 'led1.A')
  .wire('led1.K', 'u1.GND2', [{ x: 16, y: 2 }, { x: -2, y: 2 }, { x: -2, y: 10 }])
  .wire('u1.D2', 'sw1.1')
  .wire('sw1.2', 'u1.GND', [{ x: 32, y: 4 }, { x: 32, y: 26 }, { x: 4, y: 26 }])
  .build();

export const comunicacionSerial: Tutorial = {
  id: 'comunicacion-serial',
  level: 'intermedio',
  order: 9,
  title: 'Comunicación serial',
  summary: 'Envía mensajes desde el Arduino al monitor serie con Serial.println().',
  objective: 'Usar el **puerto serie (UART)** del Arduino para informar de eventos: el programa lee un pulsador y envía «pulsado» o «suelto» por el monitor serie a 9600 baudios.',
  materials: ['Arduino Uno', 'Pulsador', 'Resistencia de 10 kΩ', 'LED verde'],
  components: [
    { name: 'Puerto serie', description: 'Pines D0 (RX) y D1 (TX). `Serial.begin(9600)` lo configura a 9600 bits por segundo.' },
    { name: 'Pulsador en D2', description: 'Va de D2 a GND; con `INPUT_PULLUP` el pin lee HIGH suelto y LOW pulsado.' },
    { name: 'LED en D13', description: 'Sigue al pulsador.' },
  ],
  steps: [
    'Abre el proyecto y arranca la simulación en **Tiempo real**.',
    'Abre el **Monitor serie** del panel de simulación.',
    'Mantén pulsado `SW1`: aparece «pulsado»; al soltarlo, «suelto».',
    'Fíjate en que el programa solo envía un mensaje cuando el estado *cambia*, no en cada vuelta de `loop()`.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'Cada pulsación escribe **pulsado** en el monitor serie y cada vez que se suelta, **suelto**.',
  commonErrors: [
    { error: 'Velocidad distinta en el monitor.', fix: 'El monitor debe estar a la misma velocidad que `Serial.begin()`, aquí 9600 baudios.' },
    { error: 'Usar D0 o D1 para otra cosa.', fix: 'Son los pines del puerto serie: si se conectan a otro circuito, la comunicación falla.' },
  ],
  project: tutorialProject({
    id: 'tut-comunicacion-serial',
    name: 'Tutorial: comunicación serial',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'Pulsador y LED', sketch, hex)],
  }),
  checks: [
    {
      kind: 'arduino',
      label: 'El monitor serie informa de cada pulsación',
      steps: [
        { run: 0.1 },
        { press: 'sw1', closed: true },
        { run: 0.1 },
        { expectSerial: 'pulsado\r\n' },
        { expectPin: 'D13', level: 'high' },
        { press: 'sw1', closed: false },
        { run: 0.1 },
        { expectSerial: 'pulsado\r\nsuelto\r\n' },
        { expectPin: 'D13', level: 'low' },
      ],
    },
  ],
  exercises: [
    {
      id: 'led-visible',
      prompt: 'Con 10 kΩ el LED apenas se ve al pulsar. Elige `R1` para que se encienda con claridad (más de 1 mA y menos de 20 mA).',
      hint: 'Con 330 Ω circulan unos 9 mA.',
      checks: [{ kind: 'arduino', label: 'El LED se enciende al pulsar', steps: [{ run: 0.1 }, { press: 'SW1', closed: true }, { run: 0.1 }, { expectLed: 'D1', lit: true }] }],
      solve: (p) => withProps(p, 'r1', { resistance: 330 }),
    },
  ],
  quiz: [
    {
      question: '¿Qué hace `Serial.println("hola")`?',
      options: ['Envía «hola» y un salto de línea', 'Lee «hola» del puerto', 'Enciende el LED'],
      answer: 0,
      explanation: 'println añade el final de línea (\\r\\n) tras el texto.',
    },
    {
      question: '¿Qué pines usa el puerto serie del Uno?',
      options: ['D2 y D3', 'D0 (RX) y D1 (TX)', 'A4 y A5'],
      answer: 1,
      explanation: 'La USART0 del ATmega328P está en D0 y D1.',
    },
    {
      question: 'Con `INPUT_PULLUP`, un pulsador a GND pulsado se lee como…',
      options: ['HIGH', 'LOW', 'Un valor aleatorio'],
      answer: 1,
      explanation: 'El pulsador lleva el pin a 0 V; suelto, la resistencia interna lo sube a 5 V.',
    },
  ],
};
