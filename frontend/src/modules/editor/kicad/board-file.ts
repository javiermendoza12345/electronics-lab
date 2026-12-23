import type { Circuit, ImportedBoard } from '@elab/schema';
import { decodeShare, encodeShare } from '../../../app/share';
import type { Resolver } from '../../../stores/circuit/geometry';
import { pinNumbers } from './parts';
import { readBoard, type BoardFile } from './pcb-reader';
import { KicadError } from './reader';
import { kicadRefs } from './schematic';

/**
 * La placa importada tal como se guarda en el proyecto: el archivo de KiCad sin lo que no hace
 * falta (identificadores, imágenes, sangrías) y comprimido, y a qué pin del circuito va cada
 * patilla. Una placa de 1 MB queda en unos 200 kB.
 */

/** Lo mismo que admite el esquema del proyecto. */
const MAX_DATA = 4_000_000;
/** Texto ya descomprimido: la placa de ejemplo más grande de KiCad ocupa 8,5 MB. */
const MAX_TEXT = 32_000_000;
/** Identificadores que KiCad vuelve a crear solo, grupos que los citan e imágenes incrustadas. */
const DROPPED = new Set(['uuid', 'tstamp', 'tedit', 'group', 'generated', 'image', 'embedded_files', 'render_cache']);

/** Quita del texto las listas de `DROPPED` y los espacios de sobra, sin tocar nada más. */
export function slimBoard(text: string): string {
  const out: string[] = [];
  let i = 0;
  /** Profundidad dentro de una lista que se descarta (0: se conserva). */
  let skip = 0;
  let space = false;
  const put = (s: string): void => {
    if (skip > 0) return;
    if (space && out.length > 0 && out[out.length - 1] !== '(' && s !== ')') out.push(' ');
    space = false;
    out.push(s);
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      put(text.slice(i, end + 1));
      i = end + 1;
    } else if (c === '(') {
      const name = /[a-z_0-9]*/y;
      name.lastIndex = i + 1;
      if (skip > 0 || DROPPED.has(name.exec(text)?.[0] ?? '')) skip++;
      else put('(');
      i++;
    } else if (c === ')') {
      if (skip > 0) skip--;
      else {
        space = false;
        put(')');
      }
      i++;
    } else if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      space = true;
      i++;
    } else {
      let end = i + 1;
      while (end < text.length && !' \n\r\t()"'.includes(text[end] as string)) end++;
      put(text.slice(i, end));
      i = end;
    }
  }
  return out.join('');
}

export async function packBoard(text: string, name: string, links: ImportedBoard['links']): Promise<ImportedBoard> {
  const data = await encodeShare(slimBoard(text));
  if (data.length > MAX_DATA) throw new KicadError('BIG_PCB');
  return { format: 'kicad_pcb', name: name.slice(0, 200) || 'KiCad', data, links };
}

export const boardText = (board: ImportedBoard): Promise<string> => decodeShare(board.data, MAX_TEXT);

/** Placa para un proyecto que ya existe. Lo que ya estaba enlazado se conserva mientras siga ahí. */
export async function joinBoard(text: string, name: string, circuit: Circuit, resolve: Resolver, before?: ImportedBoard): Promise<ImportedBoard> {
  const file = readBoard(text);
  const pads = new Set(file.parts.flatMap((p) => p.pads.map((pad) => `${p.ref}.${pad.number}`)));
  const alive = new Set(circuit.components.map((c) => c.id));
  const kept = (before?.links ?? []).filter((l) => alive.has(l.componentId) && pads.has(l.pad));
  const known = new Set(kept.map((l) => l.componentId));
  return packBoard(text, name, [...kept, ...linkByReference(file, circuit, resolve).filter((l) => !known.has(l.componentId))]);
}

/** Una placa recién abierta: su archivo y lo que se ha leído de él. */
export interface OpenBoard {
  readonly board: ImportedBoard;
  readonly file: BoardFile;
  readonly text: string;
}

export async function openBoard(board: ImportedBoard): Promise<OpenBoard> {
  const text = await boardText(board);
  return { board, text, file: readBoard(text) };
}

/** Une la placa con un circuito que ya existe: por la referencia y el número de patilla. */
export function linkByReference(file: BoardFile, circuit: Circuit, resolve: Resolver): ImportedBoard['links'] {
  const pads = new Set(file.parts.flatMap((p) => p.pads.map((pad) => `${p.ref}.${pad.number}`)));
  const refs = kicadRefs(circuit);
  return circuit.components.flatMap((c) => {
    const def = resolve(c.typeId);
    if (!def) return [];
    return [...pinNumbers(def, c.props)].flatMap(([pinId, number]) => {
      // En una pieza que vino de un símbolo de KiCad, el pin ya se llama como la patilla.
      const pad = [`${refs.get(c.id) ?? c.ref}.${number}`, `${c.ref}.${number}`].find((p) => pads.has(p));
      return pad === undefined ? [] : [{ componentId: c.id, pinId, pad }];
    });
  });
}
