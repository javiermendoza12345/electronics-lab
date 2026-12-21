import { CHALLENGES } from './challenges';
import { AVANZADO } from './avanzado';
import { BASICO } from './basico';
import { EXPERTO } from './experto';
import { INTERMEDIO } from './intermedio';
import { NOVATO } from './novato';
import { PRACTICE_DOMAIN_LABELS, PRACTICE_LEVELS, PRACTICE_LEVEL_LABELS, practiceDomain, type PracticeDomain, type PracticeLevel, type PracticeProject } from './model';

const ALL: readonly PracticeProject[] = [...NOVATO, ...BASICO, ...INTERMEDIO, ...AVANZADO, ...EXPERTO];

/** Lo que ha completado el alumno: ids de prácticas y de retos. */
export interface Achievements {
  readonly practices: ReadonlySet<string>;
  readonly challenges: ReadonlySet<string>;
}

export type BadgeIcon = 'spark' | 'level' | 'domain' | 'streak' | 'trophy' | 'target' | 'crown';

export interface Badge {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly icon: BadgeIcon;
  /** Nivel o tipo al que pertenece la insignia, para colorearla. */
  readonly tone: PracticeLevel | PracticeDomain | 'general';
  readonly done: number;
  readonly total: number;
  readonly earned: boolean;
}

export interface LevelProgress {
  readonly level: PracticeLevel;
  readonly done: number;
  readonly total: number;
  readonly challengesDone: number;
  readonly challengesTotal: number;
}

const count = (ids: readonly string[], set: ReadonlySet<string>): number => ids.filter((id) => set.has(id)).length;

function badge(id: string, title: string, description: string, icon: BadgeIcon, tone: Badge['tone'], done: number, total: number): Badge {
  const capped = Math.min(done, total);
  return { id, title, description, icon, tone, done: capped, total, earned: capped >= total };
}

/** Progreso de cada nivel: prácticas y retos completados. */
export function levelProgress(a: Achievements): LevelProgress[] {
  return PRACTICE_LEVELS.map((level) => {
    const practices = ALL.filter((p) => p.level === level).map((p) => p.id);
    const challenges = CHALLENGES.filter((c) => c.level === level).map((c) => c.id);
    return { level, done: count(practices, a.practices), total: practices.length, challengesDone: count(challenges, a.challenges), challengesTotal: challenges.length };
  });
}

/**
 * Insignias de las prácticas y los retos, ganadas o no, con lo que falta para cada una.
 * Solo cuentan los identificadores que existen: si un proyecto desaparece del catálogo, su
 * progreso guardado no infla los contadores.
 */
export function badges(a: Achievements): Badge[] {
  const practiceIds = ALL.map((p) => p.id);
  const challengeIds = CHALLENGES.map((c) => c.id);
  const practices = count(practiceIds, a.practices);
  const challenges = count(challengeIds, a.challenges);
  const domains = Object.keys(PRACTICE_DOMAIN_LABELS) as PracticeDomain[];

  return [
    badge('primer-circuito', 'Primer circuito', 'Completa tu primera práctica.', 'spark', 'general', practices, 1),
    badge('primer-reto', 'Primer reto', 'Supera tu primer reto.', 'target', 'general', challenges, 1),
    ...PRACTICE_LEVELS.map((level) => {
      const ids = ALL.filter((p) => p.level === level).map((p) => p.id);
      return badge(`nivel-${level}`, `Nivel ${PRACTICE_LEVEL_LABELS[level].toLowerCase()}`, `Completa las ${ids.length} prácticas del nivel ${PRACTICE_LEVEL_LABELS[level].toLowerCase()}.`, 'level', level, count(ids, a.practices), ids.length);
    }),
    ...domains.map((d) => {
      const ids = ALL.filter((p) => practiceDomain(p) === d).map((p) => p.id);
      return badge(`tipo-${d}`, `Especialista ${PRACTICE_DOMAIN_LABELS[d].toLowerCase()}`, `Completa todas las prácticas de tipo ${PRACTICE_DOMAIN_LABELS[d].toLowerCase()} (${ids.length}).`, 'domain', d, count(ids, a.practices), ids.length);
    }),
    badge('diez-practicas', 'Constancia', 'Completa 10 prácticas.', 'streak', 'general', practices, 10),
    badge('todos-los-retos', 'Retador', `Supera los ${challengeIds.length} retos.`, 'trophy', 'general', challenges, challengeIds.length),
    badge('laboratorio-completo', 'Laboratorio completo', `Completa las ${practiceIds.length} prácticas y todos los retos.`, 'crown', 'general', practices + challenges, practiceIds.length + challengeIds.length),
  ];
}
