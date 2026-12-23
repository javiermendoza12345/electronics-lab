import type { CodeUnit } from '@elab/schema';
import { generateSketch } from '../blocks/generate';
import { EMPTY_WORKSPACE, parseBlocks, type BlocksFile, type WorkspaceState } from '../blocks/state';
import { NEW_SKETCH, sketchUnit, textHash, type BoardProgram } from './programs';

/** Programa de la placa hecho con bloques: el sketch se escribe solo a partir de ellos. */
export function blocksUnit(boardId: string, current: BoardProgram, workspace: WorkspaceState): CodeUnit {
  const sketch = generateSketch(workspace).code;
  const file: BlocksFile = { v: 1, active: true, hash: textHash(sketch), workspace };
  return sketchUnit(boardId, current, sketch, JSON.stringify(file));
}

/** Sigue con el código que generaron los bloques. Los bloques se guardan, por si se vuelve a ellos. */
export function leaveBlocksUnit(boardId: string, current: BoardProgram): CodeUnit {
  const file = parseBlocks(current.blocks);
  return sketchUnit(boardId, current, current.sketch, file ? JSON.stringify({ ...file, active: false }) : null);
}

/** Bloques con los que se seguiría: los guardados o, si no hay, un programa vacío. */
export const savedWorkspace = (current: BoardProgram): WorkspaceState => parseBlocks(current.blocks)?.workspace ?? EMPTY_WORKSPACE;

/** true si al pasar a bloques se perdería código escrito a mano: no se puede convertir en bloques. */
export function blocksWouldReplaceCode(current: BoardProgram): boolean {
  const compact = (s: string) => s.replace(/\s+/g, ' ').trim();
  const code = compact(current.sketch);
  if (code === '' || code === compact(NEW_SKETCH)) return false;
  return parseBlocks(current.blocks)?.hash !== textHash(current.sketch);
}
