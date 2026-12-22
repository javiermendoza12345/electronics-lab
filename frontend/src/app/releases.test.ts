import { describe, expect, it } from 'vitest';
import { APP_VERSION, compareVersions, parseReleases, RELEASES, releasesAfter } from './releases';
import old from './releases.json';

describe('versión y novedades', () => {
  it('releases.json no crece: las novedades nuevas van en releases/<tema>.json', () => {
    expect(old[0]?.version).toBe('0.13.0');
    expect(RELEASES.slice(-old.length)).toEqual(old);
    expect(APP_VERSION).toBe(RELEASES[0]?.version);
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
