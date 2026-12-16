import { CircuitBuilder, tutorialProject, withProps, type Tutorial } from '@elab/academy';
import { between } from '../shared';

const circuit = new CircuitBuilder()
  .add('u1', 'analog.opamp', 14, 10)
  .add('vi', 'power.dc-voltage', 8, 11, { voltage: 0.5 })
  .add('r1', 'passive.resistor', 4, 9, { resistance: 1000 })
  .add('r2', 'passive.resistor', 14, 4, { resistance: 9000 })
  .add('vp', 'power.dc-voltage', 28, 6, { voltage: 12 })
  .add('vn', 'power.dc-voltage', 32, 14, { voltage: 12 })
  .add('vm1', 'instrument.voltmeter', 24, 10, {}, { rotation: 90 })
  .add('g1', 'power.ground', 4, 12)
  .add('g2', 'power.ground', 8, 19)
  .add('g3', 'power.ground', 28, 14)
  .add('g4', 'power.ground', 24, 17)
  // Entrada al no inversor; R1 de la entrada inversora a tierra y R2 de la salida a la entrada inversora.
  .wire('vi.+', 'u1.IN+')
  .wire('vi.-', 'g2.G')
  .wire('r1.2', 'u1.IN-')
  .wire('r1.1', 'g1.G')
  .wire('u1.IN-', 'r2.1')
  .wire('r2.2', 'u1.OUT', [{ x: 21, y: 4 }])
  // Alimentación simétrica de ±12 V.
  .wire('u1.V+', 'vp.+', [{ x: 17, y: 6 }])
  .wire('vp.-', 'g3.G')
  .wire('vn.+', 'g3.G')
  .wire('vn.-', 'u1.V-', [{ x: 17, y: 20 }])
  .wire('u1.OUT', 'vm1.+')
  .wire('vm1.-', 'g4.G')
  .build();

export const amplificadoresOperacionales: Tutorial = {
  id: 'amplificadores-operacionales',
  level: 'avanzado',
  order: 2,
  title: 'Amplificadores operacionales',
  summary: 'Monta un amplificador no inversor de ganancia 10 y comprueba dónde se satura.',
  objective: 'Usar un amplificador operacional con **realimentación negativa**: la salida se ajusta hasta que las dos entradas quedan a la misma tensión, así que la ganancia solo depende de las resistencias, `G = 1 + R2/R1`.',
  materials: ['Amplificador operacional', 'Dos fuentes de 12 V (alimentación simétrica)', 'Fuente de 0,5 V (señal)', 'Resistencias de 1 kΩ y 9 kΩ', 'Voltímetro'],
  components: [
    { name: 'Amplificador operacional', description: 'Entradas + y − que no consumen corriente y una salida que amplifica su diferencia unas 100 000 veces, siempre dentro de los raíles de alimentación.' },
    { name: 'Red de realimentación', description: 'R2 lleva una fracción de la salida a la entrada inversora: `V− = Vout · R1/(R1 + R2)`.' },
    { name: 'Alimentación simétrica', description: '+12 V en V+ y −12 V en V−: la salida puede ser positiva o negativa.' },
  ],
  steps: [
    'Abre el circuito y simula el **Punto de operación**.',
    'Lee el voltímetro: con 0,5 V en la entrada, la salida vale `0,5 · (1 + 9k/1k) = 5 V`.',
    'Comprueba con las tensiones de red que IN− está prácticamente a 0,5 V, igual que IN+: es el **cortocircuito virtual**.',
    'Cambia la tensión de entrada a −0,3 V: la salida pasa a −3 V.',
  ],
  expected: 'La salida marca **5 V**, diez veces la entrada.',
  commonErrors: [
    { error: 'Conectar la realimentación a la entrada +.', fix: 'Con realimentación positiva el circuito se va a un raíl. La red R1–R2 va a la entrada −.' },
    { error: 'Esperar más tensión que la alimentación.', fix: 'La salida no puede superar los raíles: con 2 V de entrada y ganancia 10 se queda en unos 12 V.' },
    { error: 'Olvidar alimentar el operacional.', fix: 'Sin V+ y V− no hay salida: conecta siempre la alimentación.' },
  ],
  project: tutorialProject({ id: 'tut-amplificadores-operacionales', name: 'Tutorial: Amplificadores operacionales', kind: 'analog', circuit }),
  checks: [{ kind: 'reading', label: 'Ganancia 10: la salida marca unos 5 V', component: 'vm1', range: between(4.95, 5.02) }],
  exercises: [
    {
      id: 'ganancia-5',
      prompt: 'Cambia **R2** para que la ganancia sea 5 y la salida marque 2,5 V.',
      hint: 'G = 1 + R2/R1 = 5, así que R2 = 4 · R1 = 4 kΩ.',
      checks: [{ kind: 'reading', label: 'Ganancia 5: la salida marca unos 2,5 V', component: 'vm1', range: between(2.47, 2.52) }],
      solve: (p) => withProps(p, 'r2', { resistance: 4000 }),
    },
    {
      id: 'saturacion',
      prompt: 'Sube la entrada **VI** a 2 V. ¿Llega la salida a 20 V?',
      hint: 'No: la salida se queda en el raíl positivo, unos 12 V. El operacional está saturado.',
      checks: [{ kind: 'reading', label: 'Saturado: la salida se queda cerca de 12 V', component: 'vm1', range: between(11.5, 12) }],
      solve: (p) => withProps(p, 'vi', { voltage: 2 }),
    },
  ],
  quiz: [
    {
      question: 'En un no inversor con R1 = 2 kΩ y R2 = 18 kΩ, la ganancia es…',
      options: ['9', '10', '0,1'],
      answer: 1,
      explanation: 'G = 1 + 18/2 = 10.',
    },
    {
      question: 'Con realimentación negativa, las entradas + y −…',
      options: ['quedan a la misma tensión', 'quedan a 0 V siempre', 'consumen mucha corriente'],
      answer: 0,
      explanation: 'La salida se ajusta hasta que la diferencia entre entradas es casi nula: el cortocircuito virtual.',
    },
    {
      question: 'Alimentado a ±12 V, con ganancia 10 y 3 V de entrada, la salida vale…',
      options: ['30 V', 'unos 12 V', '3 V'],
      answer: 1,
      explanation: 'La salida no puede pasar de los raíles: se satura cerca de +12 V.',
    },
  ],
};
