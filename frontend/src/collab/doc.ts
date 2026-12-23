import {
  CodeUnit as CodeUnitSchema,
  ComponentInstance as ComponentSchema,
  ImportedBoard as BoardSchema,
  Junction as JunctionSchema,
  LibraryPart as LibraryPartSchema,
  NetLabel as LabelSchema,
  PlcProgram as PlcSchema,
  ProjectKind,
  SimulationConfig as SimulationSchema,
  Wire as WireSchema,
  type Circuit,
  type CodeUnit,
  type ImportedBoard,
  type LibraryPart,
  type PlcProgram,
  type Project,
} from '@elab/schema';
import * as Y from 'yjs';
import { stableJson } from '../storage/content-key';
import type { Resolver } from '../stores/circuit/geometry';
import { pruneDangling } from '../stores/circuit/merge';
import { textDelta } from '../stores/diff/text-delta';

/**
 * El proyecto como documento compartido (CRDT de Yjs). Cada pieza, cable, unión y etiqueta
 * es una entrada independiente, así dos personas pueden editar a la vez cosas distintas sin
 * pisarse; si cambian exactamente la misma, gana una de las dos y ambas ven lo mismo. El
 * código (sketch y texto estructurado) se mezcla carácter a carácter.
 *
 * Lo que llega de la otra persona son datos de terceros: cada entrada se valida con el
 * esquema del proyecto y la que no cumple se ignora.
 */

const COLLECTIONS = ['components', 'wires', 'junctions', 'labels'] as const;
type Collection = (typeof COLLECTIONS)[number];
const SCHEMAS = { components: ComponentSchema, wires: WireSchema, junctions: JunctionSchema, labels: LabelSchema } as const;

const PLC_FIELDS = ['language', 'cycleMs', 'process', 'variables', 'rungs', 'blocks', 'wires'] as const;
const PLC_TEXT = 'st';

interface SafeParser {
  safeParse(v: unknown): { readonly success: boolean };
}

/** Los valores del documento son inmutables: basta validar cada uno una vez. */
const checked = new WeakMap<object, boolean>();
function valid(schema: SafeParser, value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return schema.safeParse(value).success;
  let ok = checked.get(value);
  if (ok === undefined) {
    ok = schema.safeParse(value).success;
    checked.set(value, ok);
  }
  return ok;
}

const root = (doc: Y.Doc) => doc.getMap<unknown>('project');
const collection = (doc: Y.Doc, name: Collection) => doc.getMap<unknown>(name);
const library = (doc: Y.Doc) => doc.getMap<unknown>('library');
const code = (doc: Y.Doc) => doc.getMap<unknown>('code');
const files = (doc: Y.Doc) => doc.getMap<unknown>('files');
const plcMap = (doc: Y.Doc) => doc.getMap<unknown>('plc');

export const isSeeded = (doc: Y.Doc): boolean => root(doc).has('kind');

/** Cambia un texto compartido tocando solo el tramo distinto, para no pisar lo que escribe el otro. */
function editText(map: Y.Map<unknown>, name: string, next: string): void {
  let text = map.get(name);
  if (!(text instanceof Y.Text)) {
    text = new Y.Text(next);
    map.set(name, text);
    return;
  }
  const shared = text as Y.Text;
  const delta = textDelta(shared.toString(), next);
  if (!delta) return;
  shared.delete(delta.from, delta.to - delta.from);
  shared.insert(delta.from, delta.insert);
}

function writeList(map: Y.Map<unknown>, before: readonly { readonly id: string }[], after: readonly { readonly id: string }[]): void {
  if (before === after) return;
  const old = new Map(before.map((x) => [x.id, x]));
  for (const x of after) {
    if (old.get(x.id) !== x) map.set(x.id, x);
    old.delete(x.id);
  }
  for (const id of old.keys()) map.delete(id);
}

const isText = (name: string): boolean => /\.(ino|py)$/.test(name);
const fileKey = (board: string, name: string): string => `${board}/${name}`;

