import { Project } from '@elab/schema';
import { t } from '../../../app/i18n';
import type { Resolver } from '../../../stores/circuit/geometry';
import { importKicad, kicadErrorText } from './import';
import { KicadError } from './reader';
import { isZip, unzip, ZipError } from './unzip';

/**
 * De los archivos que elige la persona (un ZIP, o los `.kicad_sch` sueltos) a un proyecto de la
 * aplicación listo para guardar.
 */

/** Total de texto que se lee: el proyecto de ejemplo más grande de KiCad ocupa 15 MB. */
const MAX_BYTES = 64_000_000;
const WANTED = /\.kicad_(sch|pro|pcb)$/i;
const NOW = '2026-01-01T00:00:00.000Z';

export type KicadOutcome =
  | { readonly ok: true; readonly project: Project; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly message: string };

const depth = (path: string): number => path.split('/').length;
const base = (path: string): string => path.split('/').pop() ?? path;

/** Archivos de KiCad por su nombre. Si un nombre se repite en el ZIP, vale el de fuera. */
async function readFiles(files: readonly File[]): Promise<Map<string, string>> {
  const found: { path: string; text: string }[] = [];
  let left = MAX_BYTES;
  for (const file of files) {
    if (file.size > left) throw new ZipError('TOO_BIG');
    const data = new Uint8Array(await file.arrayBuffer());
    const entries = isZip(data) ? await unzip(data, (n) => WANTED.test(n) && !n.startsWith('__MACOSX/'), left) : new Map([[file.name, data]]);
    for (const [path, bytes] of entries) {
      left -= bytes.length;
      found.push({ path, text: new TextDecoder().decode(bytes) });
    }
  }
  const out = new Map<string, string>();
  for (const f of found.sort((a, b) => depth(a.path) - depth(b.path))) if (!out.has(base(f.path))) out.set(base(f.path), f.text);
  return out;
}

/** El proyecto de KiCad como proyecto de la aplicación (la identidad y las fechas las pone quien lo guarda). */
export async function openKicad(chosen: readonly File[], resolve: Resolver): Promise<KicadOutcome> {
  try {
    const files = await readFiles(chosen);
    const names = [...files.keys()];
    if (!names.some((n) => n.endsWith('.kicad_sch'))) {
      if (names.some((n) => n.endsWith('.kicad_pcb'))) throw new KicadError('PCB');
      if (names.some((n) => n.endsWith('.sch'))) throw new KicadError('NOT_SCH');
      throw new KicadError('NO_SCH');
    }
    const { name, circuit, library, warnings } = importKicad(files, resolve);
    const project = Project.safeParse({
      id: 'kicad',
      name: name.trim().slice(0, 200) || 'KiCad',
      kind: 'analog',
      circuit,
      ...(library.length > 0 ? { library } : {}),
      simulation: { analysis: 'op' },
      createdAt: NOW,
      updatedAt: NOW,
    });
    if (!project.success) {
      // Lo único que un esquema correcto puede incumplir son los tamaños máximos.
      const big = project.error.issues.some((i) => i.code === 'too_big');
      return { ok: false, message: big ? t('El esquema es demasiado grande para el simulador ({0} piezas, {1} tipos distintos).', { 0: circuit.components.length, 1: library.length }) : (project.error.issues[0]?.message ?? '') };
    }
    return { ok: true, project: project.data, warnings };
  } catch (e) {
    if (!(e instanceof ZipError)) return { ok: false, message: kicadErrorText(e) };
    const text = { BROKEN: t('El ZIP está dañado o incompleto.'), TOO_BIG: t('Los archivos son demasiado grandes.'), UNSUPPORTED: t('El ZIP está cifrado o usa un formato que no se puede leer.') };
    return { ok: false, message: text[e.code] };
  }
}
