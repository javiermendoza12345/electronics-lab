import type { Damage } from './damage';
import type { PropertyValue } from '@elab/component-sdk';
import type { AnalogCircuit, AnalogResult, HeatOutcome } from '@elab/analog';
import type { DebugPause, DeviceState, SupplySample } from '@elab/arduino';
import type { DigitalCircuit, DigitalResult, TruthTable } from '@elab/digital';
import type { Diagnostic } from '@elab/netlist';
import type { Circuit, CodeUnit, GridPoint, ImportedBoard, PracticeReport, Project, SimulationConfig, WireEnd } from '@elab/schema';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { registerParts, withLibrary } from '../app/user-parts';
import { endPosition, orthogonalPath } from './circuit/geometry';
import { rebaseHistory } from './circuit/merge';
import { alignItems, expandGroups, groupItems, setWireColor, ungroupItems, type AlignMode, type AlignOptions } from './circuit/arrange';
import { createHistory, push, redo, undo, type History } from './circuit/history';
import {
  EditError,
  addComponent,
  addJunction,
  addLabel,
  addWire,
  deleteItems,
  extractFragment,
  flipItems,
  insertFragment,
  junctionEnd,
  moveItems,
  pasteFragment,
  pruneSelection,
  renameLabel,
  rotateItems,
  setProperty,
  setRef,
  splitWire,
  type EditContext,
} from './circuit/operations';
import type { VariationOutput } from './variation';
import { EMPTY_SELECTION, key, type Selection } from './circuit/selection';

export type Tool = { readonly kind: 'select' } | { readonly kind: 'wire' } | { readonly kind: 'label' } | { readonly kind: 'place'; readonly typeId: string };

/** Destino de un clic al trazar: un terminal o unión, o un punto de un cable existente. */
export type ConnectTarget = { readonly end: WireEnd } | { readonly wireId: string; readonly at: GridPoint };

export interface WireDraft {
  readonly from: WireEnd;
  readonly points: readonly GridPoint[];
  /** Historial previo a partir un cable para empezar el trazo; cancelar lo restaura. */
  readonly restore: History<Circuit> | null;
}

export type SimEngine = 'ngspice' | 'mna';

/** Resultado de la última simulación, ligado a la revisión del circuito que se simuló. */
export interface SimulationOutput {
  readonly engine: SimEngine;
  readonly circuit: AnalogCircuit;
  readonly result: AnalogResult;
  readonly elapsedMs: number;
  readonly spice: string | null;
  /** Simulado con el ngspice nativo de la versión de escritorio. */
  readonly native: boolean;
  /** Equilibrio térmico con el que se simuló; null si no se simuló el efecto del calor. */
  readonly heat: HeatOutcome | null;
  readonly circuitRevision: number;
}

/** Resultado de la última simulación digital: cronograma y, si es combinacional, tabla de verdad. */
export interface DigitalOutput {
  readonly circuit: DigitalCircuit;
  readonly result: DigitalResult;
  readonly table: TruthTable | null;
  readonly tableNote: string | null;
  readonly elapsedMs: number;
  readonly circuitRevision: number;
}

export type SimulationState =
  | { readonly status: 'idle' }
  | { readonly status: 'running'; readonly engine: SimEngine | 'digital'; readonly progress?: { readonly done: number; readonly total: number } }
  | { readonly status: 'error'; readonly message: string; readonly detail?: string | undefined; readonly diagnostics: readonly Diagnostic[] };

/** Estado de la simulación en tiempo real (placas Arduino y mandos). */
export type LiveState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'running'; readonly frame: LiveFrame | null }
  | { readonly status: 'error'; readonly message: string; readonly detail?: string | undefined; readonly diagnostics: readonly Diagnostic[] };

