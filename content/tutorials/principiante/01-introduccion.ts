import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('v1', 'power.dc-voltage', 0, 4, { voltage: 5 })
  .add('s1', 'electromechanical.switch-spst', 4, 0, { closed: true })
  .add('r1', 'passive.resistor', 12, 0, { resistance: 330 })
  .add('led1', 'semiconductor.led', 20, 0, { color: 'rojo' })
  .add('am1', 'instrument.ammeter', 28, 4, {}, { rotation: 90 })
  .add('gnd', 'power.ground', 0, 12)
  .wire('v1.+', 's1.1')
  .chain('s1.2', 'r1.1')
  .chain('r1.2', 'led1.A')
  .wire('led1.K', 'am1.+')
  .wire('am1.-', 'v1.-')
  .wire('v1.-', 'gnd.G')
  .build();

export const introduccion: Tutorial = {
  id: 'introduccion-electronica',
  level: 'principiante',
  order: 1,
  title: 'Introducción a la electrónica',
  summary: 'Tu primer circuito: una fuente, un interruptor, una resistencia y un LED.',
  objective: 'Entender qué es un **circuito cerrado** y por qué la corriente solo circula cuando hay un camino completo desde el polo positivo hasta el negativo de la fuente.',
  materials: ['Fuente de tensión continua de 5 V', 'Interruptor', 'Resistencia de 330 Ω', 'LED rojo', 'Amperímetro', 'Tierra (referencia de 0 V)'],
  components: [
    { name: 'Fuente de tensión continua', description: 'Mantiene 5 V entre sus terminales `+` y `-`, como una pila o un cargador USB.' },
    { name: 'Interruptor', description: 'Abre o cierra el camino de la corriente. Cerrado se comporta casi como un cable.' },
    { name: 'Resistencia', description: 'Limita la corriente. Sin ella, el LED recibiría demasiada corriente y se quemaría.' },
    { name: 'LED', description: 'Diodo que emite luz cuando la corriente entra por el ánodo (`A`) y sale por el cátodo (`K`).' },
    { name: 'Amperímetro', description: 'Mide la corriente que lo atraviesa. Se conecta **en serie**, dentro del camino de la corriente.' },
  ],
  steps: [
    'Abre el circuito en el simulador con el botón **Abrir en el simulador**.',
    'Sigue el camino de la corriente: sale del `+` de la fuente, pasa por el interruptor, la resistencia, el LED y el amperímetro, y vuelve al `-`.',
    'Elige el análisis **Punto de operación** y pulsa **Simular**. El LED se ilumina y el amperímetro marca la corriente.',
    'Selecciona el interruptor y desmarca **Cerrado** en el panel de propiedades. Vuelve a simular: el camino queda abierto y la corriente cae a cero.',
  ],
  expected: 'Con el interruptor cerrado circulan unos **9,5 mA** y el LED se enciende. Con el interruptor abierto no circula corriente y el LED se apaga.',
  commonErrors: [
    { error: 'Olvidar la tierra.', fix: 'Todo circuito necesita un nodo de referencia de 0 V. Conecta el `-` de la fuente al símbolo de tierra.' },
    { error: 'Poner el LED al revés.', fix: 'La corriente debe entrar por el ánodo `A`. Si el cátodo `K` mira a la fuente, el LED no conduce.' },
    { error: 'Quitar la resistencia.', fix: 'Sin resistencia la corriente solo la limita el propio LED: en un circuito real se destruiría.' },
  ],
  project: tutorialProject({ id: 'tut-introduccion', name: 'Tutorial: introducción a la electrónica', kind: 'analog', circuit }),
  checks: [
    { kind: 'led', label: 'El LED se enciende con el interruptor cerrado', component: 'led1', lit: true },
    { kind: 'reading', label: 'El amperímetro marca unos 9,5 mA', component: 'am1', range: between(8.5e-3, 10.5e-3) },
  ],
  exercises: [
    {
      id: 'abrir-interruptor',
      prompt: 'Abre el interruptor `S1` y comprueba que el LED se apaga.',
      hint: 'Selecciona el interruptor y desmarca la propiedad **Cerrado**.',
      checks: [
        { kind: 'led', label: 'El LED está apagado', component: 'led1', lit: false },
        { kind: 'reading', label: 'No circula corriente', component: 'am1', range: between(-1e-6, 1e-6) },
      ],
      solve: (p) => withProps(p, 's1', { closed: false }),
    },
    {
      id: 'resistencia-1k',
      prompt: 'Cambia `R1` por una resistencia de 1 kΩ. El LED debe seguir encendido, pero con menos corriente (unos 3 mA).',
      hint: 'Escribe `1k` en la propiedad **Resistencia** de `R1`.',
      checks: [{ kind: 'reading', label: 'La corriente baja a unos 3 mA', component: 'am1', range: between(2.7e-3, 3.5e-3) }],
      solve: (p) => withProps(p, 'r1', { resistance: 1000 }),
    },
  ],
  quiz: [
    {
      question: '¿Qué hace falta para que circule corriente?',
      options: ['Que haya una fuente, aunque el circuito esté abierto', 'Un camino cerrado desde el + hasta el - de la fuente', 'Que el LED sea rojo'],
      answer: 1,
      explanation: 'La corriente necesita un recorrido completo. Un interruptor abierto corta el camino y la corriente se anula.',
    },
    {
      question: '¿Cómo se conecta un amperímetro?',
      options: ['En serie, dentro del camino de la corriente', 'En paralelo con la fuente', 'Entre cualquier punto y tierra'],
      answer: 0,
      explanation: 'El amperímetro mide la corriente que lo atraviesa, así que la corriente tiene que pasar por él.',
    },
    {
      question: '¿Para qué sirve la resistencia en serie con el LED?',
      options: ['Para que dé más luz', 'Para limitar la corriente y no dañar el LED', 'Para cambiar el color'],
      answer: 1,
      explanation: 'La resistencia fija la corriente: (5 V − tensión del LED) / R.',
    },
  ],
};
