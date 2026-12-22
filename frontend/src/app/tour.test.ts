import { describe, expect, it } from 'vitest';
import { parseTour } from './tour';

describe('estado del recorrido guiado', () => {
  it('sin nada guardado es la primera visita', () => {
    expect(parseTour(null)).toEqual({ status: 'new' });
  });

  it('recupera el proyecto y el paso', () => {
    const saved = { status: 'active', projectId: 'p1', step: 'wire' };
    expect(parseTour(JSON.stringify(saved))).toEqual(saved);
  });

  it('un valor dañado o de otra versión no vuelve a ofrecer el recorrido', () => {
    for (const bad of ['', '{', 'null', '"x"', '{"status":"active","projectId":"p1","step":"otro"}', '{"status":"active","step":"wire"}']) expect(parseTour(bad)).toEqual({ status: 'done' });
  });
});
