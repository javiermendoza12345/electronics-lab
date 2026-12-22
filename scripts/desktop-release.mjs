#!/usr/bin/env node
// Prepara la Release de la versión de escritorio con los instaladores que construyó
// .github/workflows/desktop.yml: los renombra sin espacios y escribe `latest.json` (lo que
// lee la aplicación para saber si hay una versión nueva) y las notas de la Release.
//
//   TAURI_UPDATER_PUBKEY=… node scripts/desktop-release.mjs <carpeta de artefactos> <carpeta de salida> <sistema>…
//
// Los sistemas son windows, linux y macos. `latest.json` solo nombra los que se piden: la
// Release sale con Windows y Linux, y se rehace con los tres cuando termina macOS.
// Deja los archivos que se suben en <salida>/archivos y las notas en <salida>/notas.md.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const REPO = process.env.GITHUB_REPOSITORY ?? 'javiermendoza12345/electronics-lab';
const [input, root, ...systems] = process.argv.slice(2);
if (!input || !root || systems.length === 0) fail('Uso: desktop-release.mjs <carpeta de artefactos> <carpeta de salida> <sistema>…');
const publicKey = process.env.TAURI_UPDATER_PUBKEY?.trim();
if (!publicKey) fail('Falta TAURI_UPDATER_PUBKEY.');

const releases = JSON.parse(readFileSync(new URL('../frontend/src/app/releases.json', import.meta.url), 'utf8'));
const { version, date, changes } = releases[0];
const tag = `v${version}`;

// `platforms`: claves de latest.json que sirve cada instalador. La aplicación busca primero
// la de su propio tipo de instalador y después la general del sistema.
const KINDS = [
  { system: 'windows', ends: '-setup.exe', name: `Electronics-Lab_${version}_windows-x64-setup.exe`, platforms: ['windows-x86_64-nsis', 'windows-x86_64'] },
  { system: 'windows', ends: '.msi', name: `Electronics-Lab_${version}_windows-x64.msi`, platforms: ['windows-x86_64-msi'] },
  { system: 'linux', ends: '.AppImage', name: `Electronics-Lab_${version}_linux-x64.AppImage`, platforms: ['linux-x86_64-appimage', 'linux-x86_64'] },
  { system: 'linux', ends: '.deb', name: `Electronics-Lab_${version}_linux-x64.deb`, platforms: ['linux-x86_64-deb'] },
  { system: 'macos', ends: '.app.tar.gz', name: `Electronics-Lab_${version}_macos-arm64.app.tar.gz`, platforms: ['darwin-aarch64-app', 'darwin-aarch64'] },
  { system: 'macos', ends: '.dmg', name: `Electronics-Lab_${version}_macos-arm64.dmg`, platforms: [] },
];

const unknown = systems.filter((s) => !KINDS.some((k) => k.system === s));
if (unknown.length > 0) fail(`Sistema desconocido: ${unknown.join(', ')}.`);

const files = walk(input);
const output = join(root, 'archivos');
mkdirSync(output, { recursive: true });
const platforms = {};
for (const kind of KINDS.filter((k) => systems.includes(k.system))) {
  const found = files.filter((f) => f.endsWith(kind.ends));
  if (found.length !== 1) fail(`Se esperaba un archivo *${kind.ends} y hay ${found.length}.`);
  const [file] = found;
  copyFileSync(file, join(output, kind.name));
  if (kind.platforms.length === 0) continue;
  const signature = readFileSync(`${file}.sig`, 'utf8').trim();
  checkSignature(signature, basename(file));
  const url = `https://github.com/${REPO}/releases/download/${tag}/${kind.name}`;
  for (const p of kind.platforms) platforms[p] = { signature, url };
}

const notes = changes.map((c) => `- ${c.es}`).join('\n');
writeFileSync(join(output, 'latest.json'), `${JSON.stringify({ version, notes, pub_date: `${date}T00:00:00Z`, platforms, releases }, null, 2)}\n`);
writeFileSync(join(root, 'notas.md'), `${notes}\n`);
console.log(`Release ${tag} preparada: ${readdirSync(output).join(', ')}`);

/**
 * La firma tiene que ser de la pareja de la clave pública que lleva la aplicación, y para
 * esta versión: si no, los equipos ya instalados rechazarían la actualización.
 */
function checkSignature(signature, name) {
  const lines = Buffer.from(signature, 'base64').toString('utf8').split('\n');
  const keyId = (line) => Buffer.from(line ?? '', 'base64').subarray(2, 10).toString('hex');
  const expected = keyId(Buffer.from(publicKey, 'base64').toString('utf8').split('\n')[1]);
  if (expected.length !== 16) fail('TAURI_UPDATER_PUBKEY no es una clave pública de Tauri.');
  if (keyId(lines[1]) !== expected) fail(`${name}: la clave privada con que se firmó no corresponde a TAURI_UPDATER_PUBKEY.`);
  if (!/^trusted comment:/.test(lines[2] ?? '') || !lines[2].split(/[\t ]/).includes(`version:${version}`)) fail(`${name}: la firma no es de la versión ${version} (${lines[2] ?? 'sin comentario'}).`);
}

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const path = join(dir, f);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
