import { tutorialProject, type ProjectSpec } from '@elab/academy';
import type { PlcProgram, Project } from '@elab/schema';

/** Proyecto de un ejemplo de práctica: mismo formato y fecha fija que los de la Academia. */
export function practiceProject(id: string, title: string, spec: Omit<ProjectSpec, 'id' | 'name'>): Project {
  return tutorialProject({ ...spec, id: `prac-${id}`, name: `Práctica: ${title}` });
}

/** Rotaciones más usadas al colocar piezas: vertical con el pin 1 arriba (90) o abajo (270). */
export const DOWN = { rotation: 90 } as const;
export const UP = { rotation: 270 } as const;

/** Programa ST de un proceso del PLC, sin Ladder ni FBD, con un ciclo de 10 ms. */
export const plcProgram = (process: PlcProgram['process'], st: string, variables: PlcProgram['variables']): PlcProgram => ({
  language: 'st',
  cycleMs: 10,
  process,
  st,
  variables,
  rungs: [],
  blocks: [],
  wires: [],
});
