import { CircuitBuilder, arduinoProgram, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import hex from '@elab/arduino/examples/lectura-analogica/lectura-analogica.hex?raw';
import sketch from '@elab/arduino/examples/lectura-analogica/lectura-analogica.ino?raw';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'board.arduino-uno', 0, 10)
  // Divisor: 5 V — R1 — A0 — LDR — GND.
  .add('r1', 'passive.resistor', 12, 28, { resistance: 10_000 }, { rotation: 90 })
  .add('ldr1', 'sensor.ldr', 12, 36, { lux: 10 }, { rotation: 90 })
  .wire('u1.5V', 'r1.1', [{ x: 2, y: 26 }, { x: 12, y: 26 }])
  .chain('r1.2', 'ldr1.1')
  .wire('u1.A0', 'r1.2', [{ x: 8, y: 34 }])
  .wire('ldr1.2', 'u1.GND', [{ x: 4, y: 42 }])
  .build();

export const sensores: Tutorial = {
  id: 'sensores',
  level: 'intermedio',
  order: 7,
  title: 'Sensores',
  summary: 'Mide la luz con una fotorresistencia en un divisor de tensión y el ADC del Arduino.',
  objective: 'Convertir un **sensor resistivo** (una LDR, o un termistor NTC) en una tensión con un divisor y leerla con `analogRead()`, entendiendo cómo cambia la lectura con la magnitud medida.',
  materials: ['Arduino Uno', 'Fotorresistencia (LDR)', 'Resistencia de 10 kΩ'],
  components: [
    { name: 'LDR', description: 'Su resistencia baja con la luz: unos 20 kΩ a 10 lx (interior oscuro) y menos de 1 kΩ a 1000 lx (junto a una ventana).' },
    { name: 'Divisor de tensión', description: '`VA0 = 5 · RLDR / (R1 + RLDR)`: con más luz, menos resistencia y menos tensión en A0.' },
    { name: 'Termistor NTC', description: 'Funciona igual con la temperatura: 10 kΩ a 25 °C y menos al calentarse. Puedes sustituir la LDR por uno.' },
  ],
  steps: [
    'Abre el proyecto y pulsa **Ejecutar** en tiempo real.',
    'En el **Monitor serie** aparece la lectura de A0: con 10 lx, unos 682.',
    'En la pestaña **Mandos**, sube la iluminación de la LDR: la lectura baja.',
    'Comprueba el cálculo: a 1000 lx la LDR vale unos 800 Ω y `1023 · 0,8 / 10,8 ≈ 75`.',
  ],
  code: { language: 'arduino-cpp', text: sketch },
  expected: 'Con 10 lx el monitor serie muestra unos **682**; con 1000 lx, unos **75**.',
  commonErrors: [
    { error: 'Conectar la LDR sola entre 5 V y A0.', fix: 'Sin la resistencia fija no hay divisor: A0 marcaría siempre 5 V.' },
    { error: 'Esperar que la lectura sea proporcional a los lux.', fix: 'La LDR sigue una ley potencial: cada década de luz divide su resistencia por unas 5 veces.' },
    { error: 'Elegir una resistencia fija muy distinta de la LDR.', fix: 'La sensibilidad es máxima cuando R1 se parece a la resistencia del sensor en el punto de trabajo.' },
  ],
  project: tutorialProject({
    id: 'tut-sensores',
    name: 'Tutorial: Sensores',
    kind: 'arduino',
    circuit,
    simulation: { analysis: 'interactive' },
    code: [arduinoProgram('u1', 'Lectura analógica', sketch, hex)],
  }),
  checks: [
    { kind: 'arduino', label: 'Con 10 lx el ADC lee unos 682', steps: [{ run: 0.25 }, { expectSerialValue: between(672, 692) }] },
    { kind: 'arduino', label: 'Con 1000 lx el ADC lee unos 75', steps: [{ sensor: 'ldr1', value: 1000 }, { run: 0.25 }, { expectSerialValue: between(68, 82) }] },
  ],
  exercises: [
    {
      id: 'punto-medio',
      prompt: 'Cambia **R1** para que, con 10 lx, la lectura quede en el centro de la escala (unos 511).',
      hint: 'El divisor da la mitad de 5 V cuando R1 es igual a la LDR: 20 kΩ a 10 lx.',
      checks: [{ kind: 'arduino', label: 'Con 10 lx el ADC lee unos 511', steps: [{ run: 0.25 }, { expectSerialValue: between(500, 523) }] }],
      solve: (p) => withProps(p, 'r1', { resistance: 20_000 }),
    },
  ],
  quiz: [
    {
      question: 'En este divisor, si aumenta la luz, la lectura de A0…',
      options: ['sube', 'baja', 'no cambia'],
      answer: 1,
      explanation: 'La LDR está entre A0 y GND: menos resistencia, menos tensión en A0.',
    },
    {
      question: '¿Qué le pasa a un termistor NTC al calentarse?',
      options: ['Su resistencia sube', 'Su resistencia baja', 'Genera tensión'],
      answer: 1,
      explanation: 'NTC significa coeficiente de temperatura negativo: menos resistencia con más temperatura.',
    },
    {
      question: '¿Por qué se necesita la resistencia fija?',
      options: ['Para formar un divisor de tensión', 'Para proteger el Arduino del sol', 'Para calibrar el ADC'],
      answer: 0,
      explanation: 'El ADC mide tensiones: el divisor convierte el cambio de resistencia en un cambio de tensión.',
    },
  ],
};
