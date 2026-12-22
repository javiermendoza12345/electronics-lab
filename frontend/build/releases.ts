import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Versiones de la aplicación, la más nueva primero.
 *
 * Cada mejora deja sus novedades en su propio archivo (`frontend/src/app/releases/<tema>.json`)
 * sin número ni fecha: así dos PR nunca tocan la misma línea. El número lo da el orden en que
 * llegan a la rama: cada commit de su línea principal (`--first-parent`, es decir, cada PR
 * fusionado) que añade novedades es una versión menor más, a partir de la última de
 * `releases.json`, que guarda las anteriores a este sistema. Un archivo borrado sigue gastando
 * su número, para no repetir el de una versión ya publicada.
 *
 * Lo usan Vite, Vitest y los scripts de `scripts/`, que lo cargan directamente con Node.
 */
export interface BuiltRelease {
  readonly version: string;
  readonly date: string;
  readonly changes: readonly { readonly es: string; readonly en: string }[];
}

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const APP = 'frontend/src/app';
const DIR = `${APP}/releases`;

/** Ruta fija de git, sin buscarlo en el PATH: una carpeta escribible ahí podría suplantarlo. */
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git', String.raw`C:\Program Files\Git\cmd\git.exe`].find((path) => existsSync(path));

interface Batch {
  readonly date: string;
  readonly files: readonly string[];
}

export function readReleases(repo: string = REPO): BuiltRelease[] {
  const old = JSON.parse(readFileSync(join(repo, APP, 'releases.json'), 'utf8')) as BuiltRelease[];
  const [major = 0, minor = 0] = (old[0]?.version ?? '0.0.0').split('.').map(Number);
  const dir = join(repo, DIR);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];

  const batches = mergedBatches(repo);
  const merged = new Set(batches.flatMap((b) => b.files));
  const uncommitted = files.filter((f) => !merged.has(f));
  if (uncommitted.length > 0) batches.push({ date: new Date().toISOString().slice(0, 10), files: uncommitted });

  const releases = batches.map(({ date, files: added }, i) => ({
    version: `${major}.${minor + i + 1}.0`,
    date,
    // Un archivo borrado y vuelto a añadir cuenta en la última versión que lo trajo.
    changes: files
      .filter((f) => added.includes(f) && !batches.slice(i + 1).some((b) => b.files.includes(f)))
      .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as BuiltRelease['changes']),
  }));
  return [...releases.filter((r) => r.changes.length > 0).reverse(), ...old];
}

/** Archivos de novedades que añadió cada commit de la línea principal, del más antiguo al más nuevo. */
function mergedBatches(repo: string): Batch[] {
  const git = (...args: string[]) => {
    if (!GIT) throw new Error('No se encontró git para calcular la versión.');
    return execFileSync(GIT, ['-c', 'core.quotePath=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  };
  let log: string;
  try {
    // Con el historial cortado saldría otro número: en CI es un error (fetch-depth: 0).
    if (process.env['CI'] && git('rev-parse', '--is-shallow-repository').trim() === 'true') throw new Error('La versión se calcula con el historial completo de git: usa fetch-depth: 0 en actions/checkout.');
    log = git('log', '--first-parent', '--diff-merges=first-parent', '--no-renames', '--diff-filter=A', '--reverse', '--format=%x00%cs', '--name-only', 'HEAD', '--', DIR);
  } catch (error) {
    if (process.env['CI']) throw error;
    // Sin git o sin historial (código descargado en un zip): todo lo pendiente cuenta como una sola versión.
    return [];
  }
  return log
    .split('\0')
    .slice(1)
    .map((entry) => {
      const [date = '', ...paths] = entry.split('\n').filter(Boolean);
      return { date, files: paths.filter((p) => p.endsWith('.json')).map((p) => basename(p)) };
    })
    .filter((b) => b.files.length > 0);
}
