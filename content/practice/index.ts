import { PRACTICE_LEVELS, type PracticeLevel, type PracticeProject } from './model';
import { AVANZADO } from './avanzado';
import { BASICO } from './basico';
import { EXPERTO } from './experto';
import { INTERMEDIO } from './intermedio';
import { NOVATO } from './novato';

export * from './model';

/** Proyectos de práctica, de novato a experto, en el orden en que se recomiendan. */
export const PRACTICE_PROJECTS: readonly PracticeProject[] = [...NOVATO, ...BASICO, ...INTERMEDIO, ...AVANZADO, ...EXPERTO];

export function practiceById(id: string): PracticeProject | undefined {
  return PRACTICE_PROJECTS.find((p) => p.id === id);
}

export function practiceOf(level: PracticeLevel): PracticeProject[] {
  return PRACTICE_PROJECTS.filter((p) => p.level === level);
}

/** Número del proyecto en la lista completa, desde 1. */
export function practiceNumber(p: PracticeProject): number {
  return PRACTICE_PROJECTS.indexOf(p) + 1;
}

export { PRACTICE_LEVELS };
export { CHALLENGES, challengeById, type Challenge } from './challenges';
export { badges, levelProgress, type Achievements, type Badge, type BadgeIcon, type LevelProgress } from './badges';
