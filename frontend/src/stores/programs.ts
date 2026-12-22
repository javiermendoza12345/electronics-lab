import { BLOCKS_FILE, HEX_FILE, META_FILE, SKETCH_FILE, sourceFile, textHash, type BoardSpec } from '@elab/arduino';
import type { CodeUnit, Project } from '@elab/schema';

// Nombres de archivo y huella del sketch: compartidos con los proyectos de la Academia.
export { BLOCKS_FILE, HEX_FILE, META_FILE, SKETCH_FILE, sourceFile, textHash } from '@elab/arduino';

/** Lenguaje de una placa: Arduino (se compila) o MicroPython (se ejecuta tal cual). */
export type ProgramLanguage = BoardSpec['language'];

/** De dónde salió el .hex cargado y con qué versión del código fuente se corresponde. */
export interface ProgramOrigin {
  readonly kind: 'example' | 'file' | 'compiled';
  readonly name: string;
  /** Huella del sketch con el que se compiló el .hex; null si se desconoce (archivo externo). */
  readonly sketchHash: string | null;
}

export interface BoardProgram {
  readonly language: ProgramLanguage;
  /** Código fuente: el .ino o el main.py. */
  readonly sketch: string;
  readonly hex: string | null;
  readonly origin: ProgramOrigin | null;
  /** Bloques de los que sale el sketch (JSON de `blocks/state.ts`), si se ha programado con ellos. */
  readonly blocks: string | null;
}

export const NEW_SKETCH = `void setup() {
  // Se ejecuta una vez al arrancar.
}

void loop() {
  // Se repite sin parar.
}
`;

export const NEW_PYTHON = `from machine import Pin
import time

while True:
    # Se repite sin parar.
    time.sleep(1)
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

export function boardProgram(project: Project, boardId: string, language: ProgramLanguage = 'arduino'): BoardProgram {
  const unit = project.code?.find((u) => u.boardComponentId === boardId);
  const hex = unit?.files[HEX_FILE];
  const source = unit?.files[sourceFile({ language })] ?? (language === 'micropython' ? NEW_PYTHON : NEW_SKETCH);
  return { language, sketch: source, hex: hex && hex.trim() !== '' ? hex : null, origin: parseOrigin(unit?.files[META_FILE]), blocks: unit?.files[BLOCKS_FILE] ?? null };
}

/** true si el .hex se compiló de otra versión del sketch que se está viendo. */
export function programIsStale(p: BoardProgram): boolean {
  return p.hex !== null && p.origin?.sketchHash != null && p.origin.sketchHash !== textHash(p.sketch);
}

function unitFor(boardId: string, files: Record<string, string>, language: ProgramLanguage = 'arduino'): CodeUnit {
  return { id: `code-${boardId}`.slice(0, 64), boardComponentId: boardId, language: language === 'arduino' ? 'arduino-cpp' : 'micropython', files };
}

/** Los bloques van con el programa aunque se cambie el código a mano o se cargue otro. */
const keepBlocks = (blocks: string | null | undefined): Record<string, string> => (blocks ? { [BLOCKS_FILE]: blocks } : {});

/** Lo que ejecuta la placa: el .hex compilado o el propio main.py. */
export function executable(p: BoardProgram): string | null {
  return p.language === 'micropython' ? p.sketch : p.hex;
}

export interface ProgramExample {
  readonly name: string;
  readonly sketch: string;
  /** Compilado del mismo sketch, si viene hecho; si no, se compila al ejecutar. */
  readonly hex?: string;
}

export function exampleUnit(boardId: string, example: ProgramExample, language: ProgramLanguage = 'arduino', blocks: string | null = null): CodeUnit {
  const origin: ProgramOrigin = { kind: 'example', name: example.name, sketchHash: textHash(example.sketch) };
  const files: Record<string, string> = { [sourceFile({ language })]: example.sketch, [META_FILE]: JSON.stringify(origin), ...keepBlocks(blocks) };
  if (example.hex !== undefined) files[HEX_FILE] = example.hex;
  return unitFor(boardId, files, language);
}

/**
 * Programa compilado en el navegador. `compiled` es el texto que se compiló; `current`, el que
 * hay ahora en el editor (puede haber cambiado mientras se compilaba).
 */
export function compiledUnit(boardId: string, current: string, compiled: string, hex: string, blocks: string | null = null): CodeUnit {
  const origin: ProgramOrigin = { kind: 'compiled', name: SKETCH_FILE, sketchHash: textHash(compiled) };
  return unitFor(boardId, { [SKETCH_FILE]: current, [HEX_FILE]: hex, [META_FILE]: JSON.stringify(origin), ...keepBlocks(blocks) });
}

/**
 * true si hay que compilar el sketch antes de ejecutar: la placa no tiene programa o el que
 * tiene salió de otra versión del código. Un .hex cargado de un archivo se respeta.
 */
export function needsCompile(p: BoardProgram): boolean {
  return p.language === 'arduino' && (p.hex === null || programIsStale(p));
}

export function hexFileUnit(boardId: string, current: BoardProgram, fileName: string, hex: string): CodeUnit {
  const origin: ProgramOrigin = { kind: 'file', name: fileName, sketchHash: null };
  return unitFor(boardId, { [SKETCH_FILE]: current.sketch, [HEX_FILE]: hex, [META_FILE]: JSON.stringify(origin), ...keepBlocks(current.blocks) });
}

/** El mismo programa con otro código y, si se programa con bloques, con los bloques de los que sale. */
export function sketchUnit(boardId: string, current: BoardProgram, sketch: string, blocks = current.blocks): CodeUnit {
  const files: Record<string, string> = { [sourceFile(current)]: sketch, ...keepBlocks(blocks) };
  if (current.hex !== null) files[HEX_FILE] = current.hex;
  if (current.origin) files[META_FILE] = JSON.stringify(current.origin);
  return unitFor(boardId, files, current.language);
}