function writeCode(doc: Y.Doc, before: readonly CodeUnit[], after: readonly CodeUnit[]): void {
  if (before === after) return;
  const flat = (units: readonly CodeUnit[]) => new Map(units.flatMap((u) => Object.entries(u.files).map(([name, text]) => [fileKey(u.boardComponentId, name), { name, text }] as const)));
  const old = flat(before);
  for (const u of after) {
    const was = before.find((x) => x.boardComponentId === u.boardComponentId);
    if (was?.id !== u.id || was.language !== u.language) code(doc).set(u.boardComponentId, { id: u.id, language: u.language });
  }
  for (const [k, f] of flat(after)) {
    const same = old.get(k)?.text === f.text;
    old.delete(k);
    if (same) continue;
    if (isText(f.name)) editText(files(doc), k, f.text);
    else files(doc).set(k, f.text);
  }
  for (const k of old.keys()) files(doc).delete(k);
  for (const u of before) if (!after.some((x) => x.boardComponentId === u.boardComponentId)) code(doc).delete(u.boardComponentId);
}

function writePlc(doc: Y.Doc, before: PlcProgram | undefined, after: PlcProgram | undefined): void {
  if (!after || before === after) return;
  const map = plcMap(doc);
  for (const field of PLC_FIELDS) if (!before || before[field] !== after[field]) map.set(field, after[field]);
  if (before?.st !== after.st) editText(map, PLC_TEXT, after.st);
}

/** Pasa al documento lo que cambió entre dos estados del proyecto local (`before` null: todo). */
export function writeProject(doc: Y.Doc, before: Project | null, after: Project, origin: unknown): void {
  doc.transact(() => {
    const r = root(doc);
    if (!before) r.set('kind', after.kind);
    if (before?.name !== after.name) r.set('name', after.name);
    if (!before || (before.simulation !== after.simulation && stableJson(before.simulation) !== stableJson(after.simulation))) r.set('simulation', after.simulation);
    if ((before?.board ?? null) !== (after.board ?? null)) r.set('board', after.board ?? null);
    for (const c of COLLECTIONS) writeList(collection(doc, c), before?.circuit[c] ?? [], after.circuit[c]);
    // La biblioteca solo crece: borrar una definición dejaría sin símbolo a quien aún la usa.
    for (const part of after.library ?? []) {
      const known = library(doc).get(part.typeId);
      if (known !== part && stableJson(known) !== stableJson(part)) library(doc).set(part.typeId, part);
    }
    writeCode(doc, before?.code ?? [], after.code ?? []);
    writePlc(doc, before?.plc, after.plc);
  }, origin);
}

/**
 * Entradas válidas, en el orden local; lo nuevo va al final en el orden en que se creó, para
 * que la netlist numere las redes igual en los dos lados. Conserva el array si nada cambió.
 */
function readList<T extends { readonly id: string }>(map: Y.Map<unknown>, schema: SafeParser, local: readonly T[]): readonly T[] {
  const incoming = new Map<string, T>();
  for (const [id, v] of map.entries()) if (valid(schema, v) && (v as T).id === id) incoming.set(id, v as T);
  const out: T[] = [];
  for (const x of local) {
    const now = incoming.get(x.id);
    if (now) out.push(now);
    incoming.delete(x.id);
  }
  out.push(...incoming.values());
  return out.length === local.length && out.every((x, i) => x === local[i]) ? local : out;
}

function readCode(doc: Y.Doc, local: readonly CodeUnit[] | undefined): readonly CodeUnit[] | undefined {
  const units: CodeUnit[] = [];
  const contents = [...files(doc).entries()];
  for (const [board, meta] of code(doc).entries()) {
    if (typeof meta !== 'object' || meta === null) continue;
    const prefix = fileKey(board, '');
    const own = contents.filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v instanceof Y.Text ? v.toString() : v]);
    const parsed = CodeUnitSchema.safeParse({ ...meta, boardComponentId: board, files: Object.fromEntries(own) });
    if (!parsed.success) continue;
    const mine = local?.find((u) => u.boardComponentId === board);
    units.push(mine && stableJson(mine) === stableJson(parsed.data) ? mine : parsed.data);
  }
  if (units.length === (local?.length ?? 0) && units.every((u) => local?.includes(u))) return local;
  return units;
}

