import { tutorialProject, type Tutorial } from '@elab/academy';
import { START_STOP_LADDER } from '@elab/plc';
import type { LadderRung } from '@elab/schema';
import { START_STOP_STEPS, THERMAL_TRIP_STEPS, startStopProgram } from './plc-common';

/** Primer escalón sin el contacto del térmico: el ejercicio lo pide. */
function withoutThermal(rungs: readonly LadderRung[]): LadderRung[] {
  return rungs.map((r, i) =>
    i === 0 ? { ...r, cells: r.cells.map((row) => row.map((c) => (c?.kind === 'contact' && c.operand === 'termico' ? { kind: 'wire' as const } : c))) } : r,
  );
}

export const ladder: Tutorial = {
  id: 'ladder',
  level: 'avanzado',
  order: 8,
  title: 'Ladder',
  summary: 'Diagrama de contactos: contactos NA y NC, bobinas, ramas en paralelo y escalones.',
  objective: 'Programar en **Ladder (LD)**, el lenguaje gráfico que imita los esquemas eléctricos de relés: la «corriente» fluye de la barra izquierda a la derecha a través de **contactos** y activa **bobinas**.',
  materials: ['PLC', 'Proceso: motor con contactor, marcha, paro, relé térmico y pilotos'],
  components: [
    { name: 'Contacto NA  ─┤ ├─', description: 'Deja pasar si la variable vale 1.' },
    { name: 'Contacto NC  ─┤/├─', description: 'Deja pasar si la variable vale 0.' },
    { name: 'Bobina  ─( )─', description: 'Toma el valor de la rama que llega a ella.' },
    { name: 'Rama en paralelo', description: 'Dos caminos unidos por un enlace vertical equivalen a un OR.' },
  ],
  steps: [
    'Abre el proyecto: se abre el editor **Ladder** con tres escalones.',
    'En el primer escalón, `marcha` y el contacto de `motor` están en paralelo (OR) y en serie con `paro` (AND): es el enclavamiento.',
    'Pulsa **RUN**: las celdas con «corriente» se resaltan en tiempo real.',
    'Acciona *Marcha* y *Paro* y observa cómo se encienden y apagan las celdas.',
  ],
  expected: 'El motor arranca con **Marcha**, se mantiene por el contacto de `motor` y para con **Paro**.',
  commonErrors: [
    { error: 'Usar un contacto NC para el paro.', fix: 'El pulsador de paro ya es NC en el campo: en el programa se usa un contacto NA de `paro`.' },
    { error: 'Varias bobinas para la misma salida.', fix: 'Si dos escalones escriben la misma bobina, manda el último: agrupa las condiciones en un único escalón.' },
  ],
  project: tutorialProject({ id: 'tut-ladder', name: 'Tutorial: Ladder', kind: 'plc', plc: startStopProgram('ld', { rungs: withoutThermal(START_STOP_LADDER) }) }),
  checks: [{ kind: 'plc', label: 'Marcha con enclavamiento y paro en Ladder', steps: START_STOP_STEPS }],
  exercises: [
    {
      id: 'contacto-termico',
      prompt: 'El motor sigue girando aunque salte el relé térmico. Añade en el primer escalón un contacto NA de `termico` en serie con `paro`.',
      hint: 'Selecciona la celda de cable que hay tras `paro` en la fila 1, cámbiala por un contacto y escribe `termico`.',
      checks: [{ kind: 'plc', label: 'El térmico para el motor', steps: THERMAL_TRIP_STEPS }],
      solve: (p) => ({ ...p, plc: startStopProgram('ld') }),
    },
  ],
  quiz: [
    {
      question: 'Dos contactos en serie en un escalón equivalen a…',
      options: ['OR', 'AND', 'NOT'],
      answer: 1,
      explanation: 'La corriente solo pasa si los dos contactos dejan pasar.',
    },
    {
      question: 'Un contacto ─┤/├─ de una variable que vale 1…',
      options: ['deja pasar', 'no deja pasar', 'cambia la variable'],
      answer: 1,
      explanation: 'El contacto NC deja pasar cuando la variable vale 0.',
    },
    {
      question: '¿En qué orden se evalúan los escalones?',
      options: ['De arriba abajo en cada ciclo', 'Todos a la vez', 'Al azar'],
      answer: 0,
      explanation: 'El PLC los ejecuta en orden y escribe las salidas al final del ciclo.',
    },
  ],
};
