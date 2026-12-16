import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { around } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 9 })
  .add('r1', 'passive.resistor', 6, 0, { resistance: 1000 })
  .add('r2', 'passive.resistor', 14, 0, { resistance: 2000 })
  .add('vm1', 'instrument.voltmeter', 6, -4)
  .add('vm2', 'instrument.voltmeter', 14, -4)
  .add('am1', 'instrument.ammeter', 24, 4, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 'r1.1')
  .wire('r1.2', 'r2.1')
  .wire('r2.2', 'am1.+')
  .wire('am1.-', 'v1.-')
  .wire('v1.-', 'gnd.G')
  .wire('vm1.+', 'r1.1')
  .wire('vm1.-', 'r1.2')
  .wire('vm2.+', 'r2.1')
  .wire('vm2.-', 'r2.2')
  .build();

export const serie: Tutorial = {
  id: 'circuitos-en-serie',
  level: 'principiante',
  order: 4,
  title: 'Circuitos en serie',
  summary: 'Una sola corriente para todos y la tensión repartida: el divisor de tensión.',
  objective: 'Comprobar que en un circuito **en serie** la corriente es la misma en todos los elementos, que las resistencias se suman y que la tensión de la fuente se reparte en proporción a cada resistencia (**divisor de tensión**).',
  materials: ['Fuente de 9 V', 'Resistencias de 1 kΩ y 2 kΩ', 'Dos voltímetros', 'Amperímetro', 'Tierra'],
  components: [
    { name: 'R1 y R2 en serie', description: 'Conectadas una detrás de otra: la resistencia total es `R1 + R2 = 3 kΩ`.' },
    { name: 'Voltímetros VM1 y VM2', description: 'Miden la caída de tensión de cada resistencia.' },
  ],
  steps: [
    'Calcula la corriente: `I = 9 V / (1 kΩ + 2 kΩ) = 3 mA`.',
    'Calcula la tensión de cada resistencia: `V1 = 3 mA · 1 kΩ = 3 V` y `V2 = 3 mA · 2 kΩ = 6 V`.',
    'Abre el circuito y simula el **Punto de operación**.',
    'Comprueba que `VM1 + VM2` es igual a la tensión de la fuente (ley de tensiones de Kirchhoff).',
  ],
  expected: 'Circulan **3 mA**; `R1` tiene **3 V** y `R2` tiene **6 V**.',
  commonErrors: [
    { error: 'Pensar que la corriente «se gasta» en la primera resistencia.', fix: 'En serie la corriente es la misma en todo el lazo; lo que se reparte es la tensión.' },
    { error: 'Calcular la corriente con una sola resistencia.', fix: 'Usa la resistencia total del lazo: la suma de todas.' },
  ],
  project: tutorialProject({ id: 'tut-serie', name: 'Tutorial: circuitos en serie', kind: 'analog', circuit }),
  checks: [
    { kind: 'reading', label: 'Corriente de 3 mA', component: 'am1', range: around(3e-3, 1) },
    { kind: 'reading', label: 'R1 tiene 3 V', component: 'vm1', range: around(3, 1) },
    { kind: 'reading', label: 'R2 tiene 6 V', component: 'vm2', range: around(6, 1) },
  ],
  exercises: [
    {
      id: 'mitad-de-tension',
      prompt: 'Cambia `R2` para que la fuente se reparta a partes iguales: 4,5 V en cada resistencia.',
      hint: 'En un divisor, la tensión se reparte en proporción a las resistencias: iguala R2 a R1.',
      checks: [{ kind: 'reading', label: 'R2 tiene 4,5 V', component: 'vm2', range: around(4.5, 1) }],
      solve: (p) => withProps(p, 'r2', { resistance: 1000 }),
    },
    {
      id: 'divisor-a-5v',
      prompt: 'Con `R1` = 1 kΩ, elige `R2` para obtener unos 5 V en `R2` (es el divisor que se usa para alimentar algo a 5 V desde 9 V).',
      hint: 'V2 = 9 · R2 / (R1 + R2). Prueba con 1,2 kΩ o 1,25 kΩ.',
      checks: [{ kind: 'reading', label: 'R2 tiene 5 V (±2 %)', component: 'vm2', range: around(5, 2) }],
      solve: (p) => withProps(p, 'r2', { resistance: 1250 }),
    },
  ],
  quiz: [
    {
      question: 'En un circuito en serie, la corriente…',
      options: ['es la misma en todos los elementos', 'es mayor en la resistencia más pequeña', 'se reparte entre las resistencias'],
      answer: 0,
      explanation: 'Solo hay un camino, así que toda la carga pasa por todos los elementos.',
    },
    {
      question: 'Resistencias de 220 Ω y 330 Ω en serie equivalen a…',
      options: ['132 Ω', '550 Ω', '110 Ω'],
      answer: 1,
      explanation: 'En serie las resistencias se suman.',
    },
    {
      question: 'En un divisor con R1 = R2, la tensión en R2 es…',
      options: ['toda la de la fuente', 'la mitad de la de la fuente', 'cero'],
      answer: 1,
      explanation: 'Con resistencias iguales la tensión se reparte a partes iguales.',
    },
  ],
};
