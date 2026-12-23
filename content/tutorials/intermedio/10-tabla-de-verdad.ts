import { CircuitBuilder, tutorialProject, type Tutorial } from '@elab/academy';
import type { Circuit } from '@elab/schema';

/** Tres entradas lógicas en columna, de la más significativa a la menos. */
const inputs = (): CircuitBuilder => ['A', 'B', 'C'].reduce((b, ref, i) => b.add(`in${ref}`, 'logic.input', 0, 6 * i, {}, { ref }), new CircuitBuilder());
const at = (...xy: readonly (readonly [number, number])[]) => xy.map(([x, y]) => ({ x, y }));

/** Mayoría de tres votos ya simplificada: Y = A·B + A·C + B·C. */
const majority: Circuit = inputs()
  .add('ab', 'logic.and', 14, 0)
  .add('ac', 'logic.and', 14, 8)
  .add('bc', 'logic.and', 14, 16)
  .add('or1', 'logic.or', 26, 4)
  .add('or2', 'logic.or', 38, 10)
  .add('py', 'logic.probe', 48, 11, {}, { ref: 'Y' })
  .wire('inA.Y', 'ab.A')
  .wire('inA.Y', 'ac.A', at([6, 0], [6, 8]))
  .wire('inB.Y', 'ab.B', at([8, 6], [8, 2]))
  .wire('inB.Y', 'bc.A', at([8, 6], [8, 16]))
  .wire('inC.Y', 'ac.B', at([10, 12], [10, 10]))
  .wire('inC.Y', 'bc.B', at([10, 12], [10, 18]))
  .wire('ab.Y', 'or1.A', at([23, 1], [23, 4]))
  .wire('ac.Y', 'or1.B', at([23, 9], [23, 6]))
  .wire('or1.Y', 'or2.A', at([35, 5], [35, 10]))
  .wire('bc.Y', 'or2.B', at([35, 17], [35, 12]))
  .wire('or2.Y', 'py.A')
  .build();

/** Primos del 0 al 7: Y = A̅·B + A·C. */
const primes: Circuit = inputs()
  .add('na', 'logic.not', 10, 0)
  .add('a1', 'logic.and', 20, 0)
  .add('a2', 'logic.and', 20, 10)
  .add('o', 'logic.or', 30, 5)
  .add('py', 'logic.probe', 40, 6, {}, { ref: 'Y' })
  .wire('inA.Y', 'na.A')
  .wire('na.Y', 'a1.A')
  .wire('inB.Y', 'a1.B', at([18, 6], [18, 2]))
  .wire('inA.Y', 'a2.A', at([6, 0], [6, 10]))
  .wire('inC.Y', 'a2.B')
  .wire('a1.Y', 'o.A', at([28, 1], [28, 5]))
  .wire('a2.Y', 'o.B', at([28, 11], [28, 7]))
  .wire('o.Y', 'py.A')
  .build();

/** Paridad con un multiplexor: A y B eligen, y en las entradas de datos va C o su negación. */
const parity: Circuit = inputs()
  .add('nc', 'logic.not', 10, 14)
  .add('m', 'logic.mux-4', 26, 14)
  .add('py', 'logic.probe', 40, 17, {}, { ref: 'Y' })
  .wire('inC.Y', 'nc.A', at([8, 12], [8, 14]))
  .wire('inC.Y', 'm.D0', at([22, 12], [22, 14]))
  .wire('inC.Y', 'm.D3', at([22, 12], [22, 20]))
  .wire('nc.Y', 'm.D1', at([19, 14], [19, 16]))
  .wire('nc.Y', 'm.D2', at([19, 14], [19, 18]))
  .wire('inB.Y', 'm.S0', at([6, 6], [6, 25], [28, 25]))
  .wire('inA.Y', 'm.S1', at([5, 0], [5, 27], [30, 27]))
  .wire('m.Y', 'py.A')
  .build();

