import { describe, expect, it } from 'vitest';
import { formatCountdown, isExpired, isRunning, parseExams, type ExamRecord } from './exam';

const exam: ExamRecord = { key: 'tarea:abc', title: 'Ley de Ohm', href: '#/tarea/xyz', startedAt: 1000, endsAt: 61_000, help: false };

describe('exámenes con tiempo', () => {
  it('el reloj sale de la hora de inicio guardada', () => {
    expect(isRunning(exam, 60_999)).toBe(true);
    expect(isRunning(exam, 61_000)).toBe(false);
    expect(isExpired(exam, 61_000)).toBe(true);
    const done: ExamRecord = { ...exam, finished: { at: 30_000, reason: 'submitted' } };
    expect(isRunning(done, 40_000)).toBe(false);
    expect(isExpired(done, 99_000)).toBe(false);
  });

  it('cuenta atrás legible, sin negativos', () => {
    expect(formatCountdown(61_000)).toBe('01:01');
    expect(formatCountdown(59_100)).toBe('01:00');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
    expect(formatCountdown(-5)).toBe('00:00');
  });

  it('descarta lo guardado que no es un examen, incluidos enlaces a otros sitios', () => {
    expect(parseExams(null)).toEqual([]);
    expect(parseExams('no es json')).toEqual([]);
    expect(parseExams('{"key":"x"}')).toEqual([]);
    expect(parseExams(JSON.stringify([exam, { ...exam, href: 'https://ejemplo.com' }, { key: 'x' }, null]))).toEqual([exam]);
  });
});
