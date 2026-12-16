import { PlcCompileError, compilePlc, emptyPlcProgram, type PlcDiagnostic } from '@elab/plc';
import type { PlcProgram, Project } from '@elab/schema';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { PlcFrame } from '../simulation';

/** Celda de Ladder seleccionada (índices desde 0). */
export interface LadderSelection {
  readonly rung: number;
  readonly row: number;
  readonly col: number;
}

export type PlcRunState =
  | { readonly status: 'stop' }
  | { readonly status: 'loading' }
  | { readonly status: 'run'; readonly frame: PlcFrame | null }
  /** Parado por un fallo del programa: se conserva el último fotograma. */
  | { readonly status: 'fault'; readonly frame: PlcFrame; readonly message: string; readonly element: string | null }
  | { readonly status: 'error'; readonly message: string };

export interface PlcState {
  readonly project: Project;
  readonly plc: PlcProgram;
  /** Sube con cada cambio que hay que guardar. */
  readonly revision: number;
  /** Revisión del programa que está en RUN (para avisar de que cambió). */
  readonly runRevision: number;
  /** Errores de compilación del programa actual, recalculados con cada cambio. */
  readonly diagnostics: readonly PlcDiagnostic[];
  readonly run: PlcRunState;
  /** Mandos del operador activos (pulsadores pulsados e interruptores cerrados), por bit de entrada. */
  readonly operator: ReadonlySet<number>;
  readonly ladderSelection: LadderSelection | null;
  readonly fbdSelection: string | null;

  /** Versiones anteriores y deshechas del programa (deshacer/rehacer). */
  readonly past: readonly PlcProgram[];
  readonly future: readonly PlcProgram[];

  update(fn: (p: PlcProgram) => PlcProgram): void;
  undo(): void;
  redo(): void;
  rename(name: string): void;
  setRun(run: PlcRunState, runRevision?: number): void;
  setOperator(bit: number, on: boolean): void;
  selectCell(sel: LadderSelection | null): void;
  selectBlock(id: string | null): void;
}

export type PlcStore = StoreApi<PlcState>;

const HISTORY_LIMIT = 100;

export function plcDiagnostics(p: PlcProgram): PlcDiagnostic[] {
  try {
    compilePlc(p);
    return [];
  } catch (e) {
    if (e instanceof PlcCompileError) return [...e.diagnostics];
    throw e;
  }
}

export const currentPlcProject = (s: PlcState): Project => ({ ...s.project, plc: s.plc });

export function createPlcStore(project: Project): PlcStore {
  const plc = project.plc ?? emptyPlcProgram();
  return createStore<PlcState>()((set, get) => ({
    project,
    plc,
    revision: 0,
    runRevision: 0,
    diagnostics: plcDiagnostics(plc),
    run: { status: 'stop' },
    operator: new Set(),
    ladderSelection: null,
    fbdSelection: null,
    past: [],
    future: [],
    update(fn) {
      const prev = get().plc;
      const next = fn(prev);
      if (next === prev) return;
      set({ plc: next, past: [...get().past, prev].slice(-HISTORY_LIMIT), future: [], revision: get().revision + 1, diagnostics: plcDiagnostics(next) });
    },
    undo() {
      const past = get().past;
      const prev = past.at(-1);
      if (!prev) return;
      set({ plc: prev, past: past.slice(0, -1), future: [get().plc, ...get().future], revision: get().revision + 1, diagnostics: plcDiagnostics(prev) });
    },
    redo() {
      const [next, ...rest] = get().future;
      if (!next) return;
      set({ plc: next, past: [...get().past, get().plc], future: rest, revision: get().revision + 1, diagnostics: plcDiagnostics(next) });
    },
    rename(name) {
      const trimmed = name.trim().slice(0, 200);
      if (trimmed === '' || trimmed === get().project.name) return;
      set({ project: { ...get().project, name: trimmed }, revision: get().revision + 1 });
    },
    setRun(run, runRevision) {
      set(runRevision === undefined ? { run } : { run, runRevision });
    },
    setOperator(bit, on) {
      const operator = new Set(get().operator);
      if (on) operator.add(bit);
      else operator.delete(bit);
      set({ operator });
    },
    selectCell: (ladderSelection) => set({ ladderSelection }),
    selectBlock: (fbdSelection) => set({ fbdSelection }),
  }));
}
