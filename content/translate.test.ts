import type { Check } from '@elab/academy';
import { verifyProject } from '@elab/academy';
import { describe, expect, it } from 'vitest';
import en from './locales/en.json';
import { CHALLENGES, PRACTICE_PROJECTS } from './practice';
import { hasWords, translateChallenge, translatePractice, translateTutorial, translator } from './translate';
import { TUTORIALS } from './tutorials';

const dictionary: Readonly<Record<string, string>> = en;
const english = translator(dictionary);

/** Todos los textos que se piden al diccionario al traducir el contenido completo. */
function requested(): Set<string> {
  const seen = new Set<string>();
  const spy = (es: string) => {
    seen.add(es);
    return es;
  };
  TUTORIALS.forEach((t) => translateTutorial(t, spy));
  PRACTICE_PROJECTS.forEach((p) => translatePractice(p, spy));
  CHALLENGES.forEach((c) => translateChallenge(c, spy));
  return seen;
}

const count = (s: string, mark: string) => s.split(mark).length - 1;
const withoutLabel = (checks: readonly Check[]) => checks.map((c) => ({ ...c, label: '' }));

describe('contenido en inglés', () => {
  it('todos los textos de tutoriales, prácticas y retos están traducidos', () => {
    expect([...requested()].filter((s) => hasWords(s) && !(s in dictionary))).toEqual([]);
  });

  it('no quedan traducciones de textos que ya no existen', () => {
    const used = requested();
    expect(Object.keys(dictionary).filter((s) => !used.has(s))).toEqual([]);
  });

  it('las traducciones conservan las negritas y el código', () => {
    const wrong = Object.entries(dictionary).filter(([es, tr]) => count(es, '**') !== count(tr, '**') || count(es, '`') !== count(tr, '`'));
    expect(wrong).toEqual([]);
  });

  it('las traducciones usan punto decimal', () => {
    // «100,000» es un separador de miles; una coma con otro número de cifras sería decimal.
    expect(Object.values(dictionary).filter((s) => /\d,\d(?!\d{2}\b)/.test(s))).toEqual([]);
  });

  it('traducir no cambia identificadores, circuitos, comprobaciones ni respuestas', () => {
    for (const t of TUTORIALS) {
      const tr = translateTutorial(t, english);
      expect(tr.id).toBe(t.id);
      expect(tr.project.circuit).toBe(t.project.circuit);
      expect(withoutLabel(tr.checks)).toEqual(withoutLabel(t.checks));
      expect(tr.exercises.map((e) => [e.id, withoutLabel(e.checks)])).toEqual(t.exercises.map((e) => [e.id, withoutLabel(e.checks)]));
      expect(tr.quiz.map((q) => [q.answer, new Set(q.options).size])).toEqual(t.quiz.map((q) => [q.answer, q.options.length]));
      // Las listas usan el propio texto como clave de React: no puede repetirse.
      expect(new Set(tr.steps).size).toBe(t.steps.length);
      expect(new Set(tr.checks.map((c) => c.label)).size).toBe(t.checks.length);
    }
    for (const p of PRACTICE_PROJECTS) {
      const tr = translatePractice(p, english);
      expect([tr.id, tr.level]).toEqual([p.id, p.level]);
      expect(tr.project.circuit).toBe(p.project.circuit);
      expect(withoutLabel(tr.checks)).toEqual(withoutLabel(p.checks));
    }
    for (const c of CHALLENGES) {
      const tr = translateChallenge(c, english);
      expect([tr.id, tr.level]).toEqual([c.id, c.level]);
      expect(tr.start.circuit).toBe(c.start.circuit);
      expect(withoutLabel(tr.checks)).toEqual(withoutLabel(c.checks));
    }
  });

  it('el corrector explica el resultado en inglés', () => {
    const intro = translateTutorial(TUTORIALS[0]!, english);
    const results = verifyProject(intro.project, intro.checks, 'en');
    expect(results[0]).toMatchObject({ label: 'The LED lights up with the switch closed', ok: true });
    expect(results[0]?.detail).toMatch(/^The LED conducts .* it is on\.$/);
    // El idioma viaja con cada petición: la siguiente vuelve a ser en español.
    expect(verifyProject(intro.project, intro.checks)[0]?.detail).toMatch(/^El LED conduce/);
  });
});
