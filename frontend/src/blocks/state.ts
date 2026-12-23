/**
 * Programa hecho con bloques, tal como se guarda en el proyecto (`bloques.json`, junto al
 * sketch de la placa). El dibujo de los bloques usa el formato JSON de Blockly; aquí solo se
 * describe la parte que lee el generador, para no depender de la biblioteca.
 */

export interface BlockState {
  readonly type: string;
  readonly id?: string;
  readonly x?: number;
  readonly y?: number;
  readonly deletable?: boolean;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly inputs?: Readonly<Record<string, BlockLink | undefined>>;
  readonly next?: BlockLink;
  readonly extraState?: unknown;
  readonly disabledReasons?: readonly string[];
  readonly icons?: { readonly comment?: { readonly text?: string } };
}

/** Lo que hay encajado en un hueco: un bloque puesto por el usuario o, si no, el valor de relleno. */
export interface BlockLink {
  readonly block?: BlockState;
  readonly shadow?: BlockState;
}

export interface BlockVariable {
  readonly id: string;
  readonly name: string;
  readonly type?: string;
}

export interface WorkspaceState {
  readonly blocks?: { readonly languageVersion?: number; readonly blocks?: readonly BlockState[] };
  readonly variables?: readonly BlockVariable[];
}

export interface BlocksFile {
  readonly v: 1;
  /** Se está programando con bloques: el sketch lo escriben ellos. */
  readonly active: boolean;
  /** Huella del sketch que generaron; si el sketch ya no coincide, se cambió a mano. */
  readonly hash: string;
  readonly workspace: WorkspaceState;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lee el archivo guardado; null si falta o no se entiende. */
export function parseBlocks(text: string | null | undefined): BlocksFile | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!isObject(v) || v['v'] !== 1 || !isObject(v['workspace'])) return null;
    return { v: 1, active: v['active'] === true, hash: typeof v['hash'] === 'string' ? v['hash'] : '', workspace: v['workspace'] };
  } catch {
    return null;
  }
}

/** Los dos bloques que siempre están: lo que se hace al encender y lo que se repite. */
export const SETUP_BLOCK = 'elab_setup';
export const LOOP_BLOCK = 'elab_loop';

export const EMPTY_WORKSPACE: WorkspaceState = {
  blocks: {
    languageVersion: 0,
    blocks: [
      { type: SETUP_BLOCK, id: 'al-encender', x: 24, y: 24, deletable: false },
      { type: LOOP_BLOCK, id: 'por-siempre', x: 24, y: 170, deletable: false },
    ],
  },
};
