// Genera docs/schema/project-1.schema.json a partir del esquema Zod (fuente de verdad).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ProjectFileV1 } from '../src/v1.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../../../docs/schema/project-1.schema.json');
const schema = z.toJSONSchema(ProjectFileV1, { target: 'draft-2020-12' });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ title: 'Electronics Lab project file v1', ...schema }, null, 2)}\n`);
console.log(`JSON Schema escrito en ${out}`);
