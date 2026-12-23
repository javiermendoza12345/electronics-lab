import { Project, type Circuit, type ImportedBoard, type LibraryPart } from '@elab/schema';
import { t } from '../../../app/i18n';
import type { Resolver } from '../../../stores/circuit/geometry';
import { isUntouched } from './board';
import { boardCircuit } from './board-circuit';
import { packBoard } from './board-file';
import { importKicad, kicadErrorText } from './import';
import { readBoard } from './pcb-reader';
import { KicadError } from './reader';
import { isZip, unzip, ZipError } from './unzip';

/**
 * De los archivos que elige la persona (un ZIP, o los `.kicad_sch` y `.kicad_pcb` sueltos) a un
 * proyecto de la aplicación listo para guardar.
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

interface Opened {
  readonly name: string;
  readonly circuit: Circuit;
  readonly library: readonly LibraryPart[];
  readonly warnings: readonly string[];
  readonly board?: ImportedBoard;
}

const stem = (file: string): string => file.replace(/\.kicad_pcb$/i, '');

/** Una placa sin esquema: el circuito se saca de ella. */
async function fromBoard(file: string, files: ReadonlyMap<string, string>, resolve: Resolver): Promise<Opened> {
  const text = files.get(file) as string;
  const { links, ...rest } = boardCircuit(readBoard(text), resolve);
  return { name: stem(file), ...rest, board: await packBoard(text, stem(file), links) };
}

/** El esquema y, si viene, su placa. Una placa que no se puede leer no impide abrir el esquema. */
async function fromSchematic(boards: readonly string[], files: ReadonlyMap<string, string>, resolve: Resolver): Promise<Opened> {
  const { root, origins, ...rest } = importKicad(files, resolve);
  const file = boards.find((b) => stem(b) === root) ?? boards[0];
  if (file === undefined) return rest;
  try {
    const text = files.get(file) as string;
    // Exportada desde aquí y sin pasar por KiCad: la aplicación la vuelve a trazar mejor (con su plano de tierra).
    if (isUntouched(text)) return rest;
    readBoard(text);
    const links = [...origins].map(([pin, pad]) => {
      const cut = pin.indexOf(':');
      return { componentId: pin.slice(0, cut), pinId: pin.slice(cut + 1), pad };
    });
    return { ...rest, board: await packBoard(text, stem(file), links) };
  } catch (e) {
    // Un proyecto recién creado trae la placa vacía: no hay nada que contar.
    if (e instanceof KicadError && e.message === 'EMPTY_PCB') return rest;
    return { ...rest, warnings: [...rest.warnings, t('No se ha podido traer la placa: {0}', { 0: kicadErrorText(e) })] };
  }
}

/** La placa de los archivos elegidos, para unirla a un proyecto que ya existe. */
export async function readBoardFile(chosen: readonly File[]): Promise<{ readonly ok: true; readonly name: string; readonly text: string } | { readonly ok: false; readonly message: string }> {
  try {
    const files = await readFiles(chosen);
    const file = [...files.keys()].find((n) => n.toLowerCase().endsWith('.kicad_pcb'));
    if (file === undefined) return { ok: false, message: t('No hay ninguna placa de KiCad (.kicad_pcb).') };
    const text = files.get(file) as string;
    readBoard(text);
    return { ok: true, name: stem(file), text };
  } catch (e) {
    return { ok: false, message: fileErrorText(e) };
  }
}

function fileErrorText(e: unknown): string {
  if (!(e instanceof ZipError)) return kicadErrorText(e);
  return { BROKEN: t('El ZIP está dañado o incompleto.'), TOO_BIG: t('Los archivos son demasiado grandes.'), UNSUPPORTED: t('El ZIP está cifrado o usa un formato que no se puede leer.') }[e.code];
}

/** El proyecto de KiCad como proyecto de la aplicación (la identidad y las fechas las pone quien lo guarda). */
export async function openKicad(chosen: readonly File[], resolve: Resolver): Promise<KicadOutcome> {
  try {
    const files = await readFiles(chosen);
    const names = [...files.keys()];
    const boards = names.filter((n) => n.endsWith('.kicad_pcb'));
    const [only] = boards;
    const loose = !names.some((n) => n.endsWith('.kicad_sch'));
    if (loose && only === undefined) {
      if (names.some((n) => n.endsWith('.sch'))) throw new KicadError('NOT_SCH');
      throw new KicadError('NO_SCH');
    }
    const { name, circuit, library, warnings, board } = loose ? await fromBoard(only as string, files, resolve) : await fromSchematic(boards, files, resolve);
    const project = Project.safeParse({
      id: 'kicad',
      name: name.trim().slice(0, 200) || 'KiCad',
      kind: 'analog',
      circuit,
      ...(library.length > 0 ? { library: [...library] } : {}),
      ...(board ? { board } : {}),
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
    return { ok: false, message: fileErrorText(e) };
  }
}
