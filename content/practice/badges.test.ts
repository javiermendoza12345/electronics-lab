import { describe, expect, it } from 'vitest';
import { CHALLENGES, PRACTICE_PROJECTS, badges, levelProgress } from './index';

const none = { practices: new Set<string>(), challenges: new Set<string>() };

describe('insignias y progreso', () => {
  it('sin nada completado no hay insignias ganadas', () => {
    expect(badges(none).filter((b) => b.earned)).toEqual([]);
    expect(levelProgress(none).every((l) => l.done === 0 && l.total > 0)).toBe(true);
  });

  it('una práctica da la primera insignia y cuenta en su nivel', () => {
    const a = { practices: new Set(['blink-arduino', 'no-existe']), challenges: new Set<string>() };
    const earned = badges(a).filter((b) => b.earned).map((b) => b.id);
    expect(earned).toEqual(['primer-circuito']);
    expect(levelProgress(a).find((l) => l.level === 'basico')?.done).toBe(1);
    expect(badges(a).find((b) => b.id === 'diez-practicas')?.done).toBe(1);
  });

  it('completar un nivel entero da su insignia', () => {
    const novato = PRACTICE_PROJECTS.filter((p) => p.level === 'novato').map((p) => p.id);
    const earned = badges({ practices: new Set(novato), challenges: new Set() }).filter((b) => b.earned).map((b) => b.id);
    expect(earned).toContain('nivel-novato');
    expect(earned).not.toContain('nivel-basico');
  });

  it('todo completado las gana todas', () => {
    const all = { practices: new Set(PRACTICE_PROJECTS.map((p) => p.id)), challenges: new Set(CHALLENGES.map((c) => c.id)) };
    expect(badges(all).every((b) => b.earned)).toBe(true);
    expect(levelProgress(all).every((l) => l.done === l.total && l.challengesDone === l.challengesTotal)).toBe(true);
  });
});