/** Lo que la interfaz necesita de cada fotograma del motor en tiempo real. */
export interface LiveFrame {
  readonly time: number;
  readonly speed: number;
  /** Velocidad pedida (1 = tiempo real) y si la ejecución está en pausa. */
  readonly rate: number;
  readonly paused: boolean;
  /** Dónde ha detenido el depurador un programa. */
  readonly halt: (DebugPause & { readonly componentId: string }) | null;
  readonly pins: Readonly<Record<string, string>>;
  readonly diodeCurrents: Readonly<Record<string, number>>;
  readonly probes: readonly number[];
  /** rpm de cada motor y tensión de cada zumbador, por componentId. */
  readonly indicators: Readonly<Record<string, number>>;
  /** Estado de los periféricos (servos, pantallas, tiras de LED…), por componentId. */
  readonly devices: Readonly<Record<string, DeviceState>>;
  /** Lo que entrega cada alimentación. */
  readonly supplies: readonly SupplySample[];
  readonly circuit: AnalogCircuit;
}

/** Máximo de caracteres que guarda el monitor serie de cada placa. */
export const SERIAL_LOG_LIMIT = 20_000;

export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

export interface EditorState {
  readonly project: Project;
  readonly history: History<Circuit>;
  readonly selection: Selection;
  readonly tool: Tool;
  readonly draft: WireDraft | null;
  readonly clipboard: Circuit | null;
  readonly pasteCount: number;
  readonly viewport: Viewport;
  /** Tamaño en píxeles del lienzo, para encuadrar y hacer zoom desde la barra. */
  readonly viewSize: { readonly width: number; readonly height: number };
  readonly highlightNet: string | null;
  /** Último error de edición, para mostrarlo al usuario. */
  readonly error: string | null;
  /** Aumenta con cada cambio del documento; el autoguardado lo observa. */
  readonly revision: number;
  /** Aumenta solo cuando cambia el circuito; marca los resultados como desactualizados. */
  readonly circuitRevision: number;
  readonly engine: SimEngine;
  readonly simulation: SimulationState;
  readonly output: SimulationOutput | null;
  /** Barrido o Monte Carlo de la última simulación. */
  readonly variationOutput: VariationOutput | null;
  readonly digitalOutput: DigitalOutput | null;
  readonly live: LiveState;
  /** Placa que se está depurando. */
  readonly debugging: string | null;
  /** Líneas con punto de parada en el programa de cada placa (no se guardan con el proyecto). */
  readonly breakpoints: Readonly<Record<string, readonly number[]>>;
  /** Texto recibido por el monitor serie de cada placa. */
  readonly serialLog: Readonly<Record<string, string>>;
  /** Pulsadores mantenidos y posición actual de los potenciómetros durante la ejecución. */
  readonly pressed: ReadonlySet<string>;
  /** Piezas dañadas por una simulación (fallas simuladas), con el instante en que se rompieron. */
  readonly damaged: ReadonlyMap<string, Damage & { readonly at: number }>;
}

