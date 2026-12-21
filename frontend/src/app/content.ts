import { LEVEL_LABELS as LEVELS_ES, type Level, type Tutorial } from '@elab/academy';
import { TUTORIALS as TUTORIALS_ES } from '@elab/content';
import {
  CHALLENGES as CHALLENGES_ES,
  PRACTICE_DOMAIN_LABELS as DOMAINS_ES,
  PRACTICE_LEVEL_LABELS as PRACTICE_LEVELS_ES,
  PRACTICE_LEVEL_TEXT as PRACTICE_TEXT_ES,
  PRACTICE_PROJECTS as PROJECTS_ES,
  type Challenge,
  type PracticeProject,
} from '@elab/content/practice';
import { translateChallenge, translatePractice, translateTutorial, translator, type Translate } from '@elab/content/translate';
import { lang, t } from './i18n';

/**
 * Contenido didáctico en el idioma de la interfaz. El diccionario de los tutoriales pesa más
 * que el de la interfaz, así que solo se descarga en inglés y al entrar en la Academia, las
 * prácticas o el modo profesor. Las páginas importan el contenido de aquí, no de `@elab/content`.
 */
const english: Translate | null = lang === 'en' ? translator((await import('@elab/content/locales/en.json')).default) : null;

const localized = <T>(items: readonly T[], translate: (item: T, tr: Translate) => T): readonly T[] => (english ? items.map((i) => translate(i, english)) : items);

export const TUTORIALS: readonly Tutorial[] = localized(TUTORIALS_ES, translateTutorial);
export const tutorialById = (id: string): Tutorial | undefined => TUTORIALS.find((x) => x.id === id);

export const PRACTICE_PROJECTS: readonly PracticeProject[] = localized(PROJECTS_ES, translatePractice);
export const practiceById = (id: string): PracticeProject | undefined => PRACTICE_PROJECTS.find((p) => p.id === id);
/** Número del proyecto en la lista completa, desde 1. */
export const practiceNumber = (practice: PracticeProject): number => PRACTICE_PROJECTS.findIndex((p) => p.id === practice.id) + 1;

export const CHALLENGES: readonly Challenge[] = localized(CHALLENGES_ES, translateChallenge);
export const challengeById = (id: string): Challenge | undefined => CHALLENGES.find((c) => c.id === id);

/** Rótulos cortos (niveles y tipos): están en el diccionario de la interfaz. */
const labels = <K extends string>(record: Readonly<Record<K, string>>): Readonly<Record<K, string>> =>
  Object.fromEntries(Object.entries<string>(record).map(([k, v]) => [k, t(v)])) as Record<K, string>;

export const LEVEL_LABELS: Readonly<Record<Level, string>> = labels(LEVELS_ES);
export const PRACTICE_LEVEL_LABELS = labels(PRACTICE_LEVELS_ES);
export const PRACTICE_LEVEL_TEXT = labels(PRACTICE_TEXT_ES);
export const PRACTICE_DOMAIN_LABELS = labels(DOMAINS_ES);
