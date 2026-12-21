import { CHALLENGES } from '@elab/content/practice';
import { describe, expect, it } from 'vitest';
import { encodeShare } from '../../app/share';
import { decodeSubmission, decodeTask, encodeSubmission, encodeTask, parseCheck, taskKey, type Task } from './task';

const challenge = CHALLENGES.find((c) => c.id === 'divisor-3v3')!;
const task: Task = { title: 'Divisor de 3,3 V', instructions: 'Consigue 3,3 V.', author: 'Prof. García', project: challenge.start, checks: challenge.checks };

describe('tareas por enlace', () => {
  it('una tarea va y vuelve igual por el enlace', async () => {
    const payload = await encodeTask(task);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    const back = await decodeTask(payload);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.title).toBe(task.title);
    expect(back.value.author).toBe(task.author);
    expect(back.value.checks).toEqual(task.checks);
    expect(back.value.project.circuit).toEqual(task.project.circuit);
  });

  it('todas las comprobaciones de los retos pasan la validación', () => {
    for (const c of CHALLENGES) for (const check of c.checks) expect(parseCheck(JSON.parse(JSON.stringify(check))), `${c.id}: ${check.label}`).toEqual(check);
  });

  it('rechaza comprobaciones mal formadas o con campos de más', () => {
    expect(parseCheck({ kind: 'reading', label: 'x', component: 'vm1', range: { min: 2, max: 1 } })).toBeNull();
    expect(parseCheck({ kind: 'led', label: 'x', component: 'd1', lit: 'sí' })).toBeNull();
    expect(parseCheck({ kind: 'arduino', label: 'x', steps: [{ run: 1, evil: true }] })).toBeNull();
    expect(parseCheck({ kind: 'arduino', label: 'x', steps: [{ run: 9999 }] })).toBeNull();
    expect(parseCheck({ kind: 'script', label: 'x' })).toBeNull();
  });

  it('un enlace dañado o de otro tipo da un mensaje legible', async () => {
    expect(await decodeTask('%%%')).toMatchObject({ ok: false });
    expect(await decodeTask(await encodeShare('{"format":"otra"}'))).toMatchObject({ ok: false, message: 'El enlace no es una tarea de Electronics Lab.' });
    const noChecks = await encodeShare(JSON.stringify({ format: 'electronics-lab/tarea', version: 1, title: 't', instructions: '', checks: [] }));
    expect(await decodeTask(noChecks)).toMatchObject({ ok: false });
  });

  it('la entrega lleva la tarea, el alumno y su proyecto', async () => {
    const solved = challenge.solve(challenge.start);
    const payload = await encodeSubmission({ task, student: 'Ana', project: solved, submittedAt: '2026-12-21T10:00:00.000Z' });
    const back = await decodeSubmission(payload);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.student).toBe('Ana');
    expect(back.value.task.checks).toEqual(task.checks);
    expect(back.value.project.circuit).toEqual(solved.circuit);
    expect(await decodeTask(payload)).toMatchObject({ ok: false });
  });

  it('la clave de la tarea es estable', () => {
    expect(taskKey('abc')).toBe(taskKey('abc'));
    expect(taskKey('abc')).not.toBe(taskKey('abd'));
    expect(taskKey('abc')).toMatch(/^tarea:[a-z0-9]+$/);
  });
});
