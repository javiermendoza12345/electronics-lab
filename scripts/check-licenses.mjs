#!/usr/bin/env node
// Verifica que todas las dependencias instaladas (prod y dev) usan licencias de la
// lista permitida. Falla el proceso si encuentra otra. Sin dependencias externas.
import { readdirSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0',
  'BlueOak-1.0.0', 'CC0-1.0', 'CC-BY-4.0', 'Python-2.0', 'Unlicense', 'MPL-2.0',
]);
// Paquetes revisados manualmente (licencia correcta pero mal declarada en package.json).
const REVIEWED = new Map([]);

const root = new URL('..', import.meta.url).pathname;
const store = join(root, 'node_modules', '.pnpm');
if (!existsSync(store)) {
  console.error('No existe node_modules/.pnpm; ejecuta pnpm install primero.');
  process.exit(2);
}

const seen = new Map();
for (const entry of readdirSync(store)) {
  const nm = join(store, entry, 'node_modules');
  if (!existsSync(nm)) continue;
  for (const name of listPackages(nm)) {
    const pkgPath = join(nm, name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const real = realpathSync(pkgPath);
    if (seen.has(real)) continue;
    const pkg = JSON.parse(readFileSync(real, 'utf8'));
    if (pkg.name?.startsWith('@elab/')) continue;
    seen.set(real, { id: `${pkg.name}@${pkg.version}`, license: normalize(pkg.license ?? pkg.licenses) });
  }
}

const bad = [...seen.values()].filter(({ id, license }) => !REVIEWED.has(id) && !isAllowed(license));
const total = seen.size;
if (bad.length > 0) {
  console.error(`Licencias no permitidas (${bad.length} de ${total} paquetes):`);
  for (const b of bad) console.error(`  ${b.id}: ${b.license ?? 'SIN LICENCIA'}`);
  process.exit(1);
}
console.log(`Licencias OK: ${total} paquetes revisados.`);

function listPackages(dir) {
  const out = [];
  for (const d of readdirSync(dir)) {
    if (d.startsWith('.')) continue;
    if (d.startsWith('@')) for (const s of readdirSync(join(dir, d))) out.push(`${d}/${s}`);
    else out.push(d);
  }
  return out;
}

function normalize(lic) {
  if (!lic) return undefined;
  if (typeof lic === 'string') return lic;
  if (Array.isArray(lic)) return lic.map((l) => (typeof l === 'string' ? l : l.type)).join(' OR ');
  return lic.type;
}

function isAllowed(expr) {
  if (!expr) return false;
  const clean = expr.replace(/[()]/g, '').trim();
  if (clean.includes(' OR ')) return clean.split(' OR ').some((p) => isAllowed(p));
  if (clean.includes(' AND ')) return clean.split(' AND ').every((p) => isAllowed(p));
  return ALLOWED.has(clean);
}
