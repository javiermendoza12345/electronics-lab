import { tutorialProject, type PlcStep, type Tutorial } from '@elab/academy';
import { TRAFFIC_ST } from '@elab/plc';
import { trafficProgram } from './plc-common';

const ROJO = 0;
const AMBAR = 1;
const VERDE = 2;
const PEATON_VERDE = 4;

/** Ciclo del semáforo con un verde de `green` segundos (ámbar 2 s y rojo 5 s). */
function cycle(green: number): PlcStep[] {
  const ms = green * 1000;
  return [
    { operate: 0, on: true },
    { run: 500 },
    { expectOutput: VERDE, on: true },
    { expectOutput: ROJO, on: false },
    { run: ms - 1000 },
    { expectOutput: VERDE, on: true },
    { run: 1000 },
    { expectOutput: AMBAR, on: true },
    { expectOutput: VERDE, on: false },
    { run: 2000 },
    { expectOutput: ROJO, on: true },
    { expectOutput: PEATON_VERDE, on: true },
    { run: 5000 },
    { expectOutput: VERDE, on: true },
    { expectState: 'conflicts', range: { min: 0, max: 0 } },
  ];
}

export const automatizacion: Tutorial = {
  id: 'automatizacion-industrial',
  level: 'avanzado',
  order: 9,
  title: 'Automatización industrial',
  summary: 'Secuencias temporizadas con TON: un semáforo con paso de peatones.',
  objective: 'Automatizar una **secuencia** con temporizadores **TON** encadenados: cada fase arranca el temporizador de la siguiente, y la última reinicia el ciclo. Comprobar que nunca coinciden el verde de vehículos y el de peatones.',
  materials: ['PLC', 'Proceso: semáforo de vehículos (rojo, ámbar, verde) y de peatones (rojo, verde), interruptor de marcha'],
  components: [
    { name: 'TON (retardo a la conexión)', description: '`Q` se activa cuando `IN` lleva `PT` de tiempo en 1; vuelve a 0 en cuanto `IN` cae.' },
    { name: 'T1, T2 y T3', description: 'Duraciones del verde (5 s), del ámbar (2 s) y del rojo (5 s).' },
  ],
  steps: [
    'Abre el proyecto en el laboratorio PLC y lee el programa en **Texto Estructurado**.',
    'Sigue la cadena: `T1` cuenta el verde, `T2` empieza cuando acaba `T1`, `T3` cuando acaba `T2`, y `T3.Q` reinicia `T1`.',
    'Pulsa **RUN** y activa el interruptor *Marcha*: verde 5 s, ámbar 2 s y rojo 5 s con verde para peatones.',
    'Cambia a las pestañas **Ladder** y **FBD**: el mismo programa escrito en los otros dos lenguajes.',
  ],
  code: { language: 'st', text: TRAFFIC_ST },
  expected: 'Verde **5 s**, ámbar **2 s** y rojo **5 s** (verde para peatones), y vuelta a empezar, sin ningún instante con los dos verdes.',
  commonErrors: [
    { error: 'Reiniciar el ciclo con la salida equivocada.', fix: 'El temporizador que cierra la secuencia (T3) debe cortar la entrada del primero (T1).' },
    { error: 'Solapar fases.', fix: 'Cada luz se calcula a partir de los temporizadores, así es imposible que dos fases estén activas a la vez.' },
  ],
  project: tutorialProject({ id: 'tut-automatizacion', name: 'Tutorial: automatización industrial', kind: 'plc', plc: trafficProgram('st') }),
  checks: [{ kind: 'plc', label: 'Secuencia verde 5 s, ámbar 2 s, rojo 5 s sin conflictos', steps: cycle(5) }],
  exercises: [
    {
      id: 'verde-8s',
      prompt: 'Hay mucho tráfico: alarga el verde de los vehículos a 8 segundos sin cambiar el ámbar ni el rojo.',
      hint: 'Cambia el tiempo de `T1`: `PT := T#8s`.',
      checks: [{ kind: 'plc', label: 'Verde de 8 s', steps: cycle(8) }],
      solve: (p) => ({ ...p, plc: trafficProgram('st', { st: TRAFFIC_ST.replace('T1(IN := marcha AND NOT T3.Q, PT := T#5s);', 'T1(IN := marcha AND NOT T3.Q, PT := T#8s);') }) }),
    },
  ],
  quiz: [
    {
      question: 'Un TON con PT = T#3s y la entrada a 1 durante 2 s…',
      options: ['activa Q a los 2 s', 'no llega a activar Q', 'activa Q enseguida'],
      answer: 1,
      explanation: 'Q solo se activa si IN se mantiene los 3 s completos.',
    },
    {
      question: '¿Cómo se hace que una secuencia se repita?',
      options: ['Con el último temporizador reiniciando el primero', 'Apagando el PLC', 'Con un contador CTD'],
      answer: 0,
      explanation: 'Al cortar la entrada del primer TON se reinicia toda la cadena.',
    },
    {
      question: '¿Qué ventaja tiene calcular cada luz a partir de los temporizadores?',
      options: ['Ninguna', 'Que las fases no pueden solaparse', 'Que va más rápido'],
      answer: 1,
      explanation: 'Cada instante corresponde a una única fase.',
    },
  ],
};