function readPlc(doc: Y.Doc, local: PlcProgram | undefined): PlcProgram | undefined {
  const map = plcMap(doc);
  if (map.size === 0) return local;
  const st = map.get(PLC_TEXT);
  const raw = Object.fromEntries(PLC_FIELDS.map((f) => [f, map.get(f)]));
  const parsed = PlcSchema.safeParse({ ...raw, st: st instanceof Y.Text ? st.toString() : '' });
  if (!parsed.success) return local;
  if (!local) return parsed.data;
  // Los campos iguales conservan su objeto, para que solo se repinte lo que cambió.
  const next = { ...parsed.data };
  const keep = <K extends keyof PlcProgram>(k: K) => {
    if (stableJson(next[k]) === stableJson(local[k])) next[k] = local[k];
  };
  (['language', 'cycleMs', 'process', 'variables', 'rungs', 'blocks', 'wires', 'st'] as const).forEach(keep);
  return (Object.keys(next) as (keyof PlcProgram)[]).every((k) => next[k] === local[k]) ? local : next;
}

/** La placa pesa: si es la misma se conserva el objeto y no se vuelve a leer. */
const sameBoard = (mine: ImportedBoard | undefined, theirs: ImportedBoard): ImportedBoard => (mine && mine.data === theirs.data && stableJson(mine) === stableJson(theirs) ? mine : theirs);

/** Proyecto local actualizado con el documento. Devuelve el mismo objeto si no hay cambios. */
export function readProject(doc: Y.Doc, local: Project, resolve: Resolver): Project {
  const r = root(doc);
  const list = <T extends { readonly id: string }>(c: Collection, mine: readonly T[]) => readList(collection(doc, c), SCHEMAS[c], mine) as T[];
  const merged: Circuit = {
    components: list('components', local.circuit.components),
    wires: list('wires', local.circuit.wires),
    junctions: list('junctions', local.circuit.junctions),
    labels: list('labels', local.circuit.labels),
  };
  const pruned = pruneDangling(merged, resolve);
  const same = (a: readonly unknown[], b: readonly unknown[]): boolean => a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
  const circuit = COLLECTIONS.every((c) => same(pruned[c], local.circuit[c])) ? local.circuit : pruned;

  const name = r.get('name');
  const sim = SimulationSchema.safeParse(r.get('simulation'));
  const kind = ProjectKind.safeParse(r.get('kind'));
  const nextCode = readCode(doc, local.code);
  const plc = readPlc(doc, local.plc);
  const out: Project = {
    ...local,
    name: typeof name === 'string' && name.trim() !== '' ? name.slice(0, 200) : local.name,
    kind: kind.success ? kind.data : local.kind,
    circuit,
    simulation: sim.success && stableJson(sim.data) !== stableJson(local.simulation) ? sim.data : local.simulation,
  };
  if (nextCode) out.code = [...nextCode];
  if (nextCode === local.code && local.code) out.code = local.code;
  if (plc) out.plc = plc;
  // `null` es que la han quitado; lo que no es válido se ignora.
  const board = r.get('board');
  if (board === null) delete out.board;
  else if (valid(BoardSchema, board)) out.board = sameBoard(local.board, board as ImportedBoard);
  const keys = ['name', 'kind', 'circuit', 'simulation', 'code', 'plc', 'board'] as const;
  return keys.every((k) => out[k] === local[k]) ? local : out;
}

/** Piezas propias válidas que trae el documento. */
export const readLibrary = (doc: Y.Doc): LibraryPart[] => [...library(doc).values()].filter((v): v is LibraryPart => valid(LibraryPartSchema, v));

function nextFree(ref: string, taken: ReadonlySet<string>): string {
  let end = ref.length;
  while (end > 0 && (ref[end - 1] ?? '') >= '0' && (ref[end - 1] ?? '') <= '9') end--;
  const prefix = ref.slice(0, end);
  let n = 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/**
 * Dos personas pueden colocar a la vez una pieza con la misma referencia (dos «R3»). Lo
 * arregla solo quien invitó, para que no la renombren los dos.
 */
export function fixDuplicateRefs(doc: Y.Doc, origin: unknown): void {
  const map = collection(doc, 'components');
  const list = [...map.values()].filter((v): v is Circuit['components'][number] => valid(ComponentSchema, v)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const taken = new Set(list.map((c) => c.ref));
  if (taken.size === list.length) return;
  const seen = new Set<string>();
  doc.transact(() => {
    for (const c of list) {
      if (!seen.has(c.ref)) {
        seen.add(c.ref);
        continue;
      }
      const ref = nextFree(c.ref, taken);
      taken.add(ref);
      map.set(c.id, { ...c, ref });
    }
  }, origin);
}
