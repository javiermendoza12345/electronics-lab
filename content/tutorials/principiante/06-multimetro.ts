import { CircuitBuilder, extendCircuit, tutorialProject, type Tutorial } from '@elab/academy';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 330 })
  .add('led1', 'semiconductor.led', 14, 0, { color: 'verde' })
  .add('vm1', 'instrument.voltmeter', 14, -4)
  .add('am1', 'instrument.ammeter', 24, 4, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'led1.A')
  .wire('led1.K', 'am1.+')
  .wire('am1.-', 'v1.-')
  .wire('v1.-', 'gnd.G')
  .wire('vm1.+', 'led1.A')
  .wire('vm1.-', 'led1.K')
  .build();

export const multimetro: Tutorial = {
  id: 'uso-del-multimetro',
  level: 'principiante',
  order: 6,
  title: 'Uso del multímetro',
  summary: 'Mide tensiones en paralelo y corrientes en serie sin alterar el circuito.',
  objective: 'Usar el multímetro como **voltímetro** (en paralelo) y como **amperímetro** (en serie) para medir un circuito con un LED, y comprobar que las tensiones del lazo suman la de la fuente.',
  materials: ['Fuente de 5 V', 'Resistencia de 330 Ω', 'LED verde', 'Voltímetro', 'Amperímetro', 'Tierra'],
  components: [
    { name: 'Voltímetro (modo V del multímetro)', description: 'Resistencia interna ideal infinita: no desvía corriente del circuito.' },
    { name: 'Amperímetro (modo A del multímetro)', description: 'Resistencia interna ideal nula: no añade caída de tensión.' },
    { name: 'LED verde', description: 'Su tensión directa ronda los 2 V cuando conduce unos miliamperios.' },
  ],
  steps: [
    'Abre el circuito y simula el **Punto de operación**.',
    'Lee la tensión del LED en `VM1` y la corriente del lazo en `AM1`.',
    'Añade un segundo voltímetro desde la biblioteca (será `VM2`) y conéctalo a los dos extremos de `R1`: el `+` en el lado de la fuente.',
    'Simula otra vez y comprueba que `VM1 + VM2` suma 5 V.',
  ],
  expected: 'El LED tiene alrededor de **2 V** y circulan unos **9 mA**; la resistencia tiene el resto hasta 5 V.',
  commonErrors: [
    { error: 'Medir corriente con el voltímetro.', fix: 'El voltímetro va entre dos puntos; para medir corriente hay que abrir el cable e intercalar el amperímetro.' },
    { error: 'Invertir las puntas.', fix: 'La lectura sale negativa: el `+` del voltímetro debe ir al punto de mayor tensión.' },
  ],
  project: tutorialProject({ id: 'tut-multimetro', name: 'Tutorial: uso del multímetro', kind: 'analog', circuit }),
  checks: [
    { kind: 'reading', label: 'El LED tiene unos 2 V', component: 'vm1', range: between(1.8, 2.3) },
    { kind: 'reading', label: 'Circulan unos 9 mA', component: 'am1', range: between(8e-3, 10e-3) },
  ],
  exercises: [
    {
      id: 'medir-resistencia',
      prompt: 'Añade un voltímetro `VM2` en paralelo con `R1` (el `+` hacia la fuente) y mide su tensión.',
      hint: 'Arrastra un voltímetro al lienzo y une su `+` con el pin de `R1` que va a la fuente y su `−` con el que va al LED.',
      checks: [{ kind: 'reading', label: 'VM2 marca unos 3 V en R1', component: 'VM2', range: between(2.7, 3.2) }],
      solve: (p) => extendCircuit(p, (b) => b.add('vm2', 'instrument.voltmeter', 6, -4).wire('vm2.+', 'r1.1').wire('vm2.-', 'r1.2')),
    },
  ],
  quiz: [
    {
      question: 'Para medir la corriente de un LED con el multímetro…',
      options: ['se colocan las puntas en sus patas', 'se abre el circuito y se intercala el amperímetro', 'se mide la tensión de la fuente'],
      answer: 1,
      explanation: 'La corriente tiene que pasar por el amperímetro.',
    },
    {
      question: 'Un voltímetro ideal tiene una resistencia interna…',
      options: ['nula', 'infinita', 'de 1 kΩ'],
      answer: 1,
      explanation: 'Así no desvía corriente y no cambia lo que mide.',
    },
    {
      question: 'La lectura del voltímetro sale negativa. ¿Qué pasa?',
      options: ['El circuito está roto', 'Las puntas están invertidas', 'El voltímetro está en serie'],
      answer: 1,
      explanation: 'El signo indica qué punta está a mayor tensión.',
    },
  ],
};
