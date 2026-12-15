import { describe, expect, it } from 'vitest';
import { editorHref, parseRoute } from './router';

describe('parseRoute', () => {
  it('reconoce el editor y vuelve al panel ante cualquier otra cosa', () => {
    expect(parseRoute(editorHref('abc-123'))).toEqual({ page: 'editor', projectId: 'abc-123' });
    expect(parseRoute('')).toEqual({ page: 'dashboard' });
    expect(parseRoute('#/proyecto/../x')).toEqual({ page: 'dashboard' });
    expect(parseRoute('#/proyecto/<script>')).toEqual({ page: 'dashboard' });
  });
});
