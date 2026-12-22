import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, compareVersions, parseReleases, RELEASES, releasesAfter } from './releases';

describe('versión y novedades', () => {
  it('la versión de escritorio es la primera de releases.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../../../desktop/package.json', import.meta.url), 'utf8')) as { version: string };
    expect(pkg.version).toBe(APP_VERSION);
  });

  it('las versiones van de la más nueva a la más antigua, con fecha y cambios en los dos idiomas', () => {
    expect(parseReleases(RELEASES)).toEqual(RELEASES);
    RELEASES.forEach((r, i) => {
      expect(r.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(r.date).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(r.changes.length).toBeGreaterThan(0);
      const older = RELEASES[i + 1];
      if (older) {
        expect(compareVersions(r.version, older.version)).toBeGreaterThan(0);
        expect(r.date >= older.date).toBe(true);
      }
    });
  });

  it('compara números, no texto', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(releasesAfter(RELEASES, '0.1.0').map((r) => r.version)).not.toContain('0.1.0');
  });

  it('descarta novedades mal formadas', () => {
    const ok = { version: '9.0.0', date: '2027-01-01', changes: [{ es: 'a', en: 'b' }] };
    expect(parseReleases([ok, null, { version: 1 }, { ...ok, changes: [{ es: 'a' }] }, { ...ok, changes: [null] }])).toEqual([ok]);
    expect(parseReleases(undefined)).toEqual([]);
  });
});
