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

/** Traduce un texto y sustituye sus marcadores `{0}`; por defecto lo deja en español. */
export type Say = (es: string, vars?: Readonly<Record<number, string | number>>) => string;
const spanish: Say = (es, vars) => es.replace(/\{(\d+)\}/g, (_, i: string) => String(vars?.[Number(i)] ?? ''));

/** Un rótulo dentro de una frase: en minúscula, salvo los nombres propios y las siglas. */
const inSentence = (label: string): string => (/^(Arduino|[A-Z]{2,})\b/.test(label) ? label : label.toLowerCase());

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
export function badges(a: Achievements, say: Say = spanish): Badge[] {
  const practiceIds = ALL.map((p) => p.id);
  const challengeIds = CHALLENGES.map((c) => c.id);
  const practices = count(practiceIds, a.practices);
  const challenges = count(challengeIds, a.challenges);
  const domains = Object.keys(PRACTICE_DOMAIN_LABELS) as PracticeDomain[];

  return [
    badge('primer-circuito', say('Primer circuito'), say('Completa tu primera práctica.'), 'spark', 'general', practices, 1),
    badge('primer-reto', say('Primer reto'), say('Supera tu primer reto.'), 'target', 'general', challenges, 1),
    ...PRACTICE_LEVELS.map((level) => {
      const ids = ALL.filter((p) => p.level === level).map((p) => p.id);
      const label = say(PRACTICE_LEVEL_LABELS[level]).toLowerCase();
      return badge(`nivel-${level}`, say('Nivel {0}', { 0: label }), say('Completa las {0} prácticas del nivel {1}.', { 0: ids.length, 1: label }), 'level', level, count(ids, a.practices), ids.length);
    }),
    ...domains.map((d) => {
      const ids = ALL.filter((p) => practiceDomain(p) === d).map((p) => p.id);
      const label = inSentence(say(PRACTICE_DOMAIN_LABELS[d]));
      return badge(`tipo-${d}`, say('Especialista {0}', { 0: label }), say('Completa todas las prácticas de tipo {0} ({1}).', { 0: label, 1: ids.length }), 'domain', d, count(ids, a.practices), ids.length);
    }),
    badge('diez-practicas', say('Constancia'), say('Completa 10 prácticas.'), 'streak', 'general', practices, 10),
    badge('todos-los-retos', say('Retador'), say('Supera los {0} retos.', { 0: challengeIds.length }), 'trophy', 'general', challenges, challengeIds.length),
    badge('laboratorio-completo', say('Laboratorio completo'), say('Completa las {0} prácticas y todos los retos.', { 0: practiceIds.length }), 'crown', 'general', practices + challenges, practiceIds.length + challengeIds.length),
  ];
}