export const tablaDeVerdad: Tutorial = {
  id: 'tabla-de-verdad',
  level: 'intermedio',
  order: 10,
  title: 'De la tabla de verdad al circuito',
  summary: 'Mapas de Karnaugh, funciones simplificadas y multiplexores.',
  objective: 'Partir de lo que debe hacer un circuito, escribir su **tabla de verdad**, simplificarla con un **mapa de Karnaugh** y montarla con las compuertas justas.',
  materials: ['Tres entradas lógicas (A, B y C)', 'Tres compuertas AND', 'Dos compuertas OR', 'Sonda lógica (Y)'],
  components: [
    { name: 'Mapa de Karnaugh', description: 'La tabla de verdad dibujada en una cuadrícula en la que dos celdas vecinas solo se diferencian en **una** variable.' },
    { name: 'Grupo', description: '1, 2, 4 u 8 celdas vecinas con un 1. La variable que cambia dentro del grupo sobra: cuanto mayor es el grupo, más corto es su término.' },
    { name: 'Multiplexor', description: 'Lleva a la salida la entrada de datos que eligen sus entradas de selección.' },
  ],
  steps: [
    'Tres personas votan con A, B y C. La salida Y debe valer 1 cuando gana el sí: **dos o más** votos a 1.',
    'Escribe la tabla: de las 8 combinaciones, Y vale 1 en 011, 101, 110 y 111.',
    'Pulsa **Crear un circuito desde una tabla de verdad** en la barra superior y elige el ejemplo **Mayoría de tres votos**. En el mapa salen tres grupos de dos celdas: `A·B`, `A·C` y `B·C`.',
    'Compara con el circuito de esta lección: una AND por grupo y dos OR para sumarlos. Sin simplificar harían falta cuatro términos de tres variables.',
    'Pulsa **Simular** y comprueba que la columna `Y` es `0, 0, 0, 1, 0, 1, 1, 1`.',
  ],
  expected: 'La tabla de verdad de `Y` es **00010111**: gana la mayoría.',
  commonErrors: [
    { error: 'Escribir las columnas del mapa en orden binario: 00, 01, 10, 11.', fix: 'El orden es 00, 01, 11, 10. Así, entre celdas vecinas cambia una sola variable.' },
    { error: 'Hacer grupos de tres celdas.', fix: 'Un grupo tiene siempre 1, 2, 4, 8 o 16 celdas. Las celdas se pueden repetir en varios grupos.' },
    { error: 'Olvidar que el mapa se une por los bordes.', fix: 'La primera y la última columna son vecinas, y también la primera y la última fila.' },
  ],
  project: tutorialProject({ id: 'tut-tabla-de-verdad', name: 'Tutorial: de la tabla de verdad al circuito', kind: 'digital', circuit: majority, simulation: { analysis: 'digital', digital: { stop: 0.001 } } }),
  checks: [{ kind: 'truth-table', label: 'Tabla de verdad de la mayoría: 00010111', component: 'py', column: '00010111' }],
  exercises: [
    {
      id: 'primos',
      prompt: 'ABC es un número del 0 al 7 (A es el bit que más pesa). Haz que `Y` valga 1 si el número es **primo**: 2, 3, 5 o 7.',
      hint: 'Borra el circuito y créalo desde su tabla. En el mapa bastan dos grupos.',
      checks: [{ kind: 'truth-table', label: 'Tabla de verdad de los primos: 00110101', component: 'Y', column: '00110101' }],
      solve: (p) => ({ ...p, circuit: primes }),
    },
    {
      id: 'paridad',
      prompt: 'Haz que `Y` valga 1 cuando haya un número **impar** de unos. En el mapa no hay celdas vecinas que agrupar: prueba con un **multiplexor de 4 a 1**.',
      hint: 'Lleva A a S1 y B a S0. Para cada pareja AB mira si Y coincide con C o con su negación, y conecta eso a la entrada D que toca.',
      checks: [{ kind: 'truth-table', label: 'Tabla de verdad de la paridad impar: 01101001', component: 'Y', column: '01101001' }],
      solve: (p) => ({ ...p, circuit: parity }),
    },
  ],
  quiz: [
    {
      question: 'En un mapa de 4 variables, un grupo de 4 celdas da un término con…',
      options: ['1 variable', '2 variables', '4 variables'],
      answer: 1,
      explanation: 'Al juntar 4 celdas cambian dos variables, que desaparecen. Quedan las otras dos.',
    },
    {
      question: '¿Para qué sirve una X en la tabla de verdad?',
      options: ['Marca una combinación que nunca se da o no importa', 'Marca un error', 'Obliga a que la salida sea 1'],
      answer: 0,
      explanation: 'Puede contar como 0 o como 1, lo que dé el grupo más grande. En un decodificador BCD, por ejemplo, los números del 10 al 15 no se usan.',
    },
    {
      question: '¿Con qué compuerta sola se puede construir cualquier circuito lógico?',
      options: ['Solo AND', 'Solo OR', 'Solo NAND'],
      answer: 2,
      explanation: 'Con NAND se hacen la NOT, la AND y la OR. Con NOR también.',
    },
  ],
};