export interface EditorActions {
  setTool(tool: Tool): void;
  select(selection: Selection): void;
  selectAll(): void;
  place(typeId: string, at: GridPoint): string | null;
  move(dx: number, dy: number): void;
  rotate(): void;
  flip(): void;
  deleteSelection(): void;
  startWire(target: ConnectTarget): void;
  addDraftPoint(p: GridPoint): void;
  finishWire(target: ConnectTarget): void;
  finishWireAtFreePoint(p: GridPoint): void;
  cancelDraft(): void;
  addLabelAt(target: ConnectTarget): void;
  renameLabel(labelId: string, name: string): string | null;
  setRef(componentId: string, ref: string): string | null;
  setProperty(componentId: string, prop: string, value: PropertyValue): string | null;
  undo(): void;
  redo(): void;
  /** Avanza (positivo) o retrocede (negativo) varios pasos del historial. */
  jumpHistory(steps: number): void;
  align(mode: AlignMode, options?: AlignOptions): void;
  group(): void;
  ungroup(): void;
  /** Color de los cables seleccionados; `null` vuelve al automático. */
  setWireColor(color: string | null): void;
  duplicate(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  renameProject(name: string): void;
  setViewport(viewport: Viewport): void;
  setViewSize(width: number, height: number): void;
  setHighlightNet(net: string | null): void;
  clearError(): void;
  setSimulationConfig(config: SimulationConfig): void;
  /** Cambia los textos del informe de práctica; los vacíos no se guardan. */
  setReport(texts: PracticeReport): void;
  setEngine(engine: SimEngine): void;
  setSimulation(state: SimulationState): void;
  setOutput(output: SimulationOutput): void;
  setVariationOutput(output: VariationOutput): void;
  setDigitalOutput(output: DigitalOutput): void;
  setLive(live: LiveState): void;
  setDebugging(componentId: string | null): void;
  setBreakpoints(componentId: string, lines: readonly number[]): void;
  setPressed(componentId: string, pressed: boolean): void;
  /** Marca piezas como dañadas (las que ya lo estaban conservan su instante). */
  addDamage(list: readonly Damage[]): void;
  /** Cambia una pieza dañada por una nueva, o todas si no se indica. */
  repair(componentId?: string): void;
  appendSerial(componentId: string, text: string): void;
  clearSerial(componentId: string): void;
  /** Sustituye el código de una placa (programa y fuente). */
  setCode(unit: CodeUnit): void;
  /** Añade un circuito ya montado (con el programa de sus placas) en un solo paso del historial. */
  assemble(added: { readonly circuit: Circuit; readonly code: readonly CodeUnit[]; readonly simulation: SimulationConfig }): void;
  /** Vuelve al contenido de otra versión del proyecto (el circuito se puede deshacer). */
  /** Pone o quita la placa importada de KiCad. */
  setBoard(board: ImportedBoard | null): void;
  restore(version: Project): void;
  /** Lleva el proyecto al estado compartido con otra persona, sin tocar lo que se puede deshacer. */
  applyRemote(target: Project): void;
}

export type EditorStore = StoreApi<EditorState & EditorActions>;

/** Proyecto actual con el circuito del historial (lo que se guarda y exporta). */
export const currentProject = (s: EditorState): Project => withLibrary({ ...s.project, circuit: s.history.present });

export function createEditorStore(project: Project, ctx: EditContext): EditorStore {
  // Las piezas propias que trae el proyecto quedan disponibles en el catálogo.
  registerParts(project.library ?? []);
  return createStore<EditorState & EditorActions>()((set, get) => {
    /** Aplica una edición al circuito presente; los errores de edición se muestran, no se lanzan. */
    const edit = (fn: (c: Circuit) => { circuit: Circuit; selection?: Selection; tool?: Tool } | Circuit): boolean => {
      try {
        const s = get();
        const out = fn(s.history.present);
        const result = 'components' in out ? { circuit: out } : out;
        if (result.circuit === s.history.present && !result.selection && !result.tool) return false;
        const history = push(s.history, result.circuit);
        set({
          history,
          selection: pruneSelection(result.circuit, result.selection ?? s.selection),
          ...(result.tool ? { tool: result.tool } : {}),
          error: null,
          revision: history === s.history ? s.revision : s.revision + 1,
          circuitRevision: history === s.history ? s.circuitRevision : s.circuitRevision + 1,
        });
        return true;
      } catch (e) {
        if (e instanceof EditError) {
          set({ error: e.message });
          return false;
        }
        throw e;
      }
    };

    /** Resuelve el destino: si es un punto de un cable, parte el cable con una unión. */
    const resolveTarget = (c: Circuit, target: ConnectTarget): { circuit: Circuit; end: WireEnd } =>
      'end' in target ? { circuit: c, end: target.end } : splitWire(c, ctx, target.wireId, target.at);

    const tryMessage = (fn: () => void): string | null => {
      try {
        fn();
        return null;
      } catch (e) {
        if (e instanceof EditError) return e.message;
        throw e;
      }
    };

    const strictEdit = (fn: (c: Circuit) => Circuit): void => {
      const s = get();
      const circuit = fn(s.history.present); // lanza EditError hacia tryMessage
      if (circuit === s.history.present) return;
      set({ history: push(s.history, circuit), error: null, revision: s.revision + 1, circuitRevision: s.circuitRevision + 1 });
    };

    return {
      project,
      history: createHistory(project.circuit),
      selection: EMPTY_SELECTION,
      tool: { kind: 'select' },
      draft: null,
      clipboard: null,
      pasteCount: 0,
      viewport: { x: 0, y: 0, scale: 1 },
      viewSize: { width: 800, height: 600 },
      highlightNet: null,
      error: null,
      revision: 0,
      circuitRevision: 0,
      engine: 'ngspice',
      simulation: { status: 'idle' },
      output: null,
      variationOutput: null,
      digitalOutput: null,
      live: { status: 'idle' },
      debugging: null,
      breakpoints: {},
      serialLog: {},
      pressed: new Set(),
      damaged: new Map(),

      setTool: (tool) => {
        get().cancelDraft();
        set({ tool });
      },
      select: (selection) => set({ selection: expandGroups(get().history.present, selection) }),
      selectAll: () => {
        const c = get().history.present;
        set({
          selection: new Set([
            ...c.components.map((x) => key('c', x.id)),
            ...c.wires.map((x) => key('w', x.id)),
            ...c.junctions.map((x) => key('j', x.id)),
            ...c.labels.map((x) => key('l', x.id)),
          ]),
        });
      },
      place: (typeId, at) => {
        let id: string | null = null;
        edit((c) => {
          const r = addComponent(c, ctx, typeId, at);
          id = r.id;
          return { circuit: r.circuit, selection: new Set([key('c', r.id)]) };
        });
        return id;
      },
      move: (dx, dy) => {
        edit((c) => moveItems(c, ctx, get().selection, dx, dy));
      },
      rotate: () => {
        edit((c) => rotateItems(c, ctx, get().selection));
      },
      flip: () => {
        edit((c) => flipItems(c, ctx, get().selection));
      },
      deleteSelection: () => {
        edit((c) => ({ circuit: deleteItems(c, get().selection), selection: EMPTY_SELECTION }));
      },

      startWire: (target) => {
        const before = get().history;
        if ('end' in target) {
          set({ draft: { from: target.end, points: [], restore: null }, error: null });
          return;
        }
        let from: WireEnd | null = null;
        edit((c) => {
          const r = resolveTarget(c, target);
          from = r.end;
          return r.circuit;
        });
        if (from) set({ draft: { from, points: [], restore: get().history === before ? null : before } });
      },
      addDraftPoint: (p) => {
        const d = get().draft;
        if (d) set({ draft: { ...d, points: [...d.points, p] } });
      },
      finishWire: (target) => {
        const d = get().draft;
        if (!d) return;
        const ok = edit((c) => {
          const r = resolveTarget(c, target);
          const w = addWire(r.circuit, ctx, d.from, r.end, d.points);
          return { circuit: w.circuit, selection: EMPTY_SELECTION };
        });
        if (ok || get().error === null) set({ draft: null });
      },
      finishWireAtFreePoint: (p) => {
        const d = get().draft;
        if (!d) return;
        edit((c) => {
          const j = addJunction(c, ctx, p);
          const points = d.points.filter((q) => q.x !== p.x || q.y !== p.y);
          return { circuit: addWire(j.circuit, ctx, d.from, junctionEnd(j.id), points).circuit, selection: EMPTY_SELECTION };
        });
        set({ draft: null });
      },
      cancelDraft: () => {
        const d = get().draft;
        if (!d) return;
        if (d.restore) set({ history: d.restore, revision: get().revision + 1, circuitRevision: get().circuitRevision + 1 });
        set({ draft: null });
      },

      addLabelAt: (target) => {
        edit((c) => {
          const r = resolveTarget(c, target);
          const l = addLabel(r.circuit, ctx, r.end);
          return { circuit: l.circuit, selection: new Set([key('l', l.id)]), tool: { kind: 'select' } };
        });
      },
      renameLabel: (labelId, name) => tryMessage(() => strictEdit((c) => renameLabel(c, labelId, name))),
      setRef: (componentId, ref) => tryMessage(() => strictEdit((c) => setRef(c, componentId, ref))),
      setProperty: (componentId, prop, value) => tryMessage(() => strictEdit((c) => setProperty(c, ctx, componentId, prop, value))),

      undo: () => {
        const s = get();
        if (s.draft) return s.cancelDraft();
        const history = undo(s.history);
        if (history !== s.history) {
          set({ history, selection: pruneSelection(history.present, s.selection), revision: s.revision + 1, circuitRevision: s.circuitRevision + 1 });
        }
      },
      redo: () => {
        const s = get();
        const history = redo(s.history);
        if (history !== s.history) {
          set({ history, selection: pruneSelection(history.present, s.selection), revision: s.revision + 1, circuitRevision: s.circuitRevision + 1 });
        }
      },
      jumpHistory: (steps) => {
        const s = get();
        if (s.draft) s.cancelDraft();
        let history = get().history;
        for (let i = 0; i < Math.abs(steps); i++) history = steps < 0 ? undo(history) : redo(history);
        if (history !== s.history) {
          set({ history, selection: pruneSelection(history.present, s.selection), revision: s.revision + 1, circuitRevision: s.circuitRevision + 1 });
        }
      },
      align: (mode, options) => {
        edit((c) => alignItems(c, ctx, get().selection, mode, options));
      },
      group: () => {
        edit((c) => groupItems(c, ctx, get().selection));
      },
      ungroup: () => {
        edit((c) => ungroupItems(c, get().selection));
      },
      setWireColor: (color) => {
        edit((c) => setWireColor(c, get().selection, color));
      },
      duplicate: () => {
        const s = get();
        const fragment = extractFragment(s.history.present, s.selection);
        if (fragment.components.length + fragment.junctions.length === 0) return;
        edit((c) => pasteFragment(c, ctx, fragment, { x: 4, y: 4 }));
      },
      copy: () => {
        const s = get();
        const fragment = extractFragment(s.history.present, s.selection);
        if (fragment.components.length + fragment.junctions.length > 0) set({ clipboard: fragment, pasteCount: 0 });
      },
      cut: () => {
        get().copy();
        get().deleteSelection();
      },
      paste: () => {
        const { clipboard, pasteCount } = get();
        if (!clipboard) return;
        const n = pasteCount + 1;
        if (edit((c) => pasteFragment(c, ctx, clipboard, { x: 4 * n, y: 4 * n }))) set({ pasteCount: n });
      },
      renameProject: (name) => {
        const trimmed = name.trim().slice(0, 200);
        if (trimmed === '' || trimmed === get().project.name) return;
        set({ project: { ...get().project, name: trimmed }, revision: get().revision + 1 });
      },
      setViewport: (viewport) => set({ viewport }),
      setViewSize: (width, height) => set({ viewSize: { width, height } }),
      setHighlightNet: (highlightNet) => set({ highlightNet }),
      clearError: () => set({ error: null }),
      setSimulationConfig: (config) => set({ project: { ...get().project, simulation: config }, revision: get().revision + 1 }),
      setReport: (texts) => {
        const { report: before, ...project } = get().project;
        const report = Object.fromEntries(Object.entries({ ...before, ...texts }).filter(([, text]) => text !== '')) as PracticeReport;
        set({ project: Object.keys(report).length > 0 ? { ...project, report } : project, revision: get().revision + 1 });
      },
      setEngine: (engine) => set({ engine }),
      setSimulation: (simulation) => set({ simulation }),
      setOutput: (output) => set({ output, variationOutput: null, simulation: { status: 'idle' } }),
      setVariationOutput: (variationOutput) => set({ variationOutput, simulation: { status: 'idle' } }),
      addDamage: (list) => {
        if (list.length === 0) return;
        const next = new Map(get().damaged);
        const at = Date.now();
        for (const d of list) if (!next.has(d.componentId)) next.set(d.componentId, { ...d, at });
        set({ damaged: next });
      },
      repair: (componentId) => {
        if (componentId === undefined) set({ damaged: new Map() });
        else if (get().damaged.has(componentId)) {
          const next = new Map(get().damaged);
          next.delete(componentId);
          set({ damaged: next });
        }
      },
      setDigitalOutput: (digitalOutput) => set({ digitalOutput, simulation: { status: 'idle' } }),
      setLive: (live) => set(live.status === 'running' || live.status === 'loading' ? { live } : { live, pressed: new Set(), debugging: null }),
      setDebugging: (debugging) => set({ debugging }),
      setBreakpoints: (componentId, lines) => set({ breakpoints: { ...get().breakpoints, [componentId]: lines } }),
      setPressed: (componentId, pressed) => {
        const next = new Set(get().pressed);
        if (pressed) next.add(componentId);
        else next.delete(componentId);
        set({ pressed: next });
      },
      appendSerial: (componentId, text) => {
        const log = get().serialLog;
        const joined = (log[componentId] ?? '') + text;
        set({ serialLog: { ...log, [componentId]: joined.length > SERIAL_LOG_LIMIT ? joined.slice(joined.length - SERIAL_LOG_LIMIT) : joined } });
      },
      clearSerial: (componentId) => set({ serialLog: { ...get().serialLog, [componentId]: '' } }),
      setCode: (unit) => {
        const p = get().project;
        const others = (p.code ?? []).filter((u) => u.boardComponentId !== unit.boardComponentId);
        set({ project: { ...p, code: [...others, unit] }, revision: get().revision + 1 });
      },
      assemble: (added) => {
        get().cancelDraft();
        const s = get();
        const present = s.history.present;
        const empty = present.components.length === 0;
        const r = insertFragment(present, ctx, added.circuit);
        const code = [...(s.project.code ?? []), ...added.code];
        set({
          // En un circuito que ya tenía piezas se respeta el análisis elegido.
          project: { ...s.project, ...(added.code.length > 0 ? { code } : {}), ...(empty ? { simulation: added.simulation } : {}) },
          history: push(s.history, r.circuit),
          selection: r.selection,
          tool: { kind: 'select' },
          error: null,
          revision: s.revision + 1,
          circuitRevision: s.circuitRevision + 1,
        });
      },
      applyRemote: (target) => {
        const s = get();
        const rebase = (h: History<Circuit>) => rebaseHistory(h, s.history.present, target.circuit, ctx.resolve);
        const history = rebase(s.history);
        const project: Project = { ...s.project, name: target.name, simulation: target.simulation, ...(target.code ? { code: target.code } : {}) };
        if (target.board) project.board = target.board;
        else delete project.board;
        const edited = history !== s.history;
        const same = project.name === s.project.name && project.simulation === s.project.simulation && project.code === s.project.code && project.board === s.project.board;
        if (!edited && same) return;
        // Un cable a medio trazar se cancela si la otra persona borró la pieza de la que sale.
        const draft = s.draft && endPosition(history.present, s.draft.from, ctx.resolve) ? { ...s.draft, restore: s.draft.restore && rebase(s.draft.restore) } : null;
        set({
          project: same ? s.project : project,
          history,
          draft,
          selection: pruneSelection(history.present, s.selection),
          revision: s.revision + 1,
          circuitRevision: edited ? s.circuitRevision + 1 : s.circuitRevision,
        });
      },
      setBoard: (board) => {
        const project = { ...get().project };
        if (board) project.board = board;
        else delete project.board;
        set({ project, revision: get().revision + 1 });
      },
      restore: (version) => {
        registerParts(version.library ?? []);
        get().cancelDraft();
        const s = get();
        const project: Project = { ...s.project, simulation: version.simulation, code: version.code ?? [], ...(version.report ? { report: version.report } : {}) };
        if (version.board) project.board = version.board;
        else delete project.board;
        set({
          project,
          history: push(s.history, version.circuit),
          selection: EMPTY_SELECTION,
          error: null,
          revision: s.revision + 1,
          circuitRevision: s.circuitRevision + 1,
        });
      },
    };
  });
}

/** Vértices definitivos de un trazo: el recorrido ortogonal sin sus extremos. */
export function draftPath(start: GridPoint, points: readonly GridPoint[], cursor: GridPoint): GridPoint[] {
  return orthogonalPath([start, ...points, cursor]);
}

/** Encuadre que muestra todo el circuito con margen; centra el origen si está vacío. */
export function fitViewport(circuit: Circuit, size: { width: number; height: number }, gridPx: number, resolveBounds: (c: Circuit) => { x: number; y: number; width: number; height: number } | null): Viewport {
  const b = resolveBounds(circuit);
  if (!b) return { x: size.width / 2, y: size.height / 2, scale: 1.5 };
  const margin = 4;
  const w = (b.width + 2 * margin) * gridPx;
  const h = (b.height + 2 * margin) * gridPx;
  const scale = Math.min(4, Math.max(0.25, Math.min(size.width / w, size.height / h)));
  const cx = (b.x + b.width / 2) * gridPx;
  const cy = (b.y + b.height / 2) * gridPx;
  return { scale, x: size.width / 2 - cx * scale, y: size.height / 2 - cy * scale };
}
