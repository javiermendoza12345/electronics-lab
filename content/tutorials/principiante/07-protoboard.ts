import { CircuitBuilder, moveComponent, tutorialProject, type Tutorial } from '@elab/academy';

/**
 * Protoboard en (0, 0): cada agujero es una unidad de rejilla. Columna c en x = c − 1;
 * filas a–e en y = 3…7, f–j en y = 9…13; raíles − y + arriba (y = 0, 1) y + y − abajo
 * (y = 15, 16). Los cables puente van de agujero a agujero.
 */
const circuit = new CircuitBuilder()
  .add('pb', 'board.breadboard', 0, 0)
  .add('v1', 'power.dc-voltage', -10, 2, { voltage: 5 })
  .add('gnd', 'power.ground', -10, 10)
  // Mitad superior: + → a14; R1 en b14–b20; LED rojo en c20–c26; a26 → −.
  .add('r1', 'passive.resistor', 13, 4, { resistance: 330 })
  .add('led1', 'semiconductor.led', 19, 5, { color: 'rojo' })
  // Mitad inferior: + → j14; R2 en g14–g20. El LED verde espera fuera de la placa.
  .add('r2', 'passive.resistor', 13, 10, { resistance: 330 })
  .add('led2', 'semiconductor.led', 19, 20, { color: 'verde' })
  .wire('v1.+', 'pb.TP1', [{ x: -10, y: 1 }])
  .wire('v1.+', 'pb.BP1', [{ x: -6, y: 2 }, { x: -6, y: 15 }])
  .wire('v1.-', 'pb.TN1', [{ x: -8, y: 8 }, { x: -8, y: 0 }])
  .wire('v1.-', 'pb.BN1', [{ x: -8, y: 8 }, { x: -8, y: 16 }])
  .wire('v1.-', 'gnd.G')
  .wire('pb.TP14', 'pb.a14')
  .wire('pb.a26', 'pb.TN26', [{ x: 25, y: 2 }, { x: 31, y: 2 }, { x: 31, y: 0 }])
  .wire('pb.BP14', 'pb.j14')
  .wire('pb.j26', 'pb.BN26', [{ x: 25, y: 14 }, { x: 31, y: 14 }, { x: 31, y: 16 }])
  .build();

export const protoboard: Tutorial = {
  id: 'protoboard',
  level: 'principiante',
  order: 7,
  title: 'Protoboard',
  summary: 'Monta un circuito sin soldar: aprende qué agujeros están unidos por dentro.',
  objective: 'Entender cómo están conectados los agujeros de una protoboard (columnas de cinco y raíles de alimentación) y montar en ella un LED con su resistencia.',
  materials: ['Protoboard', 'Fuente de 5 V', 'Dos resistencias de 330 Ω', 'LED rojo y LED verde', 'Cables puente', 'Tierra'],
  components: [
    { name: 'Columnas a–e y f–j', description: 'Los cinco agujeros de cada columna de una mitad están unidos por una tira metálica. El canal central separa las dos mitades.' },
    { name: 'Raíles + y −', description: 'Recorren la placa a lo largo y llevan la alimentación. Los de arriba y los de abajo no están unidos entre sí: hay que puentearlos.' },
    { name: 'Cable puente', description: 'Une dos agujeros. En el simulador, cualquier cable que termine en un agujero queda conectado a su columna o raíl.' },
  ],
  steps: [
    'Abre el proyecto. La fuente alimenta los raíles superior e inferior; un puente lleva el + a la columna 14 de cada mitad.',
    'Sigue la corriente de la mitad superior: raíl + → a14 → R1 (b14–b20) → LED rojo (c20–c26) → a26 → raíl −.',
    'Simula el **Punto de operación**: el LED rojo se enciende. Fíjate en que R1 y el LED comparten la columna 20 y por eso están en serie.',
    'Arrastra el LED verde hasta la mitad inferior para encenderlo: sus patas deben quedar sobre los agujeros, en la misma columna que el extremo de R2.',
  ],
  expected: 'El LED rojo se enciende con unos **10 mA**: la protoboard une R1 y el LED por la columna 20.',
  commonErrors: [
    { error: 'Poner las dos patas de un componente en la misma columna.', fix: 'Quedan cortocircuitadas por la tira: cada pata va en una columna distinta.' },
    { error: 'Suponer que los raíles de arriba y abajo están unidos.', fix: 'Son independientes: une + con + y − con − mediante puentes.' },
    { error: 'Dejar una pata «al aire» una columna más allá.', fix: 'Si el componente no está sobre los agujeros correctos no forma parte del circuito: revisa en qué columna cae cada pata.' },
  ],
  project: tutorialProject({ id: 'tut-protoboard', name: 'Tutorial: Protoboard', kind: 'analog', circuit }),
  checks: [{ kind: 'led', label: 'El LED rojo de la mitad superior se enciende', component: 'led1', lit: true }],
  exercises: [
    {
      id: 'led-verde',
      prompt: 'Inserta el LED verde en la mitad inferior para que se encienda: su ánodo en **h20** (la columna de R2) y su cátodo en **h26** (la columna del puente al raíl −).',
      hint: 'La fila h está en y = 11. Arrastra el LED hasta que su pata izquierda quede sobre la columna 20.',
      checks: [{ kind: 'led', label: 'El LED verde se enciende', component: 'led2', lit: true }],
      solve: (p) => moveComponent(p, 'led2', 19, 11),
    },
  ],
  quiz: [
    {
      question: '¿Qué agujeros están unidos por dentro en la mitad superior?',
      options: ['Los de cada fila (a, b, c…)', 'Los cinco de cada columna (a–e)', 'Todos los de la mitad'],
      answer: 1,
      explanation: 'Cada columna de cinco agujeros comparte una tira metálica; las filas no están unidas.',
    },
    {
      question: 'Un componente con sus dos patas en la misma columna…',
      options: ['funciona normal', 'queda en cortocircuito', 'queda en serie con la columna'],
      answer: 1,
      explanation: 'Las dos patas están en la misma red: no pasa corriente por él.',
    },
    {
      question: '¿Para qué sirve el canal central?',
      options: ['Para separar las dos mitades y colocar circuitos integrados', 'Para disipar calor', 'Es el raíl de tierra'],
      answer: 0,
      explanation: 'Un chip se coloca a caballo del canal para que cada pata quede en una columna distinta.',
    },
  ],
};
