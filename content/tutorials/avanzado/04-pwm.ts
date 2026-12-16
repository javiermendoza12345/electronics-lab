import { CircuitBuilder, arduinoProgram, extendCircuit, tutorialProject, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/pwm-niveles/pwm-niveles.hex?raw';
import sketch from '@elab/arduino/examples/pwm-niveles/pwm-niveles.ino?raw';
import { around } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  .add('r1', 'passive.resistor', 10, 2, { resistance: 10_000 })
  .add('c1', 'passive.capacitor-electrolytic', 18, 2, { capacitance: 10e-6 }, { rotation: 90 })
  .add('vm1', 'instrument.voltmeter', 24, 2, {}, { rotation: 90 })
  .wire('u1.D9', 'r1.1')
  .wire('r1.2', 'c1.+')
  .wire('c1.+', 'vm1.+')
  .wire('vm1.-', 'c1.-')
  .wire('c1.-', 'u1.GND2', [{ x: -2, y: 8 }, { x: -2, y: 10 }])
  .build();

/** Tensión media de la salida PWM: ciclo de trabajo · 5 V. */
const mean = (duty: number): number => (duty / 255) * 5;

export const pwm: Tutorial = {
  id: 'pwm',
  level: 'avanzado',
  order: 4,
  title: 'PWM',
  summary: 'Modulación por ancho de pulso: el ciclo de trabajo fija la tensión media.',
  objective: 'Entender la **modulación por ancho de pulso**: el pin conmuta entre 0 y 5 V a unos 490 Hz y la fracción de tiempo en alto (**ciclo de trabajo**) fija la tensión media que ve una carga lenta, como un motor o un filtro RC.',
  materials: ['Arduino Uno', 'Resistencia de 10 kΩ', 'Condensador de 10 µF', 'Voltímetro'],
  components: [
    { name: 'Pin D9 (temporizador 1)', description: '`analogWrite(9, n)` genera PWM con ciclo de trabajo `n/255`.' },
    { name: 'Filtro RC', description: 'Promedia la señal: su tensión es la media de la onda PWM.' },
  ],
  steps: [
    'Abre el proyecto y arranca la simulación en **Tiempo real**.',
    'El programa recorre los ciclos de trabajo 0, 64, 128, 191 y 255, medio segundo cada uno, y los anuncia por el monitor serie.',
    'Observa el voltímetro: 0 V, 1,25 V, 2,5 V, 3,75 V y 5 V.',
    'Calcula la media para cualquier valor: `V = n / 255 · 5 V`.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'El voltímetro sube en escalones de 1,25 V: unos **1,25 V** con 64, **2,5 V** con 128 y **3,75 V** con 191.',
  commonErrors: [
    { error: 'Usar analogWrite() en un pin sin PWM.', fix: 'En el Uno solo D3, D5, D6, D9, D10 y D11 tienen PWM (marcados con ~).' },
    { error: 'Pensar que el pin da una tensión intermedia.', fix: 'El pin solo da 0 o 5 V; lo intermedio es la *media* en el tiempo.' },
  ],
  project: tutorialProject({ id: 'tut-pwm', name: 'Tutorial: PWM', kind: 'arduino', circuit, simulation: { analysis: 'interactive' }, code: [arduinoProgram('u1', 'PWM por niveles', sketch, hex)] }),
  checks: [
    {
      kind: 'arduino',
      label: 'Cada nivel da su tensión media',
      steps: [
        { run: 0.8 },
        { run: 0.15 },
        { expectReading: 'vm1', range: around(mean(64), 10) },
        { run: 0.35 },
        { run: 0.15 },
        { expectReading: 'vm1', range: around(mean(128), 8) },
        { expectSerial: 'ciclo de trabajo: 128\r\n' },
        { run: 0.35 },
        { run: 0.15 },
        { expectReading: 'vm1', range: around(mean(191), 6) },
      ],
    },
  ],
  exercises: [
    {
      id: 'media-sin-filtro',
      prompt: 'Añade un segundo voltímetro `VM2` directamente entre D9 y GND, sin filtro. El simulador muestra la media de cada intervalo: ¿coincide con la del filtro?',
      hint: 'Une el `+` de VM2 a D9 y el `−` a GND. La media de una onda PWM no depende del filtro.',
      checks: [{ kind: 'arduino', label: 'VM2 marca unos 2,5 V con ciclo 128', steps: [{ run: 1.2 }, { run: 0.25 }, { expectReading: 'VM2', range: around(mean(128), 6) }] }],
      solve: (p) => extendCircuit(p, (b) => b.add('vm2', 'instrument.voltmeter', 10, -4).wire('vm2.+', 'u1.D9', [{ x: 10, y: -4 }]).wire('vm2.-', 'u1.GND2', [{ x: 16, y: -6 }, { x: -4, y: -6 }, { x: -4, y: 10 }])),
    },
  ],
  quiz: [
    {
      question: '¿Qué tensión media da analogWrite(9, 64)?',
      options: ['0,64 V', 'Unos 1,25 V', '3,2 V'],
      answer: 1,
      explanation: '64 / 255 · 5 V ≈ 1,25 V.',
    },
    {
      question: 'El ciclo de trabajo es…',
      options: ['la frecuencia de la señal', 'la fracción del periodo en alto', 'la amplitud'],
      answer: 1,
      explanation: 'Un ciclo del 50 % está en alto la mitad del tiempo.',
    },
    {
      question: '¿Por qué un motor «ve» la media del PWM?',
      options: ['Porque su inercia y su inductancia filtran la señal', 'Porque el pin da tensión continua', 'No la ve'],
      answer: 0,
      explanation: 'La carga es mucho más lenta que la conmutación.',
    },
  ],
};
