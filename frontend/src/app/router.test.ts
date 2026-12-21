import { describe, expect, it } from 'vitest';
import { academyHref, calculatorsHref, challengeHref, submissionHref, taskHref, teacherHref, editorHref, parseRoute, practiceHref, practicesHref, tutorialHref } from './router';

describe('parseRoute', () => {
  it('reconoce el editor y vuelve al panel ante cualquier otra cosa', () => {
    expect(parseRoute(editorHref('abc-123'))).toEqual({ page: 'editor', projectId: 'abc-123' });
    expect(parseRoute('')).toEqual({ page: 'dashboard' });
    expect(parseRoute('#/proyecto/../x')).toEqual({ page: 'dashboard' });
    expect(parseRoute('#/proyecto/<script>')).toEqual({ page: 'dashboard' });
  });

  it('reconoce la Academia y cada tutorial', () => {
    expect(parseRoute(academyHref)).toEqual({ page: 'academy' });
    expect(parseRoute(tutorialHref('ley-de-ohm'))).toEqual({ page: 'tutorial', tutorialId: 'ley-de-ohm' });
    expect(parseRoute('#/academia/Ley_de_Ohm')).toEqual({ page: 'dashboard' });
  });

  it('reconoce las prácticas y cada proyecto de práctica', () => {
    expect(parseRoute(practicesHref)).toEqual({ page: 'practice' });
    expect(parseRoute(practiceHref('blink-arduino'))).toEqual({ page: 'practice-detail', practiceId: 'blink-arduino' });
    expect(parseRoute('#/practicas/Blink')).toEqual({ page: 'dashboard' });
  });

  it('reconoce las calculadoras', () => {
    expect(parseRoute(calculatorsHref)).toEqual({ page: 'calculators' });
    expect(parseRoute(teacherHref)).toEqual({ page: 'teacher' });
    expect(parseRoute(taskHref('aB_-9'))).toEqual({ page: 'task', payload: 'aB_-9' });
    expect(parseRoute(submissionHref('xyz'))).toEqual({ page: 'submission', payload: 'xyz' });
    expect(parseRoute('#/tarea/a+b')).toEqual({ page: 'dashboard' });
    expect(parseRoute(challengeHref('divisor-3v3'))).toEqual({ page: 'challenge', challengeId: 'divisor-3v3' });
  });
});
