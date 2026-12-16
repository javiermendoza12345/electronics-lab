import { CircuitBuilder, tutorialProject, type Tutorial } from '@elab/academy';
import type { Project } from '@elab/schema';

const circuit = new CircuitBuilder()
  .add('in1', 'logic.input', 0, 0, {}, { ref: 'A' })
  .add('in2', 'logic.input', 0, 2, {}, { ref: 'B' })
  .add('u1', 'logic.and', 8, 0)
  .add('p1', 'logic.probe', 18, 1, {}, { ref: 'Y' })
  .wire('in1.Y', 'u1.A')
  .wire('in2.Y', 'u1.B')
  .wire('u1.Y', 'p1.A')
  .build();

/** Sustituye una compuerta por otra del mismo patillaje (A, B, Y). */
function withGate(project: Project, componentId: string, typeId: string): Project {
  return {
    ...project,
    circuit: { ...project.circuit, components: project.circuit.components.map((c) => (c.id === componentId ? { ...c, typeId } : c)) },
  };
}

export const electronicaDigital: Tutorial = {
  id: 'electronica-digital',
  level: 'intermedio',
  order: 5,
  title: 'Electrónica digital',
  summary: 'Compuertas lógicas, niveles 0 y 1 y tablas de verdad.',
  objective: 'Construir un circuito con una **compuerta lógica**, obtener su **tabla de verdad** con el simulador digital y reconocer las funciones AND, OR y XOR.',
  materials: ['Dos entradas lógicas (A y B)', 'Compuerta AND', 'Sonda lógica (Y)'],
  components: [
    { name: 'Entrada lógica', description: 'Fija un 0 o un 1. Durante la simulación se cambia con un clic.' },
    { name: 'Compuerta AND', description: 'Su salida vale 1 solo si **todas** sus entradas valen 1.' },
    { name: 'Sonda lógica', description: 'Muestra el nivel de una señal y aparece como columna de salida en la tabla de verdad.' },
  ],
  steps: [
    'Abre el circuito: ya tiene elegido el análisis **Digital: cronograma y tabla de verdad**.',
    'Pulsa **Simular**. El simulador prueba las cuatro combinaciones de A y B y rellena la tabla de verdad.',
    'Comprueba que la columna `Y` es `0, 0, 0, 1`: la AND solo da 1 con A = 1 y B = 1.',
    'Haz clic en las entradas del esquema para cambiar su valor y ver la sonda en tiempo real.',
  ],
  expected: 'La tabla de verdad de `Y` es **0001**: una compuerta AND.',
  commonErrors: [
    { error: 'Dejar una entrada de la compuerta sin conectar.', fix: 'Una entrada al aire vale X (indeterminado) y la salida también puede serlo.' },
    { error: 'Unir dos salidas.', fix: 'Dos salidas en el mismo cable entran en conflicto (X). Cada red debe tener un único emisor.' },
  ],
  project: tutorialProject({ id: 'tut-electronica-digital', name: 'Tutorial: electrónica digital', kind: 'digital', circuit, simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  checks: [{ kind: 'truth-table', label: 'Tabla de verdad de una AND: 0001', component: 'p1', column: '0001' }],
  exercises: [
    {
      id: 'or',
      prompt: 'Sustituye la AND por una compuerta **OR**. Su salida vale 1 si *alguna* entrada vale 1.',
      hint: 'Borra la AND, coloca una OR en su sitio y vuelve a cablear A, B e Y.',
      checks: [{ kind: 'truth-table', label: 'Tabla de verdad de una OR: 0111', component: 'Y', column: '0111' }],
      solve: (p) => withGate(p, 'u1', 'logic.or'),
    },
    {
      id: 'xor',
      prompt: 'Ahora usa una compuerta **XOR**: vale 1 cuando las entradas son *distintas*.',
      hint: 'La XOR es la base del sumador binario: 1 + 1 da 0 y me llevo 1.',
      checks: [{ kind: 'truth-table', label: 'Tabla de verdad de una XOR: 0110', component: 'Y', column: '0110' }],
      solve: (p) => withGate(p, 'u1', 'logic.xor'),
    },
  ],
  quiz: [
    {
      question: 'Una NAND con A = 1 y B = 1 da…',
      options: ['1', '0', 'X'],
      answer: 1,
      explanation: 'NAND es la AND negada: la AND daría 1, así que la NAND da 0.',
    },
    {
      question: '¿Cuántas filas tiene la tabla de verdad de una compuerta de 3 entradas?',
      options: ['3', '6', '8'],
      answer: 2,
      explanation: '2³ = 8 combinaciones.',
    },
    {
      question: '¿Qué compuerta da 1 solo si sus entradas son distintas?',
      options: ['XOR', 'OR', 'AND'],
      answer: 0,
      explanation: 'Es la OR exclusiva.',
    },
  ],
};
