import type { Check, Tutorial } from '@elab/academy';
import type { Project } from '@elab/schema';
import type { Challenge } from './practice/challenges';
import type { PracticeProject } from './practice/model';

/**
 * Traducción del contenido didáctico. El español es el idioma de origen; el diccionario
 * (`locales/<idioma>.json`) usa el texto español como clave, igual que la interfaz. Solo se
 * traduce lo que se lee: identificadores, circuitos, valores y código no cambian, así las
 * comprobaciones y el progreso guardado valen en cualquier idioma.
 */
export type Dictionary = Readonly<Record<string, string>>;
export type Translate = (es: string) => string;

/** Símbolos y unidades que se escriben igual en todos los idiomas. */
const UNITS = /\b(?:k|M|m|µ|n|p)?(?:Hz|Ohm)\b/g;

/** true si el texto tiene alguna palabra que traducir (no es solo números, unidades o siglas). */
export const hasWords = (s: string): boolean => /[a-záéíóúüñ]{3,}/i.test(s.replace(UNITS, ''));

/** Los textos sin palabras no están en el diccionario: solo cambia la coma decimal. */
export function translator(dictionary: Dictionary): Translate {
  return (es) => dictionary[es] ?? (hasWords(es) ? es : es.replace(/(\d),(\d)/g, '$1.$2'));
}

const translateChecks = (checks: readonly Check[], tr: Translate): Check[] => checks.map((c) => ({ ...c, label: tr(c.label) }));

/** «Práctica: LED» → prefijo y nombre por separado; el nombre es casi siempre el título. */
function translateProject(project: Project, tr: Translate): Project {
  const colon = project.name.indexOf(': ');
  const name = colon < 0 ? tr(project.name) : `${tr(project.name.slice(0, colon))}: ${tr(project.name.slice(colon + 2))}`;
  return { ...project, name };
}

export function translateTutorial(t: Tutorial, tr: Translate): Tutorial {
  return {
    ...t,
    title: tr(t.title),
    summary: tr(t.summary),
    objective: tr(t.objective),
    materials: t.materials.map(tr),
    components: t.components.map((c) => ({ name: tr(c.name), description: tr(c.description) })),
    steps: t.steps.map(tr),
    expected: tr(t.expected),
    commonErrors: t.commonErrors.map((e) => ({ error: tr(e.error), fix: tr(e.fix) })),
    project: translateProject(t.project, tr),
    checks: translateChecks(t.checks, tr),
    exercises: t.exercises.map((e) => ({ ...e, prompt: tr(e.prompt), hint: tr(e.hint), checks: translateChecks(e.checks, tr) })),
    quiz: t.quiz.map((q) => ({ ...q, question: tr(q.question), options: q.options.map(tr), explanation: tr(q.explanation) })),
  };
}

export function translatePractice(p: PracticeProject, tr: Translate): PracticeProject {
  return {
    ...p,
    title: tr(p.title),
    summary: tr(p.summary),
    concepts: p.concepts.map(tr),
    explanation: p.explanation.map(tr),
    steps: p.steps.map(tr),
    expected: tr(p.expected),
    variations: p.variations.map((v) => ({ ...v, text: tr(v.text) })),
    project: translateProject(p.project, tr),
    checks: translateChecks(p.checks, tr),
  };
}

export function translateChallenge(c: Challenge, tr: Translate): Challenge {
  return {
    ...c,
    title: tr(c.title),
    goal: tr(c.goal),
    rules: tr(c.rules),
    hint: tr(c.hint),
    solution: tr(c.solution),
    start: translateProject(c.start, tr),
    checks: translateChecks(c.checks, tr),
  };
}
