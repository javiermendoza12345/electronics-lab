import type { CompileResult } from '@elab/arduino/compiler';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { arduinoCompiler } from '../app/engines';
import type { CompilerStage } from '../simulation';
import { boardOf } from './boards';
import type { EditorStore } from './editor-store';
import { boardProgram, compiledUnit, textHash } from './programs';
import { t } from '../app/i18n';

/** Estado de la última compilación de cada placa. */
export type BoardCompile =
  | { readonly status: 'compiling'; readonly stage: CompilerStage }
  | { readonly status: 'done'; readonly sketchHash: string; readonly result: CompileResult; readonly ms: number }
  | { readonly status: 'failed'; readonly message: string };

interface CompileState {
  readonly boards: Readonly<Record<string, BoardCompile>>;
}

export const compileStore = createStore<CompileState>()(() => ({ boards: {} }));

function setBoard(boardId: string, value: BoardCompile) {
  compileStore.setState((s) => ({ boards: { ...s.boards, [boardId]: value } }));
}

export function useBoardCompile(boardId: string): BoardCompile | undefined {
  return useStore(compileStore, (s) => s.boards[boardId]);
}

/**
 * Compila el sketch de una placa. Devuelve el resultado (o null si falló el propio
 * compilador, p. ej. sin conexión la primera vez).
 */
async function compile(store: EditorStore, boardId: string, debug: boolean): Promise<{ readonly sketch: string; readonly result: CompileResult } | null> {
  const target = boardOf(store.getState(), boardId)?.mcu === 'attiny85' ? 'attiny85' : 'atmega328p';
  const sketch = boardProgram(store.getState().project, boardId).sketch;
  setBoard(boardId, { status: 'compiling', stage: 'download' });
  try {
    const { result, ms } = await arduinoCompiler().compile({ source: sketch, target, debug }, (stage) => setBoard(boardId, { status: 'compiling', stage }));
    setBoard(boardId, { status: 'done', sketchHash: textHash(sketch), result, ms });
    return { sketch, result };
  } catch (e) {
    setBoard(boardId, { status: 'failed', message: e instanceof Error ? e.message : String(e) });
    return null;
  }
}

/** Compila el sketch de una placa y, si compila, carga el programa en ella. */
export async function compileBoard(store: EditorStore, boardId: string): Promise<CompileResult | null> {
  const done = await compile(store, boardId, false);
  if (done?.result.ok) {
    const now = boardProgram(store.getState().project, boardId);
    store.getState().setCode(compiledUnit(boardId, now.sketch, done.sketch, done.result.hex, now.blocks));
  }
  return done?.result ?? null;
}

/** Compila para depurar. El programa guardado en la placa no cambia: este solo vale para esa ejecución. */
export async function compileForDebug(store: EditorStore, boardId: string): Promise<CompileResult | null> {
  return (await compile(store, boardId, true))?.result ?? null;
}

export const STAGE_LABEL: Readonly<Record<CompilerStage, string>> = {
  download: t('Preparando el compilador…'),
  compile: t('Compilando…'),
  assemble: t('Ensamblando…'),
  link: t('Enlazando…'),
  hex: t('Generando el .hex…'),
};
