import { verifyProject } from '@elab/academy';
import { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { PRACTICE_LEVELS, PRACTICE_PROJECTS } from './index';

/**
 * Cada proyecto de práctica se abre en el simulador (pasa la validación del esquema, la
 * misma que al importar un archivo) y su resultado esperado se comprueba con los motores.
 * Las variaciones que traen su propia modificación también se verifican.
 */

describe('catálogo de proyectos de práctica', () => {
  it('identificadores únicos y todos los niveles con proyectos', () => {
    expect(new Set(PRACTICE_PROJECTS.map((p) => p.id)).size).toBe(PRACTICE_PROJECTS.length);
    expect(new Set(PRACTICE_PROJECTS.map((p) => p.project.id)).size).toBe(PRACTICE_PROJECTS.length);
    for (const level of PRACTICE_LEVELS) expect(PRACTICE_PROJECTS.some((p) => p.level === level)).toBe(true);
  });

  it('están ordenados por nivel', () => {
    const order = PRACTICE_PROJECTS.map((p) => PRACTICE_LEVELS.indexOf(p.level));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe.each(PRACTICE_PROJECTS.map((p) => [`${p.level}: ${p.title}`, p] as const))('%s', (_name, p) => {
  it('tiene explicación, pasos y resultado esperado', () => {
    expect(p.summary).not.toBe('');
    expect(p.explanation.length).toBeGreaterThan(0);
    expect(p.steps.length).toBeGreaterThan(0);
    expect(p.expected).not.toBe('');
    expect(p.concepts.length).toBeGreaterThan(0);
    expect(p.checks.length).toBeGreaterThan(0);
  });

  it('su proyecto es válido y se abre en el simulador', () => {
    expect(() => Project.parse(p.project)).not.toThrow();
  });

  // Los que se verifican con ngspice se comprueban en frontend/src/simulation/analog/practice-ngspice.test.ts.
  it.skipIf(p.engine === 'ngspice')('el resultado esperado se cumple con los motores de simulación', { timeout: 120_000 }, () => {
    const results = verifyProject(p.project, p.checks);
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  const verified = p.engine === 'ngspice' ? [] : p.variations.filter((v) => v.apply && v.checks);
  if (verified.length > 0) {
    it.each(verified.map((v) => [v.text, v] as const))('variación: %s', { timeout: 120_000 }, (_t, v) => {
      const changed = v.apply?.(p.project) ?? p.project;
      expect(() => Project.parse(changed)).not.toThrow();
      expect(verifyProject(changed, v.checks ?? []).filter((r) => !r.ok)).toEqual([]);
    });
  }
});
