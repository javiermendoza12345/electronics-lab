#!/usr/bin/env node
// Añade un circuito propuesto a la galería de la comunidad:
//   node scripts/add-to-gallery.mjs '<enlace #/compartir/…>' \
//     --id mi-circuito --title "…" --author "…" --description "…" --tags radio,analógico
// Si la propuesta trae un archivo, va por la entrada estándar en lugar del enlace:
//   node scripts/add-to-gallery.mjs --id … --title … < circuito.elab.json
// Escribe frontend/src/modules/gallery/community/<id>.json. No ejecuta nada del circuito; la
// validación completa la hacen las pruebas (pnpm test) al leer todas las entradas.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { inflateRawSync } from 'node:zlib';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { id: { type: 'string' }, title: { type: 'string' }, author: { type: 'string' }, description: { type: 'string' }, tags: { type: 'string' } },
});
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const [source] = positionals;
const { id, title, author, description, tags } = values;
if (!id || !title || !author || !description || !tags) fail('Uso: node scripts/add-to-gallery.mjs [enlace] --id … --title … --author … --description … --tags a,b [< archivo.elab.json]');
if (!/^[a-z0-9-]{1,64}$/.test(id)) fail('El id solo admite minúsculas, números y guiones.');

const payload = source === undefined ? undefined : /#\/compartir\/([A-Za-z0-9_-]+)$/.exec(source)?.[1];
if (source !== undefined && !payload) fail('El enlace no es de un circuito compartido (#/compartir/…). Un archivo se pasa con < archivo.elab.json');
const text = payload ? inflateRawSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 10 * 1024 * 1024 }).toString('utf8') : readFileSync(0, 'utf8');
const project = JSON.parse(text);
if (project?.format !== 'elab.project') fail('No es un proyecto de Electronics Lab.');

const target = new URL(`../frontend/src/modules/gallery/community/${id}.json`, import.meta.url);
if (existsSync(target)) fail(`Ya existe un circuito con el id «${id}».`);
const entry = { title, author, description, tags: tags.split(',').map((x) => x.trim()).filter(Boolean), addedAt: new Date().toISOString().slice(0, 10), project };
writeFileSync(target, `${JSON.stringify(entry, null, 1)}\n`);
console.log(`Añadido: ${target.pathname}\nComprueba que es válido con: pnpm vitest run frontend/src/modules/gallery`);
