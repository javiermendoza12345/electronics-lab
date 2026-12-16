import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 12 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 4700 })
  .add('vm1', 'instrument.voltmeter', 6, -4)
  .add('am1', 'instrument.ammeter', 16, 4, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'am1.+')
  .wire('am1.-', 'v1.-')
  .wire('v1.-', 'gnd.G')
  .wire('vm1.+', 'r1.1')
  .wire('vm1.-', 'r1.2')
  .build();

export const leyOhm: Tutorial = {
  id: 'ley-de-ohm',
  level: 'principiante',
  order: 3,
  title: 'Ley de Ohm',
  summary: 'V = I · R: calcula una magnitud a partir de las otras dos y compruébalo simulando.',
  objective: 'Aplicar la **ley de Ohm**, `V = I · R`, para calcular la corriente, la tensión o la resistencia de un circuito, y verificar el cálculo con el simulador.',
  materials: ['Fuente de tensión continua de 12 V', 'Resistencia de 4,7 kΩ', 'Voltímetro', 'Amperímetro', 'Tierra'],
  components: [
    { name: 'Resistencia de 4,7 kΩ', description: 'Valor comercial de la serie E12. Con 12 V deja pasar `12 / 4700 ≈ 2,55 mA`.' },
    { name: 'Voltímetro y amperímetro', description: 'Permiten comprobar a la vez la tensión y la corriente de la resistencia.' },
  ],
  steps: [
    'Calcula a mano la corriente: `I = V / R = 12 V / 4700 Ω`.',
    'Abre el circuito y simula el **Punto de operación**.',
    'Compara la lectura del amperímetro con tu cálculo.',
    'Despeja la resistencia necesaria para 10 mA: `R = V / I = 12 / 0,01 = 1200 Ω`, y pruébala.',
  ],
  expected: 'El amperímetro marca **2,55 mA**, el valor que da la ley de Ohm.',
  commonErrors: [
    { error: 'Mezclar kΩ y Ω en el cálculo.', fix: 'Pasa todo a unidades básicas: 4,7 kΩ = 4700 Ω, 10 mA = 0,01 A.' },
    { error: 'Usar la tensión de la fuente cuando hay más elementos.', fix: 'La ley de Ohm se aplica a cada elemento con *su* tensión, no siempre la de la fuente.' },
  ],
  project: tutorialProject({ id: 'tut-ley-ohm', name: 'Tutorial: ley de Ohm', kind: 'analog', circuit }),
  checks: [{ kind: 'reading', label: 'I = 12 V / 4,7 kΩ ≈ 2,55 mA', component: 'am1', range: around(12 / 4700, 1) }],
  exercises: [
    {
      id: 'diez-miliamperios',
      prompt: 'Elige la resistencia `R1` para que circulen 10 mA con la fuente de 12 V.',
      hint: 'R = V / I. El valor comercial más cercano es 1,2 kΩ.',
      checks: [{ kind: 'reading', label: 'Circulan 10 mA (±5 %)', component: 'am1', range: around(10e-3, 5) }],
      solve: (p) => withProps(p, 'r1', { resistance: 1200 }),
    },
    {
      id: 'tension-necesaria',
      prompt: 'Con `R1` = 4,7 kΩ, ¿qué tensión necesita la fuente para que circulen 5 mA? Ajusta `V1`.',
      hint: 'V = I · R = 0,005 · 4700.',
      checks: [{ kind: 'reading', label: 'Circulan 5 mA (±2 %)', component: 'am1', range: around(5e-3, 2) }],
      solve: (p) => withProps(p, 'v1', { voltage: 23.5 }),
    },
  ],
  quiz: [
    {
      question: 'Una resistencia de 1 kΩ tiene 5 V. ¿Qué corriente circula?',
      options: ['5 A', '5 mA', '0,2 mA'],
      answer: 1,
      explanation: 'I = 5 / 1000 = 0,005 A = 5 mA.',
    },
    {
      question: 'Por una resistencia circulan 2 mA con 4 V. ¿Cuánto vale?',
      options: ['2 kΩ', '8 kΩ', '500 Ω'],
      answer: 0,
      explanation: 'R = V / I = 4 / 0,002 = 2000 Ω.',
    },
    {
      question: 'Si la resistencia se triplica y la tensión no cambia, la corriente…',
      options: ['se triplica', 'se divide entre tres', 'no cambia'],
      answer: 1,
      explanation: 'La corriente es inversamente proporcional a la resistencia.',
    },
  ],
};
