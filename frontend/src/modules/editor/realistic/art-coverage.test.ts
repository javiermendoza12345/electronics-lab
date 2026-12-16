import { ALL_COMPONENTS } from '@elab/catalog';
import { describe, expect, it } from 'vitest';
import { artBounds, hasRealisticArt } from './RealisticArt';

/** La protoboard ya es su propio dibujo; el resto debe tener aspecto real. */
const SYMBOL_ONLY = new Set(['board.breadboard']);

describe('vista realista', () => {
  it('todas las piezas del catálogo tienen dibujo realista', () => {
    const missing = ALL_COMPONENTS.filter((d) => !SYMBOL_ONLY.has(d.typeId) && !hasRealisticArt(d.typeId)).map((d) => d.typeId);
    expect(missing).toEqual([]);
  });

  it('cada dibujo tiene caja y contiene todos sus pines', () => {
    for (const def of ALL_COMPONENTS.filter((d) => hasRealisticArt(d.typeId))) {
      const b = artBounds(def.typeId);
      expect(b, def.typeId).toBeDefined();
      const [x, y, w, h] = b ?? [0, 0, 0, 0];
      for (const p of def.pins) {
        const inside = p.position.x >= x - 1e-9 && p.position.x <= x + w + 1e-9 && p.position.y >= y - 1e-9 && p.position.y <= y + h + 1e-9;
        expect(inside, `${def.typeId}:${p.id}`).toBe(true);
      }
    }
  });
});
