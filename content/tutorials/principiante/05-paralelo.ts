import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 8, { voltage: 6 })
  .add('am0', 'instrument.ammeter', 4, 0, {}, { ref: 'AM0' })
  .add('am1', 'instrument.ammeter', 14, 0, {}, { rotation: 90, ref: 'AM1' })
  .add('r1', 'passive.resistor', 14, 8, { resistance: 1000 }, { rotation: 90 })
  .add('am2', 'instrument.ammeter', 22, 0, {}, { rotation: 90, ref: 'AM2' })
  .add('r2', 'passive.resistor', 22, 8, { resistance: 3000 }, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 16)
  .wire('v1.+', 'am0.+', [{ x: 0, y: 0 }])
  .wire('am0.-', 'am1.+')
  .wire('am1.+', 'am2.+')
  .wire('am1.-', 'r1.1')
  .wire('am2.-', 'r2.1')
  .wire('r1.2', 'v1.-')
  .wire('r2.2', 'r1.2')
  .wire('v1.-', 'gnd.G')
  .build();

export const paralelo: Tutorial = {
  id: 'circuitos-en-paralelo',
  level: 'principiante',
  order: 5,
  title: 'Circuitos en paralelo',
  summary: 'La misma tensión en cada rama y la corriente repartida.',
  objective: 'Comprobar que en un circuito **en paralelo** todas las ramas tienen la misma tensión y que la corriente total es la suma de las corrientes de las ramas (ley de corrientes de Kirchhoff).',
  materials: ['Fuente de 6 V', 'Resistencias de 1 kΩ y 3 kΩ', 'Tres amperímetros', 'Tierra'],
  components: [
    { name: 'AM0', description: 'Mide la corriente total que entrega la fuente.' },
    { name: 'AM1 y AM2', description: 'Miden la corriente de cada rama.' },
    { name: 'R1 ∥ R2', description: 'Las dos resistencias comparten sus dos extremos: tienen la misma tensión.' },
  ],
  steps: [
    'Calcula la corriente de cada rama con la ley de Ohm: `6 V / 1 kΩ = 6 mA` y `6 V / 3 kΩ = 2 mA`.',
    'Suma las corrientes: la fuente entrega `8 mA`.',
    'Abre el circuito y simula el **Punto de operación**.',
    'Comprueba que la resistencia equivalente es `6 V / 8 mA = 750 Ω`, menor que la más pequeña de las dos.',
  ],
  expected: 'AM1 marca **6 mA**, AM2 marca **2 mA** y AM0, la suma, **8 mA**.',
  commonErrors: [
    { error: 'Sumar las resistencias en paralelo.', fix: 'En paralelo se suman las inversas: `1/Req = 1/R1 + 1/R2`.' },
    { error: 'Dejar una rama sin cerrar a tierra.', fix: 'Cada rama debe volver al `-` de la fuente; si no, por ella no circula corriente.' },
  ],
  project: tutorialProject({ id: 'tut-paralelo', name: 'Tutorial: circuitos en paralelo', kind: 'analog', circuit }),
  checks: [
    { kind: 'reading', label: 'Rama de R1: 6 mA', component: 'am1', range: around(6e-3, 1) },
    { kind: 'reading', label: 'Rama de R2: 2 mA', component: 'am2', range: around(2e-3, 1) },
    { kind: 'reading', label: 'Total: 8 mA', component: 'am0', range: around(8e-3, 1) },
  ],
  exercises: [
    {
      id: 'total-12ma',
      prompt: 'Cambia `R2` para que la fuente entregue 12 mA en total.',
      hint: 'R1 ya consume 6 mA, así que R2 también debe consumir 6 mA.',
      checks: [{ kind: 'reading', label: 'Total: 12 mA', component: 'am0', range: around(12e-3, 2) }],
      solve: (p) => withProps(p, 'r2', { resistance: 1000 }),
    },
    {
      id: 'equivalente-500',
      prompt: 'Elige `R1` para que la resistencia equivalente del paralelo sea 500 Ω (la fuente entrega 12 mA con `R2` = 3 kΩ).',
      hint: '1/500 − 1/3000 = 1/R1, es decir, R1 = 600 Ω.',
      checks: [
        { kind: 'reading', label: 'Total: 12 mA', component: 'am0', range: around(12e-3, 2) },
        { kind: 'reading', label: 'Rama de R2: sigue en 2 mA', component: 'am2', range: around(2e-3, 2) },
      ],
      solve: (p) => withProps(p, 'r1', { resistance: 600 }),
    },
  ],
  quiz: [
    {
      question: 'En un circuito en paralelo, la tensión de cada rama…',
      options: ['es la misma que la de la fuente', 'se reparte entre las ramas', 'depende del orden de las ramas'],
      answer: 0,
      explanation: 'Todas las ramas están conectadas entre los mismos dos nodos.',
    },
    {
      question: 'Dos resistencias de 2 kΩ en paralelo equivalen a…',
      options: ['4 kΩ', '2 kΩ', '1 kΩ'],
      answer: 2,
      explanation: 'Dos resistencias iguales en paralelo dan la mitad de su valor.',
    },
    {
      question: 'Si añades una rama más en paralelo, la corriente de la fuente…',
      options: ['aumenta', 'disminuye', 'no cambia'],
      answer: 0,
      explanation: 'Cada rama nueva es un camino más: la resistencia equivalente baja y la corriente total sube.',
    },
  ],
};
