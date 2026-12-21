import { verifyProject } from '@elab/academy';
import { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { CHALLENGES, PRACTICE_LEVELS, PRACTICE_PROJECTS } from './index';

/**
 * Cada reto empieza en un circuito que no cumple el objetivo (alguna comprobación falla) y
 * su solución de referencia aprueba todas: así el alumno no puede superarlo sin tocar nada
 * y la evaluación automática no rechaza una solución correcta.
 */

describe('catálogo de retos', () => {
  it('identificadores únicos, sin chocar con las prácticas, y ordenados por nivel', () => {
    const ids = CHALLENGES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(CHALLENGES.map((c) => c.start.id)).size).toBe(ids.length);
    for (const c of CHALLENGES) expect(PRACTICE_PROJECTS.some((p) => p.project.id === c.start.id)).toBe(false);
    const order = CHALLENGES.map((c) => PRACTICE_LEVELS.indexOf(c.level));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe.each(CHALLENGES.map((c) => [`${c.level}: ${c.title}`, c] as const))('%s', (_name, c) => {
  it('el punto de partida es válido y no supera el reto', { timeout: 120_000 }, () => {
    expect(() => Project.parse(c.start)).not.toThrow();
    const results = verifyProject(c.start, c.checks);
    expect(results.some((r) => !r.ok), JSON.stringify(results)).toBe(true);
  });

  it('la solución de referencia supera todas las comprobaciones', { timeout: 120_000 }, () => {
    const solved = c.solve(c.start);
    expect(() => Project.parse(solved)).not.toThrow();
    expect(verifyProject(solved, c.checks).filter((r) => !r.ok)).toEqual([]);
  });
});
