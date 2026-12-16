import { LEVELS, verifyProject } from '@elab/academy';
import { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { TUTORIALS } from './index';

/**
 * Criterio de salida de la Fase 7: «cada tutorial abre su proyecto y su resultado se
 * verifica en CI». Cada proyecto pasa la validación del esquema (la misma que al
 * importar un archivo), su resultado esperado se comprueba con los motores de simulación
 * y cada ejercicio empieza sin resolver y se resuelve con su solución de referencia.
 */

describe('catálogo de tutoriales', () => {
  it('identificadores únicos y posición única en cada nivel', () => {
    expect(new Set(TUTORIALS.map((t) => t.id)).size).toBe(TUTORIALS.length);
    expect(new Set(TUTORIALS.map((t) => t.project.id)).size).toBe(TUTORIALS.length);
    for (const level of LEVELS) {
      const orders = TUTORIALS.filter((t) => t.level === level).map((t) => t.order);
      expect(new Set(orders).size).toBe(orders.length);
      expect(orders.every((o) => Number.isInteger(o) && o >= 1)).toBe(true);
    }
  });
});

describe.each(TUTORIALS.map((t) => [`${t.level} ${t.order}: ${t.title}`, t] as const))('%s', (_name, t) => {
  it('tiene todas las secciones de un tutorial', () => {
    expect(t.objective).not.toBe('');
    expect(t.materials.length).toBeGreaterThan(0);
    expect(t.components.length).toBeGreaterThan(0);
    expect(t.steps.length).toBeGreaterThanOrEqual(3);
    expect(t.expected).not.toBe('');
    expect(t.commonErrors.length).toBeGreaterThan(0);
    expect(t.checks.length).toBeGreaterThan(0);
    expect(t.exercises.length).toBeGreaterThan(0);
    expect(t.quiz.length).toBeGreaterThanOrEqual(3);
    for (const q of t.quiz) expect(q.answer).toBeLessThan(q.options.length);
  });

  it('su proyecto es válido y se abre en el simulador', () => {
    expect(() => Project.parse(t.project)).not.toThrow();
  });

  // Los guiones de Arduino co-simulan varios segundos: más margen que los 5 s por defecto.
  it('el resultado esperado se cumple con los motores de simulación', { timeout: 60_000 }, () => {
    const results = verifyProject(t.project, t.checks);
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  it.each(t.exercises.map((e) => [e.id, e] as const))('ejercicio %s: empieza sin resolver y su solución lo cumple', { timeout: 60_000 }, (_id, e) => {
    expect(verifyProject(t.project, e.checks).some((r) => !r.ok)).toBe(true);
    const solved = e.solve(t.project);
    expect(() => Project.parse(solved)).not.toThrow();
    expect(verifyProject(solved, e.checks).filter((r) => !r.ok)).toEqual([]);
  });
});
