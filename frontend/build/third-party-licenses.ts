import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Publica junto a la aplicación el texto de licencia (y el NOTICE, si existe) de cada
 * paquete npm que acaba dentro del bundle. El minificador elimina los comentarios de
 * licencia, así que este archivo es lo que cumple con MIT, ISC y Apache-2.0 §4.
 */
export const LICENSES_FILE = 'third-party-licenses.txt';

interface PackageInfo {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly texts: readonly string[];
}

function packageRoot(moduleId: string): string | null {
  const marker = `${sep}node_modules${sep}`;
  const i = moduleId.lastIndexOf(marker);
  if (i < 0) return null;
  const rest = moduleId.slice(i + marker.length).split(sep);
  const depth = rest[0]?.startsWith('@') ? 2 : 1;
  return moduleId.slice(0, i + marker.length) + rest.slice(0, depth).join(sep);
}

function readPackage(root: string): PackageInfo | null {
  const pkgPath = join(root, 'package.json');
  if (!existsSync(pkgPath)) return null;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: string; version?: string; license?: string };
  if (!pkg.name) return null;
  const files = readdirSync(root).filter((f) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(f)).sort();
  const texts = files.map((f) => `--- ${f} ---\n${readFileSync(join(root, f), 'utf8').trim()}`);
  return { name: pkg.name, version: pkg.version ?? '?', license: pkg.license ?? 'desconocida', texts };
}

export function thirdPartyLicenses(): Plugin {
  return {
    name: 'elab-third-party-licenses',
    apply: 'build',
    generateBundle() {
      const roots = new Set<string>();
      for (const id of this.getModuleIds()) {
        const root = packageRoot(id.replace(/\?.*$/, ''));
        if (root) roots.add(existsSync(join(root, 'package.json')) ? root : dirname(root));
      }
      const packages = [...roots]
        .map(readPackage)
        .filter((p): p is PackageInfo => p !== null)
        .sort((a, b) => a.name.localeCompare(b.name, 'en'));
      const missing = packages.filter((p) => p.texts.length === 0).map((p) => p.name);
      if (missing.length > 0) this.warn(`Paquetes sin archivo de licencia: ${missing.join(', ')}`);
      const body = packages
        .map((p) => [`${p.name}@${p.version} (${p.license})`, ...p.texts].join('\n\n'))
        .join(`\n\n${'='.repeat(78)}\n\n`);
      this.emitFile({
        type: 'asset',
        fileName: LICENSES_FILE,
        source: `Electronics Lab: licencias de terceros incluidas en esta aplicación.\nEl service worker (sw.js) incluye módulos de Workbox, con la misma licencia MIT que workbox-window.\n\n${body}\n`,
      });
    },
  };
}
