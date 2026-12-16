import { HEX_FILE, META_FILE, SKETCH_FILE, textHash } from '@elab/arduino';
import type { CodeUnit, Project } from '@elab/schema';

// Nombres de archivo y huella del sketch: compartidos con los proyectos de la Academia.
export { HEX_FILE, META_FILE, SKETCH_FILE, textHash } from '@elab/arduino';

/** De dónde salió el .hex cargado y con qué versión del código fuente se corresponde. */
export interface ProgramOrigin {
  readonly kind: 'example' | 'file' | 'compiled';
  readonly name: string;
  /** Huella del sketch con el que se compiló el .hex; null si se desconoce (archivo externo). */
  readonly sketchHash: string | null;
}

export interface BoardProgram {
  readonly sketch: string;
  readonly hex: string | null;
  readonly origin: ProgramOrigin | null;
}

export const NEW_SKETCH = `void setup() {
  // Se ejecuta una vez al arrancar.
}

void loop() {
  // Se repite sin parar.
}
`;

function parseOrigin(text: string | undefined): ProgramOrigin | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<ProgramOrigin>;
    if ((v.kind === 'example' || v.kind === 'file' || v.kind === 'compiled') && typeof v.name === 'string') {
      return { kind: v.kind, name: v.name, sketchHash: typeof v.sketchHash === 'string' ? v.sketchHash : null };
    }
  } catch {
    // Un programa.json ilegible equivale a no saber el origen.
  }
  return null;
}

export function boardProgram(project: Project, boardId: string): BoardProgram {
  const unit = project.code?.find((u) => u.boardComponentId === boardId);
  const hex = unit?.files[HEX_FILE];
  return { sketch: unit?.files[SKETCH_FILE] ?? NEW_SKETCH, hex: hex && hex.trim() !== '' ? hex : null, origin: parseOrigin(unit?.files[META_FILE]) };
}

/** true si el .hex se compiló de otra versión del sketch que se está viendo. */
export function programIsStale(p: BoardProgram): boolean {
  return p.hex !== null && p.origin?.sketchHash != null && p.origin.sketchHash !== textHash(p.sketch);
}

function unitFor(boardId: string, files: Record<string, string>): CodeUnit {
  return { id: `code-${boardId}`.slice(0, 64), boardComponentId: boardId, language: 'arduino-cpp', files };
}

export function exampleUnit(boardId: string, example: { readonly name: string; readonly sketch: string; readonly hex: string }): CodeUnit {
  const origin: ProgramOrigin = { kind: 'example', name: example.name, sketchHash: textHash(example.sketch) };
  return unitFor(boardId, { [SKETCH_FILE]: example.sketch, [HEX_FILE]: example.hex, [META_FILE]: JSON.stringify(origin) });
}

/**
 * Programa compilado en el navegador. `compiled` es el texto que se compiló; `current`, el que
 * hay ahora en el editor (puede haber cambiado mientras se compilaba).
 */
export function compiledUnit(boardId: string, current: string, compiled: string, hex: string): CodeUnit {
  const origin: ProgramOrigin = { kind: 'compiled', name: SKETCH_FILE, sketchHash: textHash(compiled) };
  return unitFor(boardId, { [SKETCH_FILE]: current, [HEX_FILE]: hex, [META_FILE]: JSON.stringify(origin) });
}

/**
 * true si hay que compilar el sketch antes de ejecutar: la placa no tiene programa o el que
 * tiene salió de otra versión del código. Un .hex cargado de un archivo se respeta.
 */
export function needsCompile(p: BoardProgram): boolean {
  return p.hex === null || programIsStale(p);
}

export function hexFileUnit(boardId: string, current: BoardProgram, fileName: string, hex: string): CodeUnit {
  const origin: ProgramOrigin = { kind: 'file', name: fileName, sketchHash: null };
  return unitFor(boardId, { [SKETCH_FILE]: current.sketch, [HEX_FILE]: hex, [META_FILE]: JSON.stringify(origin) });
}

export function sketchUnit(boardId: string, current: BoardProgram, sketch: string): CodeUnit {
  const files: Record<string, string> = { [SKETCH_FILE]: sketch };
  if (current.hex !== null) files[HEX_FILE] = current.hex;
  if (current.origin) files[META_FILE] = JSON.stringify(current.origin);
  return unitFor(boardId, files);
}
