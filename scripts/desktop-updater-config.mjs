#!/usr/bin/env node
// Escribe la configuración que se suma a tauri.conf.json (`tauri build --config <archivo>`)
// para generar instaladores firmados y con su número de versión. Con ELAB_PUBLISH=true la aplicación lleva además la
// clave pública y la dirección donde buscar actualizaciones; sin él (pruebas en los PR) no
// se actualiza sola.
//
//   TAURI_UPDATER_PUBKEY=… node scripts/desktop-updater-config.mjs <archivo de salida>
import { writeFileSync } from 'node:fs';
import { readReleases } from '../frontend/build/releases.ts';

const repo = process.env.GITHUB_REPOSITORY ?? 'javiermendoza12345/electronics-lab';
const pubkey = process.env.TAURI_UPDATER_PUBKEY?.trim();
const [output] = process.argv.slice(2);
if (!output || !pubkey) {
  console.error('Uso: TAURI_UPDATER_PUBKEY=… desktop-updater-config.mjs <archivo de salida>');
  process.exit(1);
}
const endpoints = process.env.ELAB_PUBLISH === 'true' ? [`https://github.com/${repo}/releases/latest/download/latest.json`] : [];
writeFileSync(output, JSON.stringify({ version: readReleases()[0].version, bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey, endpoints } } }));
