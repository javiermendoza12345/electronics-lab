import type { Project } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { contentKey } from '../../storage/content-key';

const project: Project = {
  id: 'p1',
  name: 'Divisor',
  kind: 'analog',
  circuit: { components: [], wires: [], junctions: [], labels: [] },
  simulation: { analysis: 'op' },
  createdAt: '2026-12-16T10:00:00.000Z',
  updatedAt: '2026-12-16T10:00:00.000Z',
};

describe('huella del contenido de un proyecto', () => {
  it('no depende del nombre, la fecha ni el orden de las claves', () => {
    const reordered = JSON.parse(JSON.stringify({ updatedAt: 'otra', simulation: project.simulation, circuit: project.circuit, kind: 'analog', name: 'Otro', id: 'p1', createdAt: project.createdAt })) as Project;
    expect(contentKey(reordered)).toBe(contentKey(project));
  });

  it('cambia con el circuito o la simulación', () => {
    expect(contentKey({ ...project, simulation: { analysis: 'tran', tran: { step: 1e-3, stop: 1 } } as Project['simulation'] })).not.toBe(contentKey(project));
  });
});
