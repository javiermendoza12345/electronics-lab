import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readReleases } from '../../build/releases';

let repo: string;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Prueba', '-c', 'user.email=prueba@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, stdio: 'pipe' });
const news = (name: string) => {
  // Git borra la carpeta al cambiar a una rama donde queda vacía.
  mkdirSync(join(repo, 'frontend/src/app/releases'), { recursive: true });
  writeFileSync(join(repo, 'frontend/src/app/releases', `${name}.json`), JSON.stringify([{ es: name, en: name }]));
};
const commit = (message: string) => {
  git('add', '-A');
  git('commit', '-m', message);
};
/** Un PR: rama desde `from`, con varios commits, para fusionar después. */
const branch = (name: string, ...files: string[]) => {
  git('checkout', '-b', name, 'main');
  for (const f of files) {
    news(f);
    commit(f);
  }
  git('checkout', 'main');
};
const merge = (name: string) => git('merge', '--no-ff', '-m', `Fusiona ${name}`, name);
const versions = () => readReleases(repo).map((r) => [r.version, r.changes.map((c) => c.es).join()]);

describe('número de versión', () => {
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'elab-version-'));
    mkdirSync(join(repo, 'frontend/src/app'), { recursive: true });
    writeFileSync(join(repo, 'frontend/src/app/releases.json'), JSON.stringify([{ version: '0.13.0', date: '2026-12-22', changes: [{ es: 'vieja', en: 'old' }] }]));
    git('init', '-b', 'main');
    commit('inicio');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it('lo da el orden de fusión, no el de creación, y nunca hay conflictos', () => {
    branch('a', 'zeta', 'extra');
    branch('b', 'alfa');
    branch('c', 'media');
    merge('b');
    merge('a');
    // Al fusionar otro PR, los ya publicados conservan su número.
    const before = versions();
    expect(before).toEqual([['0.15.0', 'extra,zeta'], ['0.14.0', 'alfa'], ['0.13.0', 'vieja']]);
    merge('c');
    expect(versions()).toEqual([['0.16.0', 'media'], ...before]);
  });

  it('una rama puesta al día con main no cambia los números al fusionarse', () => {
    branch('a', 'uno');
    branch('b', 'dos');
    merge('a');
    git('checkout', 'b');
    git('merge', '-m', 'main en b', 'main');
    git('checkout', 'main');
    merge('b');
    expect(versions()).toEqual([['0.15.0', 'dos'], ['0.14.0', 'uno'], ['0.13.0', 'vieja']]);
  });

  it('quitar una mejora no libera su número, y sin confirmar cuenta como la siguiente', () => {
    news('uno');
    commit('uno');
    rmSync(join(repo, 'frontend/src/app/releases/uno.json'));
    commit('quita uno');
    expect(versions()).toEqual([['0.13.0', 'vieja']]);
    news('dos');
    expect(versions()).toEqual([['0.15.0', 'dos'], ['0.13.0', 'vieja']]);
  });
});
