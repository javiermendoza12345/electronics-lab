import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 1000 })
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

export const voltajeCorriente: Tutorial = {
  id: 'voltaje-corriente-resistencia',
  level: 'principiante',
  order: 2,
  title: 'Voltaje, corriente y resistencia',
  summary: 'Las tres magnitudes básicas y cómo se miden con voltímetro y amperímetro.',
  objective: 'Distinguir la **tensión** (diferencia de potencial, en voltios), la **corriente** (carga que circula por segundo, en amperios) y la **resistencia** (oposición al paso de corriente, en ohmios).',
  materials: ['Fuente de tensión continua de 5 V', 'Resistencia de 1 kΩ', 'Voltímetro', 'Amperímetro', 'Tierra'],
  components: [
    { name: 'Voltímetro', description: 'Mide la tensión entre sus dos terminales. Se conecta **en paralelo** con el elemento que se mide y no altera el circuito.' },
    { name: 'Amperímetro', description: 'Mide la corriente que lo atraviesa. Se conecta **en serie** y se comporta como un cable.' },
    { name: 'Resistencia', description: 'Su valor, en ohmios (Ω), indica cuánto se opone al paso de la corriente. 1 kΩ son 1000 Ω.' },
  ],
  steps: [
    'Abre el circuito: la fuente alimenta una resistencia de 1 kΩ.',
    'Observa que el voltímetro está conectado a los dos extremos de la resistencia y el amperímetro forma parte del camino de la corriente.',
    'Simula el **Punto de operación**. El voltímetro marca la tensión de la resistencia y el amperímetro la corriente.',
    'Cambia la tensión de la fuente a 10 V y vuelve a simular: la corriente se duplica.',
  ],
  expected: 'La resistencia tiene los 5 V de la fuente y por ella circulan **5 mA**.',
  commonErrors: [
    { error: 'Conectar el amperímetro en paralelo.', fix: 'Un amperímetro en paralelo cortocircuita el elemento. Debe ir en serie, interrumpiendo el cable.' },
    { error: 'Confundir mA con A.', fix: '1 mA es una milésima de amperio: 5 mA = 0,005 A.' },
  ],
  project: tutorialProject({ id: 'tut-voltaje-corriente', name: 'Tutorial: voltaje, corriente y resistencia', kind: 'analog', circuit }),
  checks: [
    { kind: 'reading', label: 'La resistencia tiene 5 V', component: 'vm1', range: around(5, 1) },
    { kind: 'reading', label: 'Circulan 5 mA', component: 'am1', range: around(5e-3, 1) },
  ],
  exercises: [
    {
      id: 'resistencia-2k2',
      prompt: 'Sustituye `R1` por una resistencia de 2,2 kΩ. ¿Cuánta corriente circula ahora?',
      hint: 'Escribe `2.2k` en la resistencia. La corriente debe bajar a algo más de 2 mA.',
      checks: [{ kind: 'reading', label: 'Circulan unos 2,27 mA', component: 'am1', range: around(5 / 2200, 2) }],
      solve: (p) => withProps(p, 'r1', { resistance: 2200 }),
    },
    {
      id: 'fuente-10v',
      prompt: 'Vuelve a la resistencia de 1 kΩ y sube la fuente a 10 V. Comprueba que la corriente se duplica.',
      hint: 'Cambia la propiedad **Tensión** de la fuente `V1`.',
      checks: [
        { kind: 'reading', label: 'La resistencia tiene 10 V', component: 'vm1', range: around(10, 1) },
        { kind: 'reading', label: 'Circulan 10 mA', component: 'am1', range: around(10e-3, 1) },
      ],
      solve: (p) => withProps(p, 'v1', { voltage: 10 }),
    },
  ],
  quiz: [
    {
      question: '¿En qué unidad se mide la corriente?',
      options: ['Voltios (V)', 'Amperios (A)', 'Ohmios (Ω)'],
      answer: 1,
      explanation: 'La corriente se mide en amperios; la tensión en voltios y la resistencia en ohmios.',
    },
    {
      question: '¿Cómo se conecta un voltímetro?',
      options: ['En serie', 'En paralelo con lo que se mide', 'Siempre entre la fuente y tierra'],
      answer: 1,
      explanation: 'La tensión es una diferencia entre dos puntos: el voltímetro se coloca entre esos dos puntos.',
    },
    {
      question: 'Si se duplica la tensión sobre una resistencia fija, la corriente…',
      options: ['se duplica', 'se reduce a la mitad', 'no cambia'],
      answer: 0,
      explanation: 'Con la resistencia fija, la corriente es proporcional a la tensión.',
    },
  ],
};
