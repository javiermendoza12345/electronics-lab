import { describe, expect, it } from 'vitest';
import { parseRoute } from './router';
import { decodeShare, encodeShare, sharedHref, shareUrl } from './share';

describe('compartir por enlace', () => {
  it('comprime y recupera el texto exacto, con acentos y símbolos', async () => {
    const text = JSON.stringify({ name: 'Circuito con LED — 220 Ω', items: Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, value: 1000 })) });
    const payload = await encodeShare(text);
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(payload.length).toBeLessThan(text.length / 4);
    expect(await decodeShare(payload)).toBe(text);
  });

  it('rechaza enlaces dañados', async () => {
    await expect(decodeShare('no válido!')).rejects.toThrow();
    const payload = await encodeShare('{"a":1}'.repeat(50));
    await expect(decodeShare(payload.slice(0, payload.length - 6))).rejects.toThrow();
  });

  it('la ruta reconoce el enlace y el enlace absoluto conserva la ruta base', async () => {
    const payload = await encodeShare('{}');
    expect(parseRoute(sharedHref(payload))).toEqual({ page: 'shared', payload });
    expect(parseRoute('#/compartir/')).toEqual({ page: 'dashboard' });
    expect(shareUrl('abc', { origin: 'https://x.github.io', pathname: '/electronics-lab/', search: '' })).toBe('https://x.github.io/electronics-lab/#/compartir/abc');
  });
});
