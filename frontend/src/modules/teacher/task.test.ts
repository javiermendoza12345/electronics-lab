import { CHALLENGES } from '@elab/content/practice';
import { describe, expect, it } from 'vitest';
import { encodeShare } from '../../app/share';
import { decodeSubmission, decodeTask, encodeSubmission, encodeTask, examTiming, parseCheck, taskKey, type Submission, type Task } from './task';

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

  it('las condiciones del examen viajan en el enlace y se validan', async () => {
    const back = await decodeTask(await encodeTask({ ...task, exam: { minutes: 45, help: false } }));
    expect(back.ok && back.value.exam).toEqual({ minutes: 45, help: false });
    const plain = await decodeTask(await encodeTask(task));
    expect(plain.ok && plain.value.exam).toBeUndefined();
    expect(await decodeTask(await encodeTask({ ...task, exam: { minutes: 100_000, help: false } }))).toMatchObject({ ok: false });
  });

  it('mide el tiempo del examen y avisa si las horas no cuadran', async () => {
    const at = (min: number) => new Date(Date.UTC(2026, 11, 21, 10, min)).toISOString();
    const sub = (end: number, edited: number): Submission => ({
      task: { ...task, exam: { minutes: 30, help: false } },
      student: 'Ana',
      project: { ...task.project, updatedAt: at(edited) },
      submittedAt: at(end),
      exam: { startedAt: at(0), reason: 'submitted' },
    });
    expect(examTiming(sub(20, 19))).toEqual({ usedMs: 20 * 60_000, limitMs: 30 * 60_000, suspicious: false });
    expect(examTiming(sub(45, 19))?.suspicious).toBe(true);
    expect(examTiming(sub(30, 40))?.suspicious).toBe(true);
    const without: Submission = { task: { ...task, exam: { minutes: 30, help: false } }, student: 'Ana', project: task.project, submittedAt: at(20) };
    expect(examTiming(without)?.suspicious).toBe(true);
    expect(examTiming({ ...without, task })).toBeNull();

    const back = await decodeSubmission(await encodeSubmission(sub(20, 19)));
    expect(back.ok && back.value.exam).toEqual({ startedAt: at(0), reason: 'submitted' });
    expect(back.ok && examTiming(back.value)?.suspicious).toBe(false);
  });
});
