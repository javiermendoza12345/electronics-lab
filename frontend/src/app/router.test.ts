import { describe, expect, it } from 'vitest';
import { academyHref, editorHref, parseRoute, tutorialHref } from './router';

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
});
