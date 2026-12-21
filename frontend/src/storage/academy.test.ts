import 'fake-indexeddb/auto';
import { TUTORIALS } from '@elab/content';
import { afterEach, describe, expect, it } from 'vitest';
import { AcademyRepository } from './academy';
import { openDatabase, type ElabDatabase } from './db';
import { ProjectRepository } from './projects';

let counter = 0;
const dbs: ElabDatabase[] = [];

function setup() {
  const db = openDatabase(`academy-test-${++counter}`);
  dbs.push(db);
  const projects = new ProjectRepository(db, { newId: () => `p-${++counter}` });
  return { projects, academy: new AcademyRepository(db, projects) };
}

afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});

const tutorial = TUTORIALS[0]!;

describe('progreso de la Academia', () => {
  it('abre una copia de trabajo del tutorial con los mismos componentes y la reutiliza', async () => {
    const { academy, projects } = setup();
    const first = await academy.workingProject(tutorial.id, tutorial.project);
    expect(first.id).not.toBe(tutorial.project.id);
    expect(first.circuit).toEqual(tutorial.project.circuit);
    const again = await academy.workingProject(tutorial.id, tutorial.project);
    expect(again.id).toBe(first.id);
    expect((await projects.list()).map((p) => p.id)).toEqual([first.id]);
    expect(await academy.savedProject(tutorial.id)).toEqual(first);
  });

  it('si el alumno borra la copia, la siguiente apertura crea otra', async () => {
    const { academy, projects } = setup();
    const first = await academy.workingProject(tutorial.id, tutorial.project);
    await projects.remove(first.id);
    expect(await academy.savedProject(tutorial.id)).toBeNull();
    const second = await academy.workingProject(tutorial.id, tutorial.project);
    expect(second.id).not.toBe(first.id);
  });

  it('guarda los ejercicios superados y la mejor evaluación', async () => {
    const { academy } = setup();
    await academy.markExercise(tutorial.id, 'a');
    await academy.markExercise(tutorial.id, 'a');
    await academy.saveQuiz(tutorial.id, { correct: 3, total: 3, passed: true });
    const p = await academy.saveQuiz(tutorial.id, { correct: 1, total: 3, passed: false });
    expect(p.exercises).toEqual(['a']);
    expect(p.quiz).toEqual({ correct: 3, total: 3, passed: true });
    expect((await academy.all()).get(tutorial.id)?.exercises).toEqual(['a']);
  });

  it('marca prácticas y retos como completados y los lista por prefijo', async () => {
    const { academy } = setup();
    const first = await academy.markCompleted('practica:blink-arduino');
    const again = await academy.markCompleted('practica:blink-arduino');
    expect(again.completedAt).toBe(first.completedAt);
    await academy.markCompleted('reto:divisor-3v3');
    await academy.workingProject('practica:semaforo-arduino', tutorial.project);
    expect([...(await academy.completed('practica:'))]).toEqual(['blink-arduino']);
    expect([...(await academy.completed('reto:'))]).toEqual(['divisor-3v3']);
  });
});
