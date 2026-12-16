import { tutorialProject, type PlcStep, type Tutorial } from '@elab/academy';
import type { PlcProgram } from '@elab/schema';

const TANK_VARS: PlcProgram['variables'] = [
  { name: 'marcha', type: 'BOOL', address: '%IX0.0', comment: 'Pulsador de marcha (NA)' },
  { name: 'paro', type: 'BOOL', address: '%IX0.1', comment: 'Pulsador de paro (NC)' },
  { name: 'nivel', type: 'INT', address: '%IW0', comment: 'Nivel del depósito, 0–1000 ‰' },
  { name: 'bomba', type: 'BOOL', address: '%QX0.0', comment: 'Bomba de llenado' },
];

/** Control todo/nada con histéresis: la bomba arranca por debajo de `low` ‰ y para por encima de `high` ‰. */
function controller(low: number, high: number): string {
  return `PROGRAM control_nivel
VAR
  marcha AT %IX0.0 : BOOL;
  paro AT %IX0.1 : BOOL;
  nivel AT %IW0 : INT;
  bomba AT %QX0.0 : BOOL;
  en_marcha : BOOL;
  consigna_baja : INT := ${low};
  consigna_alta : INT := ${high};
END_VAR

(* Marcha y paro del control. *)
en_marcha := (marcha OR en_marcha) AND paro;

(* Todo/nada con histéresis: arranca por debajo de la consigna baja y para por encima de la alta. *)
IF NOT en_marcha THEN
  bomba := FALSE;
ELSIF nivel < consigna_baja THEN
  bomba := TRUE;
ELSIF nivel > consigna_alta THEN
  bomba := FALSE;
END_IF;
END_PROGRAM
`;
}

const program = (low: number, high: number): PlcProgram => ({
  language: 'st',
  cycleMs: 10,
  process: 'tank',
  st: controller(low, high),
  variables: TANK_VARS,
  rungs: [],
  blocks: [],
  wires: [],
});

/** Arranca el control con el consumo abierto y muestrea el nivel cada 2,5 s durante un minuto. */
function regulation(min: number, max: number): PlcStep[] {
  const samples: PlcStep[] = [];
  for (let i = 0; i < 24; i++) samples.push({ run: 2500 }, { expectState: 'level', range: { min, max } });
  return [
    { operate: 4, on: true },
    { operate: 0, on: true },
    { run: 50 },
    { operate: 0, on: false },
    { run: 30_000 },
    ...samples,
    { expectState: 'overflow', range: { min: 0, max: 0 } },
  ];
}

export const sistemasControl: Tutorial = {
  id: 'sistemas-de-control',
  level: 'avanzado',
  order: 10,
  title: 'Sistemas de control',
  summary: 'Lazo cerrado todo/nada con histéresis: regula el nivel de un depósito con su medida analógica.',
  objective: 'Cerrar un **lazo de control**: el PLC mide el nivel del depósito (entrada analógica `%IW0`, 0–1000 ‰), lo compara con dos **consignas** y actúa sobre la bomba. La **histéresis** entre las dos consignas evita que la bomba arranque y pare continuamente.',
  materials: ['PLC', 'Proceso: depósito de 1000 l con bomba de 50 l/s, consumo de 15 l/s y medida analógica de nivel'],
  components: [
    { name: 'Entrada analógica %IW0', description: 'Nivel en tanto por mil: 1000 es el depósito lleno.' },
    { name: 'Bomba (%QX0.0)', description: 'Actuador del lazo: llena a 50 l/s.' },
    { name: 'Consumo', description: 'Interruptor del proceso que abre una salida de agua de 15 l/s: es la *perturbación* que el control compensa.' },
  ],
  steps: [
    'Abre el proyecto y lee el programa: la bomba arranca por debajo de 400 ‰ y para por encima de 600 ‰.',
    'Pulsa **RUN**, abre el **Consumo** y pulsa **Marcha**.',
    'Observa el nivel: sube hasta el 60 %, la bomba para, el consumo lo baja hasta el 40 % y la bomba vuelve a arrancar.',
    'Piensa qué pasaría sin histéresis (una sola consigna): la bomba conmutaría en cada ciclo de escaneo.',
  ],
  code: { language: 'st', text: controller(400, 600) },
  expected: 'Una vez lleno, el nivel oscila **entre el 40 % y el 60 %** y el depósito nunca rebosa.',
  commonErrors: [
    { error: 'Consignas demasiado juntas.', fix: 'Una banda de histéresis muy estrecha hace que la bomba arranque y pare muy a menudo y se desgaste.' },
    { error: 'Comparar con el porcentaje en vez del tanto por mil.', fix: 'La entrada analógica va de 0 a 1000: el 40 % es 400.' },
  ],
  project: tutorialProject({ id: 'tut-sistemas-control', name: 'Tutorial: sistemas de control', kind: 'plc', plc: program(400, 600) }),
  checks: [{ kind: 'plc', label: 'El nivel se mantiene entre el 40 % y el 60 %', steps: regulation(0.39, 0.61) }],
  exercises: [
    {
      id: 'banda-alta',
      prompt: 'El proceso necesita más reserva: cambia las consignas para que el nivel se mantenga entre el 70 % y el 75 %.',
      hint: 'consigna_baja := 700 y consigna_alta := 750.',
      checks: [{ kind: 'plc', label: 'El nivel se mantiene entre el 70 % y el 75 %', steps: regulation(0.69, 0.76) }],
      solve: (p) => ({ ...p, plc: program(700, 750) }),
    },
  ],
  quiz: [
    {
      question: '¿Qué es un lazo cerrado?',
      options: ['Un programa sin fin', 'Un control que mide la salida del proceso y corrige con ella', 'Un circuito en serie'],
      answer: 1,
      explanation: 'La medida (nivel) realimenta la decisión (bomba).',
    },
    {
      question: '¿Para qué sirve la histéresis?',
      options: ['Para llenar más rápido', 'Para evitar arranques y paradas continuos', 'Para medir mejor'],
      answer: 1,
      explanation: 'Entre las dos consignas la bomba mantiene su estado anterior.',
    },
    {
      question: 'El consumo del depósito es, para el control…',
      options: ['la consigna', 'una perturbación', 'el actuador'],
      answer: 1,
      explanation: 'Es una entrada externa que aleja el nivel de la consigna.',
    },
  ],
};
