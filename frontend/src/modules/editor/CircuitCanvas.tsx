import type { ComponentDefinition, SymbolShape } from '@elab/component-sdk';
import { formatEngineering } from '@elab/component-sdk';
import { pinKey } from '@elab/netlist';
import type { Circuit, ComponentInstance, GridPoint } from '@elab/schema';
import type Konva from 'konva';
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Circle, Group, Layer, Line, Path, Rect, Shape, Stage, Text } from 'react-konva';
import { BOARD_LEDS, KEYPAD_KEYS, KEYPAD_KEY_SIZE, keypadKeyAt, keypadKeyCenter } from '@elab/catalog';
import { editContext, resolveType } from '../../app/catalog';
import { useTheme, type Theme } from '../../app/theme';
import { useIsActiveTab } from '../../app/active-tab';
import { useViewMode } from '../../app/view-mode';
import { MOMENTARY, TOGGLES } from '../../stores/installation';
import type { ArtLive } from './realistic/art-kit';
import { terminalColor } from './realistic/terminal';
import { hasRealisticArt, RealisticArt, withArtBounds } from './realistic/RealisticArt';
import { TuneControls, type TuneSpec } from './TuneControls';
import type { Connectivity } from '../../stores/circuit/connectivity';
import { deselectWithGroup } from '../../stores/circuit/arrange';
import { roundedPath } from '../../stores/circuit/wire-style';
import {
  boundsOf,
  circuitBounds,
  componentBounds,
  endPosition,
  localBounds,
  rectContains,
  rectContainsPoint,
  rectFromCorners,
  rectsOverlap,
  snap,
  toLocal,
  toWorld,
  wirePath,
  type Point,
  type Rect as GridRect,
} from '../../stores/circuit/geometry';
import { junctionEnd, moveItems, pinEnd } from '../../stores/circuit/operations';
import { key, toggle, type ItemKey, type Selection } from '../../stores/circuit/selection';
import { ledBrightness } from '../../stores/simulation';
import { draftPath, fitViewport, type ConnectTarget, type EditorStore, type Viewport } from '../../stores/editor-store';
import { useEditor, useEditorStore } from './editor-context';
import { pinchViewport, wheelAction, type TouchPair } from './touch-gestures';
import { nextRegion, viewRect } from './visible-region';
import { sameData } from '../../stores/circuit/same-data';
import { t } from '../../app/i18n';
import type { Damage } from '../../stores/damage';

/** Píxeles por unidad de rejilla con zoom 1. */
export const GRID_PX = 10;
export const MIN_SCALE = 0.25;
export const MAX_SCALE = 6;
export const LIBRARY_MIME = 'application/x-elab-component';

interface CanvasColors {
  readonly ink: string;
  readonly selected: string;
  readonly wire: string;
  readonly highlight: string;
  readonly unknown: string;
  readonly pinFree: string;
  readonly grid: string;
  readonly band: string;
  /** Relleno de lo que debe tapar la rejilla: pines libres, uniones simples. */
  readonly paper: string;
  readonly value: string;
  readonly labelFill: string;
  readonly labelSelectedFill: string;
  readonly labelStroke: string;
  readonly holeFill: string;
  readonly holeStroke: string;
  readonly readingFill: string;
  readonly readingStroke: string;
  readonly readingText: string;
}

/** Colores del lienzo para cada tema. Konva dibuja en <canvas>: no ve las variables CSS. */
const PALETTES: Readonly<Record<Theme, CanvasColors>> = {
  light: {
    ink: '#1e293b',
    selected: '#2563eb',
    wire: '#047857',
    highlight: '#f59e0b',
    unknown: '#dc2626',
    pinFree: '#dc2626',
    grid: '#cbd5e1',
    band: '#3b82f6',
    paper: '#ffffff',
    value: '#475569',
    labelFill: '#f1f5f9',
    labelSelectedFill: '#dbeafe',
    labelStroke: '#64748b',
    holeFill: '#e2e8f0',
    holeStroke: '#94a3b8',
    readingFill: '#fef3c7',
    readingStroke: '#d97706',
    readingText: '#78350f',
  },
  dark: {
    ink: '#e2e8f0',
    selected: '#60a5fa',
    wire: '#34d399',
    highlight: '#fbbf24',
    unknown: '#f87171',
    pinFree: '#f87171',
    grid: '#334155',
    band: '#60a5fa',
    paper: '#0f172a',
    value: '#94a3b8',
    labelFill: '#1e293b',
    labelSelectedFill: '#1e3a8a',
    labelStroke: '#64748b',
    holeFill: '#1e293b',
    holeStroke: '#475569',
    readingFill: '#422006',
    readingStroke: '#f59e0b',
    readingText: '#fde68a',
  },
};

const CanvasColorsContext = createContext<CanvasColors>(PALETTES.light);

/** Relleno de una unión: llena si es una derivación o está seleccionada. */
function junctionFill(colors: CanvasColors, degree: number, selected: boolean, highlighted: boolean): string {
  if (selected) return colors.selected;
  if (degree < 3) return colors.paper;
  return highlighted ? colors.highlight : colors.wire;
}

/** Relleno de un pin según su estado, de mayor a menor prioridad. */
function pinFill(colors: CanvasColors, state: { readonly hl: boolean; readonly hover: boolean; readonly many: boolean; readonly connected: boolean }): string {
  if (state.hl) return colors.highlight;
  if (state.hover) return colors.selected;
  if (state.many) return colors.wire;
  return state.connected ? colors.ink : colors.paper;
}
const useColors = (): CanvasColors => useContext(CanvasColorsContext);
/** Vista realista activa: las piezas con dibujo propio no usan su símbolo. */
const RealisticContext = createContext(false);
const NO_ART_LIVE: ReadonlyMap<string, ArtLive> = new Map();
const ArtLiveContext = createContext(NO_ART_LIVE);

/** Elemento bajo el cursor, identificado por el `name` del nodo Konva. */
type Target =
  | { readonly kind: 'pin'; readonly componentId: string; readonly pinId: string }
  | { readonly kind: 'c' | 'w' | 'j' | 'l'; readonly id: string }
  | { readonly kind: 'empty' };

function parseTarget(node: Konva.Node | null): Target {
  for (let n = node; n; n = n.getParent()) {
    const name = n.name();
    if (!name) continue;
    if (name.startsWith('p:')) {
      const [, componentId, pinId] = name.split(':');
      if (componentId && pinId) return { kind: 'pin', componentId, pinId };
    }
    const kind = name.slice(0, 1);
    if (name[1] === ':' && (kind === 'c' || kind === 'w' || kind === 'j' || kind === 'l')) return { kind, id: name.slice(2) };
  }
  return { kind: 'empty' };
}

type Gesture =
  | { readonly type: 'press'; readonly componentId: string }
  | { readonly type: 'drag'; readonly origin: Point; readonly item: ItemKey }
  | { readonly type: 'band'; readonly origin: Point; readonly additive: boolean }
  | { readonly type: 'pan'; readonly pointer: Point; readonly view: Viewport }
  /** Dos dedos sobre una pantalla táctil: zoom y desplazamiento a la vez. */
  | { readonly type: 'pinch'; readonly start: TouchPair; readonly view: Viewport };

/** Lo que el gesto necesita del evento de ratón o táctil que lo empieza. */
interface PressEvent {
  readonly button: number;
  readonly shiftKey: boolean;
  preventDefault(): void;
}

export interface CanvasProps {
  readonly connectivity: Connectivity;
  readonly highlightPins: ReadonlySet<string>;
  /** Lecturas de instrumentos (por id de componente) del último punto de operación. */
  readonly readings?: ReadonlyMap<string, string>;
  /** Estado eléctrico que se pinta encima del esquema (LED encendidos, pulsadores pulsados). */
  readonly live?: LiveOverlayState;
  /**
   * Con una simulación en tiempo real en marcha: un clic sobre un pulsador lo pulsa
   * mientras se mantiene el botón del ratón, en vez de seleccionarlo.
   */
  readonly onPress?: (componentId: string, down: boolean) => void;
  /** En el análisis digital: un clic sobre una entrada lógica cambia su valor, en vez de seleccionarla. */
  readonly onToggle?: (componentId: string) => void;
  /** Lo que cada pieza realista dibuja sobre sí misma (segmentos encendidos, relé activado…). */
  readonly artLive?: ReadonlyMap<string, ArtLive>;
  /** Recibe el escenario de Konva (para guardar el lienzo como imagen). */
  readonly onStage?: (stage: Konva.Stage | null) => void;
  /** Lecturas de la sonda al pasar el ratón por un cable (tensión de la red, corrientes). */
  readonly probe?: (wireId: string) => readonly string[] | null;
  /** Piezas con un aviso didáctico tras simular (se quemaría, está al revés…). */
  readonly warnings?: ReadonlyMap<string, 'danger' | 'warning'>;
  /** Mandos sobre el lienzo (sintonía, volumen, interruptores): cambia el valor de la pieza. */
  readonly onTune?: (componentId: string, prop: TuneSpec['prop'], value: number | boolean) => void;
  /** Valores momentáneos de esos mandos durante una simulación en tiempo real. */
  readonly tuneOverrides?: ReadonlyMap<string, number | boolean>;
  /** Doble clic sobre una pieza (para abrir sus propiedades). */
  readonly onOpenItem?: () => void;
  /** Mandos en la esquina inferior izquierda, junto a las coordenadas. */
  readonly corner?: ReactNode;
}

export interface LiveOverlayState {
  /** Corriente directa de cada LED (por id de componente), en amperios. */
  readonly ledCurrents: ReadonlyMap<string, number>;
  /** Placas cuyo LED «L» está encendido. */
  readonly litBoards: ReadonlySet<string>;
  readonly pressed: ReadonlySet<string>;
  /** Sondas lógicas a 1 tras la simulación digital. */
  readonly litProbes: ReadonlySet<string>;
}

const NO_READINGS: ReadonlyMap<string, string> = new Map();
const NO_WARNINGS: ReadonlyMap<string, 'danger' | 'warning'> = new Map();
const NO_OVERRIDES: ReadonlyMap<string, number | boolean> = new Map();
const realisticResolve = (typeId: string): ComponentDefinition | undefined => {
  const def = resolveType(typeId);
  return def ? withArtBounds(def) : undefined;
};
const PUSHBUTTON = 'electromechanical.pushbutton';
const KEYPAD = 'electromechanical.keypad-4x4';
const LOGIC_INPUT = 'logic.input';

/** Lo que se pulsa al tocar una pieza en un punto: el pulsador entero o una tecla del teclado. */
function pressableAt(inst: ComponentInstance, at: Point): string | null {
  if (inst.typeId === PUSHBUTTON || MOMENTARY.has(inst.typeId)) return inst.id;
  const key = inst.typeId === KEYPAD ? keypadKeyAt(toLocal(inst, at)) : null;
  return key === null ? null : `${inst.id}:${key}`;
}

export function CircuitCanvas({ connectivity, highlightPins, readings = NO_READINGS, live, onPress, onToggle, artLive = NO_ART_LIVE, onStage, probe, warnings = NO_WARNINGS, onTune, tuneOverrides = NO_OVERRIDES, onOpenItem, corner }: CanvasProps) {
  const COLORS = PALETTES[useTheme()];
  const viewMode = useViewMode();
  const store = useEditorStore();
  const circuit = useEditor((s) => s.history.present);
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const draft = useEditor((s) => s.draft);
  const viewport = useEditor((s) => s.viewport);
  const highlightNet = useEditor((s) => s.highlightNet);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  useEffect(() => {
    onStage?.(stageRef.current);
    return () => onStage?.(null);
  }, [onStage]);
  const gesture = useRef<Gesture | null>(null);
  const spaceDown = useRef(false);
  const fitted = useRef(false);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [cursor, setCursor] = useState<Point | null>(null);
  const [dragDelta, setDragDelta] = useState<GridPoint | null>(null);
  const [band, setBand] = useState<GridRect | null>(null);
  const [hoverPin, setHoverPin] = useState<string | null>(null);
  const [hoverWire, setHoverWire] = useState<string | null>(null);
  const activeTab = useIsActiveTab();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      // Pestaña oculta (display: none): se conserva el último tamaño.
      if (!entry || entry.contentRect.width === 0 || entry.contentRect.height === 0) return;
      const width = Math.max(1, entry.contentRect.width);
      const height = Math.max(1, entry.contentRect.height);
      setSize({ width, height });
      const st = store.getState();
      const fit = (size: { width: number; height: number }) => fitViewport(st.history.present, size, GRID_PX, (c) => circuitBounds(c, resolveType));
      // Si el circuito estaba encuadrado, lo sigue estando al abrir, cerrar o ajustar un panel.
      const wasFitted = st.history.present.components.length > 0 && sameView(st.viewport, fit(st.viewSize));
      st.setViewSize(width, height);
      if (!fitted.current || wasFitted) {
        // Encuadre inicial en cuanto se conoce el tamaño real del lienzo.
        fitted.current = true;
        st.setViewport(fit({ width, height }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [store]);

  useEffect(() => {
    if (!activeTab) return;
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping(e.target)) spaceDown.current = true;
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [activeTab]);

  /** Circuito mostrado: durante un arrastre se previsualiza el movimiento sin tocar el historial. */
  const shown = useMemo(
    () => (dragDelta ? moveItems(circuit, editContext, selection, dragDelta.x, dragDelta.y) : circuit),
    [circuit, selection, dragDelta],
  );

  // Fuera de esta zona las piezas existen pero no se dibujan.
  const visible = viewRect(viewport, size, GRID_PX);
  const [region, setRegion] = useState(() => nextRegion(null, visible));
  const wanted = nextRegion(region, visible);
  if (wanted !== region) setRegion(wanted);

  const { moving, move } = useViewMotion(store);

  const gridPointer = useCallback((): Point | null => {
    const p = stageRef.current?.getRelativePointerPosition();
    return p ? { x: p.x / GRID_PX, y: p.y / GRID_PX } : null;
  }, []);

  const connectTarget = (t: Target, at: Point): ConnectTarget | null => {
    if (t.kind === 'pin') return { end: pinEnd(t.componentId, t.pinId) };
    if (t.kind === 'j') return { end: junctionEnd(t.id) };
    if (t.kind === 'w') return { wireId: t.id, at: snap(at) };
    return null;
  };

  /** Pulsa un pulsador o una tecla (tiempo real) o cambia una entrada lógica (digital); true si lo hizo. */
  const pressComponent = (circuit: Circuit, id: string, at: Point): boolean => {
    const inst = circuit.components.find((c) => c.id === id);
    if (onPress && inst && TOGGLES[inst.typeId] !== undefined) {
      // Se queda como se deje: no hay que soltarlo al levantar el dedo.
      const closed = artLive.get(id)?.device?.closed;
      if (closed !== undefined) onPress(id, !closed);
      return true;
    }
    const control = onPress && inst ? pressableAt(inst, at) : null;
    if (onPress && control !== null) {
      onPress(control, true);
      gesture.current = { type: 'press', componentId: control };
      return true;
    }
    if (onToggle && inst?.typeId === LOGIC_INPUT) {
      onToggle(inst.id);
      return true;
    }
    return false;
  };

  const onMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => pointerDown(e.evt, e.target, false);

  /**
   * Empieza un gesto con el ratón o con un dedo. Con el dedo, arrastrar sobre una zona
   * vacía desplaza el lienzo (como en cualquier tableta) en vez de dibujar un recuadro.
   */
  const pointerDown = (evt: PressEvent, node: Konva.Node, touch: boolean) => {
    const p = gridPointer();
    const stage = stageRef.current;
    if (!p || !stage) return;
    const s = store.getState();
    const button = evt.button;
    if (button === 1 || (button === 2 && !s.draft) || (button === 0 && spaceDown.current)) {
      evt.preventDefault();
      gesture.current = panGesture(stage, s.viewport);
      return;
    }
    if (button !== 0) return;
    const target = parseTarget(node);
    if (target.kind === 'c' && s.tool.kind === 'select' && !s.draft && !evt.shiftKey && pressComponent(s.history.present, target.id, p)) return;
    // Un pin siempre lo consume applyTool (empieza o termina un cable).
    if (applyTool(s, target, p, evt.shiftKey) || target.kind === 'pin') return;

    if (target.kind === 'empty') {
      if (!evt.shiftKey) s.select(new Set());
      gesture.current = touch ? panGesture(stage, s.viewport) : { type: 'band', origin: p, additive: evt.shiftKey };
      return;
    }
    selectItem(s, target, p, evt.shiftKey);
  };

  /** Clic sobre un elemento: con Mayús alterna la selección; sin ella, selecciona y empieza a arrastrar. */
  const selectItem = (s: ReturnType<typeof store.getState>, target: Exclude<Target, { kind: 'pin' | 'empty' }>, p: Point, shift: boolean) => {
    const item = key(target.kind, target.id);
    if (shift) {
      s.select(s.selection.has(item) ? deselectWithGroup(s.history.present, s.selection, item) : toggle(s.selection, item));
      return;
    }
    if (!s.selection.has(item)) s.select(new Set([item]));
    if (target.kind !== 'l') gesture.current = { type: 'drag', origin: p, item };
  };

  const panGesture = (stage: Konva.Stage, view: Viewport): Gesture => ({
    type: 'pan',
    pointer: stage.getPointerPosition() ?? { x: 0, y: 0 },
    view,
  });

  /**
   * La herramienta activa consume el clic: colocar una pieza, seguir o empezar un cable,
   * poner una etiqueta. Devuelve false si el clic queda para seleccionar o arrastrar.
   */
  const applyTool = (s: ReturnType<typeof store.getState>, target: Target, p: Point, shift: boolean): boolean => {
    const at = snap(p);
    if (s.tool.kind === 'place') {
      s.place(s.tool.typeId, at);
      if (!shift) s.setTool({ kind: 'select' });
      return true;
    }
    const ct = connectTarget(target, p);
    if (s.draft) {
      if (ct) s.finishWire(ct);
      else s.addDraftPoint(at);
      return true;
    }
    if (s.tool.kind === 'label') {
      if (ct) s.addLabelAt(ct);
      return true;
    }
    if (s.tool.kind === 'wire' || target.kind === 'pin') {
      if (ct) s.startWire(ct);
      return true;
    }
    return false;
  };

  const onMouseMove = () => {
    const p = gridPointer();
    if (!p) return;
    setCursor(p);
    const g = gesture.current;
    if (!g) return;
    if (g.type === 'press' || g.type === 'pinch') return;
    if (g.type === 'drag') {
      const d = { x: Math.round(p.x - g.origin.x), y: Math.round(p.y - g.origin.y) };
      setDragDelta(d.x === 0 && d.y === 0 ? null : d);
    } else if (g.type === 'band') {
      setBand(rectFromCorners(g.origin, p));
    } else {
      const ptr = stageRef.current?.getPointerPosition();
      if (ptr) move({ ...g.view, x: g.view.x + ptr.x - g.pointer.x, y: g.view.y + ptr.y - g.pointer.y });
    }
  };

  const onMouseUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.type === 'press') {
      onPress?.(g.componentId, false);
      return;
    }
    if (g.type === 'pinch') return;
    const s = store.getState();
    if (g.type === 'drag' && dragDelta) {
      s.move(dragDelta.x, dragDelta.y);
    } else if (g.type === 'drag' && s.selection.size > 1) {
      // Clic sin arrastre sobre un elemento de un grupo: queda seleccionado solo él.
      s.select(new Set([g.item]));
    } else if (g.type === 'band' && band && (band.width > 0.5 || band.height > 0.5)) {
      const inside = itemsInRect(s.history.present, band);
      s.select(g.additive ? new Set([...s.selection, ...inside]) : inside);
    }
    setDragDelta(null);
    setBand(null);
  };

  const onDblClick = (e: Konva.KonvaEventObject<Event>) => {
    const p = gridPointer();
    const s = store.getState();
    if (!p) return;
    if (!s.draft) {
      // Con una simulación en marcha los clics son para los mandos del circuito.
      const target = parseTarget(e.target);
      if (s.tool.kind === 'select' && !onPress && !onToggle && target.kind === 'c' && s.selection.size === 1 && s.selection.has(key('c', target.id))) onOpenItem?.();
      return;
    }
    // Konva da doble clic con dos clics rápidos aunque caigan en sitios distintos (dos
    // codos seguidos): solo se cierra si los dos clics pusieron el mismo vértice.
    const at = snap(p);
    const same = (q: GridPoint | undefined) => q !== undefined && q.x === at.x && q.y === at.y;
    if (!same(s.draft.points.at(-1)) || !same(s.draft.points.at(-2))) return;
    s.finishWireAtFreePoint(at);
  };

  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    const ptr = stage?.getPointerPosition();
    if (!stage || !ptr) return;
    const v = store.getState().viewport;
    const action = wheelAction(e.evt);
    if (action.type === 'zoom') move(zoomAround(v, ptr, clampScale(v.scale * action.factor)));
    else move({ ...v, x: v.x + action.dx, y: v.y + action.dy });
  };

  /** Posición de los dos primeros dedos, relativa al lienzo. */
  const touchPair = (evt: TouchEvent): TouchPair | null => {
    const [t1, t2] = [evt.touches[0], evt.touches[1]];
    const rect = stageRef.current?.container().getBoundingClientRect();
    if (!t1 || !t2 || !rect) return null;
    return [
      { x: t1.clientX - rect.left, y: t1.clientY - rect.top },
      { x: t2.clientX - rect.left, y: t2.clientY - rect.top },
    ];
  };

  /** Deja a medias lo que hacía el primer dedo (sin mover ni seleccionar nada). */
  const abortGesture = () => {
    const g = gesture.current;
    if (g?.type === 'press') onPress?.(g.componentId, false);
    gesture.current = null;
    setDragDelta(null);
    setBand(null);
  };

  const onTouchStart = (e: Konva.KonvaEventObject<TouchEvent>) => {
    // Sin esto el navegador repite el toque como clics de ratón y el gesto se haría dos veces.
    if (e.evt.cancelable) e.evt.preventDefault();
    const pair = touchPair(e.evt);
    if (pair) {
      abortGesture();
      gesture.current = { type: 'pinch', start: pair, view: store.getState().viewport };
      return;
    }
    if (e.evt.touches.length !== 1) return;
    setCursor(gridPointer());
    pointerDown({ button: 0, shiftKey: false, preventDefault: () => undefined }, e.target, true);
  };

  const onTouchMove = (e: Konva.KonvaEventObject<TouchEvent>) => {
    if (e.evt.cancelable) e.evt.preventDefault();
    const g = gesture.current;
    if (g?.type === 'pinch') {
      const pair = touchPair(e.evt);
      if (pair) move(pinchViewport(g.view, g.start, pair, clampScale));
      return;
    }
    onMouseMove();
  };

  const onTouchEnd = (e: Konva.KonvaEventObject<TouchEvent>) => {
    if (e.evt.cancelable) e.evt.preventDefault();
    if (e.evt.touches.length > 0) return;
    setCursor(null);
    if (gesture.current?.type === 'pinch') gesture.current = null;
    else onMouseUp();
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const typeId = e.dataTransfer.getData(LIBRARY_MIME);
    const stage = stageRef.current;
    if (!typeId || !stage) return;
    e.preventDefault();
    stage.setPointersPositions(e.nativeEvent);
    const p = gridPointer();
    if (p) store.getState().place(typeId, snap(p));
  };

  const cursorGrid = cursor ? snap(cursor) : null;
  const draftStart = draft ? endPosition(circuit, draft.from, resolveType) : undefined;
  const ghost = tool.kind === 'place' && cursorGrid ? resolveType(tool.typeId) : undefined;
  const crosshair = tool.kind !== 'select' || draft !== null;

  return (
    <div
      ref={containerRef}
      // touch-none: los dedos mueven el circuito, no la página (ni la amplían).
      className="relative h-full w-full touch-none overflow-hidden bg-surface"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(LIBRARY_MIME)) e.preventDefault();
      }}
      onDrop={onDrop}
      onContextMenu={(e) => e.preventDefault()}
      data-testid={activeTab ? 'circuit-canvas' : undefined}
    >
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={viewport.x}
        y={viewport.y}
        scaleX={viewport.scale}
        scaleY={viewport.scale}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={() => {
          setCursor(null);
          if (gesture.current?.type === 'press') onMouseUp();
        }}
        onDblClick={onDblClick}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => {
          setCursor(null);
          abortGesture();
        }}
        onDblTap={onDblClick}
        onWheel={onWheel}
        onContextMenu={() => store.getState().cancelDraft()}
        style={{ cursor: crosshair ? 'crosshair' : 'default' }}
      >
        <CanvasColorsContext.Provider value={COLORS}>
        <RealisticContext.Provider value={viewMode === 'realistic'}>
        <ArtLiveContext.Provider value={artLive}>
        <Layer name="grid" listening={false}>
          <GridDots viewport={viewport} width={size.width} height={size.height} />
        </Layer>
        <Layer>
          <CircuitLayer
            circuit={shown}
            region={wanted}
            // En tiempo real el dibujo cambia en cada fotograma: una foto no ahorraría nada.
            frozen={moving && !live}
            selection={selection}
            connectivity={connectivity}
            highlightNet={highlightNet}
            highlightPins={highlightPins}
            hoverPin={hoverPin}
            onHoverPin={setHoverPin}
            onHoverWire={setHoverWire}
            readings={readings}
            warnings={warnings}
          />
        </Layer>
        {onTune && tool.kind === 'select' && !draft && !dragDelta ? (
          <Layer name="tune">
            <TuneControls
              circuit={shown}
              resolve={viewMode === 'realistic' ? realisticResolve : resolveType}
              gridPx={GRID_PX}
              colors={{ ink: COLORS.ink, accent: COLORS.selected, fill: COLORS.paper, text: COLORS.value }}
              overrides={tuneOverrides}
              onTune={onTune}
            />
          </Layer>
        ) : null}
        <DamageLayer circuit={shown} />
        {live ? (
          <Layer listening={false}>
            <LiveOverlay circuit={shown} live={live} />
          </Layer>
        ) : null}
        <Layer listening={false}>
          {draft && draftStart && cursorGrid ? (
            <Line points={toPx(draftPath(draftStart, draft.points, cursorGrid))} stroke={COLORS.selected} strokeWidth={2} dash={[6, 4]} />
          ) : null}
          {band ? (
            <Rect
              x={band.x * GRID_PX}
              y={band.y * GRID_PX}
              width={band.width * GRID_PX}
              height={band.height * GRID_PX}
              stroke={COLORS.band}
              strokeWidth={1}
              dash={[4, 3]}
              fill="rgba(59,130,246,0.08)"
            />
          ) : null}
          {ghost && cursorGrid ? (
            <Group opacity={0.45}>
              <ComponentSymbol
                inst={{ id: 'ghost', typeId: ghost.typeId, typeVersion: ghost.version, ref: '', position: cursorGrid, rotation: 0, flipped: false, props: {} }}
                def={ghost}
                color={COLORS.selected}
              />
            </Group>
          ) : null}
        </Layer>
        </ArtLiveContext.Provider>
        </RealisticContext.Provider>
        </CanvasColorsContext.Provider>
      </Stage>
      <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-2">
        {corner ? <div className="pointer-events-auto">{corner}</div> : null}
        <StatusOverlay cursor={cursorGrid} scale={viewport.scale} />
      </div>
      {probe && hoverWire && cursor && !draft ? <ProbeTip lines={probe(hoverWire)} x={cursor.x * GRID_PX * viewport.scale + viewport.x} y={cursor.y * GRID_PX * viewport.scale + viewport.y} /> : null}
    </div>
  );
}

/** Sonda junto al puntero: lo que mediría un polímetro en ese cable. */
function ProbeTip({ lines, x, y }: { readonly lines: readonly string[] | null; readonly x: number; readonly y: number }) {
  if (!lines || lines.length === 0) return null;
  return (
    <div role="status" data-wire-probe className="animate-fade-in pointer-events-none absolute z-20 rounded-md border border-slate-300 bg-surface/95 px-2 py-1 font-mono text-[11px] leading-4 text-slate-700 shadow-panel" style={{ left: x + 14, top: y + 14 }}>
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

function StatusOverlay({ cursor, scale }: { readonly cursor: GridPoint | null; readonly scale: number }) {
  return (
    <div className="rounded-md border border-slate-200 bg-surface/90 px-2 py-0.5 font-mono text-[11px] text-slate-600 shadow-panel backdrop-blur">
      {cursor ? `x ${cursor.x}  y ${cursor.y}` : '—'} · {Math.round(scale * 100)} %
    </div>
  );
}

const sameView = (a: Viewport, b: Viewport): boolean => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.scale - b.scale) < 1e-3;

export function isTyping(target: EventTarget | null): boolean {
  let el = target as HTMLElement | null;
  // Los eventos que salen de un shadow root (el editor de código) apuntan a su anfitrión.
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export const clampScale = (s: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

/** Zoom manteniendo fijo el punto de pantalla `ptr`. */
export function zoomAround(v: Viewport, ptr: Point, scale: number): Viewport {
  const world = { x: (ptr.x - v.x) / v.scale, y: (ptr.y - v.y) / v.scale };
  return { scale, x: ptr.x - world.x * scale, y: ptr.y - world.y * scale };
}

/** Amplía o reduce sobre el centro del lienzo (botones, teclado y paleta). */
export function zoomBy(store: EditorStore, factor: number): void {
  const { viewport, viewSize, setViewport } = store.getState();
  setViewport(zoomAround(viewport, { x: viewSize.width / 2, y: viewSize.height / 2 }, clampScale(viewport.scale * factor)));
}

/** Lo que amplía cada pulsación de Acercar; Alejar es su inverso. */
export const ZOOM_STEP = 1.25;

const toPx = (pts: readonly Point[]): number[] => pts.flatMap((p) => [p.x * GRID_PX, p.y * GRID_PX]);

/** Tono más oscuro de un color #rrggbb, para el borde del aislante de un cable. */
function shade(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  if (!/^#[0-9a-f]{6}$/i.test(hex) || Number.isNaN(n)) return hex;
  const f = (v: number): string => Math.round(v * 0.6).toString(16).padStart(2, '0');
  return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

/** Elementos completamente dentro del rectángulo de selección. */
function itemsInRect(c: Circuit, r: GridRect): Set<ItemKey> {
  const out = new Set<ItemKey>();
  for (const inst of c.components) {
    const def = resolveType(inst.typeId);
    const b = def ? componentBounds(inst, def) : unknownBounds(inst);
    if (rectContains(r, b)) out.add(key('c', inst.id));
  }
  for (const j of c.junctions) if (rectContainsPoint(r, j.position)) out.add(key('j', j.id));
  for (const w of c.wires) {
    const path = wirePath(c, w, resolveType);
    if (path?.every((p) => rectContainsPoint(r, p))) out.add(key('w', w.id));
  }
  for (const l of c.labels) if (rectContainsPoint(r, l.position)) out.add(key('l', l.id));
  return out;
}

const unknownBounds = (inst: ComponentInstance): GridRect => ({ x: inst.position.x - 2, y: inst.position.y - 2, width: 4, height: 4 });

/** Rejilla de puntos dibujada en una sola figura; solo cubre la zona visible. */
const GridDots = memo(function GridDots({ viewport, width, height }: { readonly viewport: Viewport; readonly width: number; readonly height: number }) {
  const COLORS = useColors();
  return (
    <Shape
      sceneFunc={(ctx) => {
        const step = viewport.scale * GRID_PX < 6 ? 5 : 1;
        const x0 = Math.floor(-viewport.x / viewport.scale / GRID_PX / step) * step;
        const y0 = Math.floor(-viewport.y / viewport.scale / GRID_PX / step) * step;
        const x1 = (width - viewport.x) / viewport.scale / GRID_PX;
        const y1 = (height - viewport.y) / viewport.scale / GRID_PX;
        const r = 1 / viewport.scale;
        ctx.fillStyle = COLORS.grid;
        for (let x = x0; x <= x1; x += step) {
          for (let y = y0; y <= y1; y += step) {
            const major = x % 10 === 0 && y % 10 === 0;
            ctx.fillRect(x * GRID_PX - r, y * GRID_PX - r, (major ? 2.5 : 1.5) * r, (major ? 2.5 : 1.5) * r);
          }
        }
      }}
    />
  );
});

interface CircuitLayerProps {
  readonly circuit: Circuit;
  /** Zona que se dibuja, en unidades de rejilla. */
  readonly region: GridRect;
  /** Mientras se desplaza o se amplía el lienzo: se mueve una foto del dibujo. */
  readonly frozen: boolean;
  readonly selection: Selection;
  readonly connectivity: Connectivity;
  readonly highlightNet: string | null;
  readonly highlightPins: ReadonlySet<string>;
  readonly hoverPin: string | null;
  readonly onHoverPin: (pin: string | null) => void;
  readonly onHoverWire: (wire: string | null) => void;
  readonly readings: ReadonlyMap<string, string>;
  readonly warnings: ReadonlyMap<string, 'danger' | 'warning'>;
}

/** Tiempo sin movimiento tras el que el dibujo vuelve a ser nítido, en milisegundos. */
const SETTLE_MS = 150;
/** Piezas a partir de las que compensa mover una foto; con menos, redibujar es inmediato. */
const SNAPSHOT_FROM = 100;

/** Llama a `fn` cuando ya se ha pintado el fotograma siguiente, tarde lo que tarde. */
function afterNextPaint(fn: () => void): () => void {
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(fn);
  });
  return () => cancelAnimationFrame(frame);
}

/** Mueve el encuadre con un gesto (rueda, arrastre, dos dedos) y dice si el gesto sigue. */
function useViewMotion(store: ReturnType<typeof useEditorStore>): { readonly moving: boolean; readonly move: (view: Viewport) => void } {
  const [moving, setMoving] = useState(false);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  const move = useCallback(
    (view: Viewport) => {
      cancel.current?.();
      cancel.current = afterNextPaint(() => {
        const timer = setTimeout(() => setMoving(false), SETTLE_MS);
        cancel.current = () => clearTimeout(timer);
      });
      setMoving(true);
      store.getState().setViewport(view);
    },
    [store],
  );
  return { moving, move };
}

/**
 * Con `active`, sustituye su contenido por una foto de la zona dibujada: desplazar o ampliar
 * un circuito de cientos de piezas mueve una sola imagen, que sigue respondiendo al ratón.
 */
function Snapshot({ active, region, children }: { readonly active: boolean; readonly region: GridRect; readonly children: ReactNode }) {
  const ref = useRef<Konva.Group>(null);
  // Sin dependencias: si el contenido cambia a mitad del gesto, la foto se repite.
  useLayoutEffect(() => {
    const group = ref.current;
    if (!active || !group) return;
    const scale = group.getAbsoluteScale().x;
    group.cache({
      x: region.x * GRID_PX,
      y: region.y * GRID_PX,
      width: region.width * GRID_PX,
      height: region.height * GRID_PX,
      pixelRatio: scale * (window.devicePixelRatio || 1),
      hitCanvasPixelRatio: scale,
    });
    return () => {
      group.clearCache();
    };
  });
  return <Group ref={ref} name="circuit">{children}</Group>;
}

/** Espacio alrededor de una pieza para su referencia, su valor, sus lecturas y sus avisos. */
const TEXT_MARGIN = 10;

/** Todo lo que puede pintar una pieza, rótulos incluidos. */
function drawnBounds(inst: ComponentInstance, def: ComponentDefinition | undefined): GridRect {
  const b = def ? componentBounds(inst, def) : unknownBounds(inst);
  return { x: b.x - TEXT_MARGIN, y: b.y - TEXT_MARGIN, width: b.width + 2 * TEXT_MARGIN, height: b.height + 2 * TEXT_MARGIN };
}

interface WireNodeProps {
  readonly id: string;
  /** Vértices en píxeles, x e y alternados. */
  readonly points: number[];
  readonly visible: boolean;
  readonly color: string;
  readonly selected: boolean;
  readonly highlighted: boolean;
  readonly onHoverWire: (wire: string | null) => void;
}

const WireNode = memo(function WireNode({ id, points, visible, color, selected, highlighted, onHoverWire }: WireNodeProps) {
  const COLORS = useColors();
  const realistic = useContext(RealisticContext);
  const hover = { onMouseEnter: () => onHoverWire(id), onMouseLeave: () => onHoverWire(null) };
  if (realistic) {
    // Vista realista: cable con aislante de color, brillo y esquinas curvas.
    const data = roundedPath(points, GRID_PX * 1.2);
    return (
      <Group visible={visible}>
        {selected || highlighted ? <Path data={data} stroke={selected ? COLORS.selected : COLORS.highlight} strokeWidth={7} lineCap="round" lineJoin="round" opacity={0.55} listening={false} /> : null}
        <Path name={`w:${id}`} data={data} stroke={shade(color)} strokeWidth={4.2} hitStrokeWidth={12} lineCap="round" lineJoin="round" {...hover} />
        <Path data={data} stroke={color} strokeWidth={3} lineCap="round" lineJoin="round" listening={false} />
        <Path data={data} stroke="rgba(255,255,255,0.35)" strokeWidth={0.9} lineCap="round" lineJoin="round" listening={false} />
      </Group>
    );
  }
  let stroke = highlighted ? COLORS.highlight : color;
  if (selected) stroke = COLORS.selected;
  return <Line name={`w:${id}`} visible={visible} points={points} stroke={stroke} strokeWidth={selected || highlighted ? 3 : 2} hitStrokeWidth={12} lineCap="round" lineJoin="round" {...hover} />;
}, sameData);

const CircuitLayer = memo(function CircuitLayer(props: CircuitLayerProps) {
  const COLORS = useColors();
  const realistic = useContext(RealisticContext);
  const artLive = useContext(ArtLiveContext);
  const { circuit, region, frozen, selection, connectivity, highlightNet, highlightPins, hoverPin, onHoverPin, onHoverWire, readings, warnings } = props;
  const parts = bySocketFirst(circuit.components);
  return (
    <Snapshot active={frozen && parts.length >= SNAPSHOT_FROM} region={region}>
      {circuit.wires.map((w) => {
        const path = wirePath(circuit, w, resolveType);
        if (!path) return null;
        return (
          <WireNode
            key={w.id}
            id={w.id}
            points={toPx(path)}
            visible={rectsOverlap(region, boundsOf(path))}
            color={w.color ?? (realistic ? connectivity.autoColor.get(w.id) : undefined) ?? COLORS.wire}
            selected={selection.has(key('w', w.id))}
            highlighted={highlightNet !== null && connectivity.netOfWire.get(w.id) === highlightNet}
            onHoverWire={onHoverWire}
          />
        );
      })}
      {parts.map((inst) => {
        const def = resolveType(inst.typeId);
        return (
          <ComponentNode
            key={inst.id}
            inst={inst}
            baseDef={def}
            visible={rectsOverlap(region, drawnBounds(inst, def && realistic ? withArtBounds(def) : def))}
            selected={selection.has(key('c', inst.id))}
            degree={connectivity.degree}
            highlightPins={highlightPins}
            hoverPin={hoverPin?.startsWith(`${inst.id}:`) ? hoverPin : null}
            onHoverPin={onHoverPin}
            reading={readings.get(inst.id)}
            warning={warnings.get(inst.id)}
            live={artLive.get(inst.id)}
          />
        );
      })}
      {circuit.junctions.map((j) => {
        const sel = selection.has(key('j', j.id));
        const deg = connectivity.degree.get(`j:${j.id}`) ?? 0;
        const hl = highlightNet !== null && connectivity.netOfJunction.get(j.id) === highlightNet;
        return (
          <Circle
            key={j.id}
            name={`j:${j.id}`}
            x={j.position.x * GRID_PX}
            y={j.position.y * GRID_PX}
            radius={deg >= 3 ? 4 : 3}
            fill={junctionFill(COLORS, deg, sel, hl)}
            stroke={sel ? COLORS.selected : COLORS.wire}
            strokeWidth={deg >= 3 ? 0 : 1.5}
            hitStrokeWidth={10}
          />
        );
      })}
      {circuit.labels.map((l) => {
        const sel = selection.has(key('l', l.id));
        if (realistic) return <TerminalLabel key={l.id} id={l.id} name={l.name} x={l.position.x * GRID_PX} y={l.position.y * GRID_PX} selected={sel} />;
        const width = l.name.length * 7 + 12;
        return (
          <Group key={l.id} name={`l:${l.id}`} x={l.position.x * GRID_PX} y={l.position.y * GRID_PX}>
            <Line points={[0, 0, 6, -10]} stroke={sel ? COLORS.selected : COLORS.ink} strokeWidth={1} />
            <Rect x={6} y={-19} width={width} height={16} cornerRadius={3} fill={sel ? COLORS.labelSelectedFill : COLORS.labelFill} stroke={sel ? COLORS.selected : COLORS.labelStroke} strokeWidth={1} />
            <Text x={12} y={-16} text={l.name} fontSize={11} fontFamily="ui-monospace, monospace" fill={COLORS.ink} />
          </Group>
        );
      })}
    </Snapshot>
  );
});

/**
 * Etiqueta de red en la vista realista: un terminal redondo (borne con tornillo) en el
 * punto de conexión y el nombre al lado, como los conectores de las fuentes de laboratorio.
 */
const TerminalLabel = memo(function TerminalLabel({ id, name, x, y, selected }: { readonly id: string; readonly name: string; readonly x: number; readonly y: number; readonly selected: boolean }) {
  const COLORS = useColors();
  const color = terminalColor(name);
  const r = 0.55 * GRID_PX;
  const width = name.length * 7 + 12;
  return (
    <Group name={`l:${id}`} x={x} y={y}>
      {selected ? <Circle radius={r + 4} stroke={COLORS.selected} strokeWidth={2} dash={[4, 3]} /> : null}
      {/* Anillo de color, cuerpo metálico y ranura del tornillo. */}
      <Circle radius={r} fill={color} stroke={shade(color)} strokeWidth={1.2} shadowColor="#000000" shadowBlur={3} shadowOpacity={0.35} shadowOffsetY={1} />
      <Circle radius={r * 0.58} fillRadialGradientStartPoint={{ x: -2, y: -2 }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={r * 0.6} fillRadialGradientColorStops={[0, '#f8fafc', 1, '#94a3b8']} stroke="#475569" strokeWidth={0.8} listening={false} />
      <Line points={[-r * 0.38, r * 0.38, r * 0.38, -r * 0.38]} stroke="#334155" strokeWidth={1.4} lineCap="round" listening={false} />
      <Rect x={r + 3} y={-8} width={width} height={16} cornerRadius={8} fill={selected ? COLORS.labelSelectedFill : COLORS.labelFill} stroke={selected ? COLORS.selected : color} strokeWidth={1.2} />
      <Text x={r + 9} y={-5} text={name} fontSize={11} fontStyle="bold" fontFamily="ui-monospace, monospace" fill={COLORS.ink} listening={false} />
    </Group>
  );
});

/** Las protoboards se dibujan debajo de todo: las piezas se pinchan encima de ellas. */
function bySocketFirst(components: readonly ComponentInstance[]): readonly ComponentInstance[] {
  if (!components.some((c) => resolveType(c.typeId)?.socket === true)) return components;
  return [...components.filter((c) => resolveType(c.typeId)?.socket === true), ...components.filter((c) => resolveType(c.typeId)?.socket !== true)];
}

interface ComponentNodeProps {
  readonly inst: ComponentInstance;
  readonly baseDef: ComponentDefinition | undefined;
  readonly visible: boolean;
  readonly selected: boolean;
  readonly degree: Connectivity['degree'];
  readonly highlightPins: ReadonlySet<string>;
  /** Pin bajo el ratón, solo si es de esta pieza. */
  readonly hoverPin: string | null;
  readonly onHoverPin: (pin: string | null) => void;
  readonly reading: string | undefined;
  readonly warning: 'danger' | 'warning' | undefined;
  readonly live: ArtLive | undefined;
}

/**
 * ¿Se dibujaría igual la pieza? La conectividad y el resaltado son de todo el circuito y
 * cambian con cada edición: aquí solo cuentan los pines de esta pieza. Los datos en vivo
 * llegan nuevos en cada fotograma aunque digan lo mismo, y se comparan por su contenido.
 */
function sameComponent(a: ComponentNodeProps, b: ComponentNodeProps): boolean {
  if (a.inst !== b.inst || a.baseDef !== b.baseDef || a.visible !== b.visible || a.selected !== b.selected || a.hoverPin !== b.hoverPin) return false;
  if (a.onHoverPin !== b.onHoverPin || a.reading !== b.reading || a.warning !== b.warning || !sameData(a.live, b.live)) return false;
  if (a.degree === b.degree && a.highlightPins === b.highlightPins) return true;
  return (a.baseDef?.pins ?? []).every((pin) => {
    const k = pinKey(a.inst.id, pin.id);
    return a.degree.get(k) === b.degree.get(k) && a.highlightPins.has(k) === b.highlightPins.has(k);
  });
}

const ComponentNode = memo(function ComponentNode({ inst, baseDef, visible, selected, degree, highlightPins, hoverPin, onHoverPin, reading, warning, live }: ComponentNodeProps) {
  const COLORS = useColors();
  const realistic = useContext(RealisticContext);
  const def = baseDef && realistic ? withArtBounds(baseDef) : baseDef;
  if (!def) {
    // Tipo desconocido (archivo de una versión más nueva): se conserva y se señala.
    const b = unknownBounds(inst);
    return (
      <Group name={`c:${inst.id}`} visible={visible}>
        <Rect x={b.x * GRID_PX} y={b.y * GRID_PX} width={b.width * GRID_PX} height={b.height * GRID_PX} stroke={COLORS.unknown} dash={[4, 3]} fill="rgba(220,38,38,0.06)" />
        <Text x={b.x * GRID_PX} y={(b.y + b.height) * GRID_PX + 2} text={t('{0}: {1} (no disponible)', { 0: inst.ref, 1: inst.typeId })} fontSize={10} fill={COLORS.unknown} />
      </Group>
    );
  }
  const color = selected ? COLORS.selected : COLORS.ink;
  const realisticArt = realistic && hasRealisticArt(def.typeId);
  const bounds = componentBounds(inst, def);
  const value = def.valueProperty === undefined ? undefined : displayValue(def, inst);
  const horizontal = bounds.width >= bounds.height;
  const labelX = horizontal ? (bounds.x + bounds.width / 2) * GRID_PX : (bounds.x + bounds.width) * GRID_PX + 6;
  const textWidth = 120;

  return (
    <Group name={`c:${inst.id}`} visible={visible}>
      <ComponentSymbol inst={inst} def={def} color={color} hitArea selected={selected} live={live} />
      {def.typeId === 'power.ground' ? null : (
        <>
          <Text
            x={horizontal ? labelX - textWidth / 2 : labelX}
            y={horizontal ? bounds.y * GRID_PX - 16 : (bounds.y + bounds.height / 2) * GRID_PX - 14}
            width={textWidth}
            align={horizontal ? 'center' : 'left'}
            text={inst.ref}
            fontSize={11}
            fontStyle="bold"
            fill={color}
            listening={false}
          />
          {value ? (
            <Text
              x={horizontal ? labelX - textWidth / 2 : labelX}
              y={horizontal ? (bounds.y + bounds.height) * GRID_PX + 4 : (bounds.y + bounds.height / 2) * GRID_PX + 1}
              width={textWidth}
              align={horizontal ? 'center' : 'left'}
              text={value}
              fontSize={11}
              fill={COLORS.value}
              listening={false}
            />
          ) : null}
        </>
      )}
      {warning ? <WarningBadge x={(bounds.x + bounds.width) * GRID_PX} y={bounds.y * GRID_PX} severity={warning} owner={inst.ref} /> : null}
      {reading ? <Reading cx={(bounds.x + bounds.width / 2) * GRID_PX} y={(bounds.y + bounds.height) * GRID_PX + 4} text={reading} owner={inst.ref} /> : null}
      {def.pins.map((pin) => {
        const k = pinKey(inst.id, pin.id);
        const world = toWorld(inst, pin.position);
        const connected = (degree.get(k) ?? 0) > 0;
        const many = (degree.get(k) ?? 0) >= 2;
        const hover = hoverPin === k;
        const hl = highlightPins.has(k);
        if (def.socket === true && !connected && !hover && !hl) {
          // Agujero libre de la protoboard: discreto, no es un terminal pendiente de conectar.
          return (
            <Circle
              key={pin.id}
              name={`p:${inst.id}:${pin.id}`}
              x={world.x * GRID_PX}
              y={world.y * GRID_PX}
              radius={2.2}
              // En la vista realista el dibujo ya tiene sus agujeros: el pin solo responde al ratón.
              fill={realisticArt ? 'rgba(0,0,0,0)' : COLORS.holeFill}
              stroke={COLORS.holeStroke}
              strokeWidth={realisticArt ? 0 : 0.8}
              hitFunc={pinHit}
              onMouseEnter={() => onHoverPin(k)}
              onMouseLeave={() => onHoverPin(null)}
            />
          );
        }
        return (
          <Circle
            key={pin.id}
            name={`p:${inst.id}:${pin.id}`}
            x={world.x * GRID_PX}
            y={world.y * GRID_PX}
            radius={hover || hl ? 4.5 : many ? 4 : 2.5}
            fill={pinFill(COLORS, { hl, hover, many, connected })}
            stroke={hover ? COLORS.selected : connected ? COLORS.ink : COLORS.pinFree}
            strokeWidth={connected && !hover ? 0 : 1.5}
            hitFunc={pinHit}
            onMouseEnter={() => onHoverPin(k)}
            onMouseLeave={() => onHoverPin(null)}
          />
        );
      })}
    </Group>
  );
}, sameComponent);

/** Pantalla táctil como puntero principal: el dedo necesita zonas sensibles mayores. */
const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/**
 * Zona sensible del pin: radio fijo de 0,7 celdas, igual con o sin hover. Si creciera con
 * el hover, un clic a una celda del pin (un codo del cable) caería sobre el propio pin.
 */
const PIN_HIT_RADIUS = (COARSE_POINTER ? 1.1 : 0.7) * GRID_PX;
function pinHit(ctx: Konva.Context, shape: Konva.Shape) {
  ctx.beginPath();
  ctx.arc(0, 0, PIN_HIT_RADIUS, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStrokeShape(shape);
}

/** Segundos que echa humo una pieza recién quemada. */
const SMOKE_SECONDS = 6;
const DAMAGE_TAG: Readonly<Record<Damage['kind'], string>> = { burnt: 'QUEMADO', blown: 'FUNDIDO', burst: 'REVENTADO', tripped: t('DISPARADO') };

/**
 * Piezas dañadas (fallas simuladas): humo que sube durante unos segundos tras romperse y,
 * después, una mancha de quemado con una etiqueta hasta que el usuario cambia la pieza.
 */
function DamageLayer({ circuit }: { readonly circuit: Circuit }) {
  const damaged = useEditor((s) => s.damaged);
  const realistic = useContext(RealisticContext);
  const [now, setNow] = useState(() => Date.now());
  const smoking = [...damaged.values()].some((d) => d.kind !== 'tripped' && now - d.at < SMOKE_SECONDS * 1000);
  useEffect(() => {
    if (!smoking) return;
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now());
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [smoking]);
  // Un daño nuevo arranca la animación aunque el reloj llevase parado.
  useEffect(() => setNow(Date.now()), [damaged]);
  if (damaged.size === 0) return null;
  return (
    <Layer listening={false}>
      {circuit.components.map((inst) => {
        const d = damaged.get(inst.id);
        const base = d ? resolveType(inst.typeId) : undefined;
        if (!d || !base) return null;
        const intact = d.kind === 'tripped';
        const b = componentBounds(inst, realistic ? withArtBounds(base) : base);
        const cx = (b.x + b.width / 2) * GRID_PX;
        const cy = (b.y + b.height / 2) * GRID_PX;
        const age = (now - d.at) / 1000;
        const fade = age < SMOKE_SECONDS - 1 ? 1 : Math.max(0, SMOKE_SECONDS - age);
        const size = Math.max(1.2, Math.min(b.width, b.height) * 0.5) * GRID_PX;
        return (
          <Group key={inst.id} name={`damage:${inst.id}`}>
            {intact ? null : <Circle x={cx} y={cy} radius={size * 0.9} fillRadialGradientStartPoint={{ x: 0, y: 0 }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={size * 0.9} fillRadialGradientColorStops={[0, 'rgba(28,25,23,0.75)', 0.6, 'rgba(68,64,60,0.35)', 1, 'rgba(68,64,60,0)']} />}
            {fade > 0 && !intact
              ? Array.from({ length: 7 }, (_, k) => {
                  const phase = (age * 0.55 + k / 7) % 1;
                  const drift = Math.sin((age + k) * 1.7) * 0.4 * size;
                  return <Circle key={k} x={cx + drift + (k - 3) * 1.5} y={cy - size * 0.3 - phase * 4 * GRID_PX} radius={size * (0.35 + phase * 0.9)} fill="#9ca3af" opacity={(1 - phase) * 0.55 * fade} />;
                })
              : null}
            {age < 0.6 && !intact ? <Circle x={cx} y={cy} radius={size * (0.4 + age)} fill="#f97316" opacity={(0.6 - age) * 1.2} /> : null}
            <Rect x={cx - 28} y={cy + size * 0.6} width={56} height={14} cornerRadius={7} fill={intact ? '#c2410c' : '#b91c1c'} opacity={0.92} />
            <Text x={cx - 28} y={cy + size * 0.6 + 3} width={56} align="center" text={DAMAGE_TAG[d.kind]} fontSize={9} fontStyle="bold" fill="#fff" />
          </Group>
        );
      })}
    </Layer>
  );
}

/** Color de la luz de cada LED según su propiedad `color`. */
const LED_LIGHT: Readonly<Record<string, string>> = {
  rojo: '#ef4444',
  verde: '#22c55e',
  amarillo: '#facc15',
  azul: '#3b82f6',
  blanco: '#fde68a',
};
const LED_BODY_CENTER = { x: 3, y: 0 } as const;
const PUSHBUTTON_CENTER = { x: 3, y: -0.6 } as const;
const PROBE_CENTER = { x: 2, y: 0 } as const;

/** Luz de los LED según su corriente, LED «L» de las placas y pulsadores pulsados. */
function LiveOverlay({ circuit, live }: { readonly circuit: Circuit; readonly live: LiveOverlayState }) {
  const COLORS = useColors();
  return (
    <>
      {circuit.components.map((inst) => {
        if (inst.typeId === 'semiconductor.led') {
          const b = ledBrightness(live.ledCurrents.get(inst.id) ?? 0);
          if (b === 0) return null;
          const c = toWorld(inst, LED_BODY_CENTER);
          const color = LED_LIGHT[String(inst.props['color'] ?? 'rojo')] ?? '#ef4444';
          return <Glow key={inst.id} name={`glow:${inst.ref}`} x={c.x * GRID_PX} y={c.y * GRID_PX} radius={18 + 22 * b} color={color} strength={b} />;
        }
        const boardLed = live.litBoards.has(inst.id) ? BOARD_LEDS[inst.typeId] : undefined;
        if (boardLed) {
          const c = toWorld(inst, boardLed);
          return <Glow key={inst.id} name={`glow:${inst.ref}.L`} x={c.x * GRID_PX} y={c.y * GRID_PX} radius={12} color="#f59e0b" strength={1} />;
        }
        if (live.litProbes.has(inst.id)) {
          const c = toWorld(inst, PROBE_CENTER);
          return <Glow key={inst.id} name={`glow:${inst.ref}`} x={c.x * GRID_PX} y={c.y * GRID_PX} radius={24} color="#22c55e" strength={1} />;
        }
        if (inst.typeId === KEYPAD) return <PressedKeys key={inst.id} inst={inst} pressed={live.pressed} />;
        // Los apagadores y botones de una instalación ya se dibujan pulsados.
        if (live.pressed.has(inst.id) && TOGGLES[inst.typeId] === undefined && !MOMENTARY.has(inst.typeId)) {
          const c = toWorld(inst, PUSHBUTTON_CENTER);
          return <Circle key={inst.id} name={`pressed:${inst.ref}`} x={c.x * GRID_PX} y={c.y * GRID_PX} radius={16} fill="rgba(37,99,235,0.15)" stroke={COLORS.selected} strokeWidth={1.5} />;
        }
        return null;
      })}
    </>
  );
}

/** Teclas pulsadas de un teclado matricial. */
function PressedKeys({ inst, pressed }: { readonly inst: ComponentInstance; readonly pressed: ReadonlySet<string> }) {
  const COLORS = useColors();
  return KEYPAD_KEYS.flatMap((keys, row) =>
    keys.map((label, col) => {
      if (!pressed.has(`${inst.id}:${row + 1}-${col + 1}`)) return null;
      const c = toWorld(inst, keypadKeyCenter(row, col));
      return <Circle key={label} name={`pressed:${inst.ref}.${label}`} x={c.x * GRID_PX} y={c.y * GRID_PX} radius={(KEYPAD_KEY_SIZE / 2) * GRID_PX} fill="rgba(250,204,21,0.45)" stroke={COLORS.selected} strokeWidth={1.5} listening={false} />;
    }),
  );
}

function Glow({ name, x, y, radius, color, strength }: { readonly name: string; readonly x: number; readonly y: number; readonly radius: number; readonly color: string; readonly strength: number }) {
  return (
    <Circle
      name={name}
      x={x}
      y={y}
      radius={radius}
      opacity={0.35 + 0.65 * strength}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={radius}
      fillRadialGradientColorStops={[0, '#ffffff', 0.18, color, 1, 'rgba(255,255,255,0)']}
    />
  );
}

/** Triángulo de aviso en la esquina de una pieza que se dañaría o está mal conectada. */
function WarningBadge({ x, y, severity, owner }: { readonly x: number; readonly y: number; readonly severity: 'danger' | 'warning'; readonly owner: string }) {
  const fill = severity === 'danger' ? '#dc2626' : '#d97706';
  return (
    <Group x={x} y={y} name={`warning:${owner}`} listening={false}>
      <Line points={[0, -11, 10, 7, -10, 7]} closed fill={fill} stroke="#ffffff" strokeWidth={1.5} lineJoin="round" shadowColor="#000000" shadowBlur={3} shadowOpacity={0.3} />
      <Text x={-5} y={-5} width={10} align="center" text="!" fontSize={12} fontStyle="bold" fill="#ffffff" />
    </Group>
  );
}

/** Lectura de un instrumento tras simular: recuadro ámbar bajo el símbolo. */
function Reading({ cx, y, text, owner }: { readonly cx: number; readonly y: number; readonly text: string; readonly owner: string }) {
  const COLORS = useColors();
  const lines = text.split('\n');
  const width = Math.max(...lines.map((l) => l.length)) * 7.2 + 10;
  return (
    <Group x={cx - width / 2} y={y} name={`reading:${owner}`} listening={false}>
      <Rect width={width} height={lines.length * 14 + 6} cornerRadius={3} fill={COLORS.readingFill} stroke={COLORS.readingStroke} strokeWidth={1} />
      <Text x={5} y={4} text={text} fontSize={12} lineHeight={14 / 12} fontFamily="ui-monospace, monospace" fill={COLORS.readingText} />
    </Group>
  );
}

function displayValue(def: ComponentDefinition, inst: ComponentInstance): string | undefined {
  const prop = def.properties.find((p) => p.key === def.valueProperty);
  const value = prop ? (inst.props[prop.key] ?? prop.default) : undefined;
  if (value === undefined || !prop) return undefined;
  if (prop.type === 'number' && typeof value === 'number') return formatEngineering(value, prop.unit ?? '');
  return String(value);
}

/** Símbolo orientado del componente. Con `hitArea`, toda su caja responde al ratón. */
function ComponentSymbol({ inst, def, color, hitArea = false, selected = false, live }: { readonly inst: ComponentInstance; readonly def: ComponentDefinition; readonly color: string; readonly hitArea?: boolean; readonly selected?: boolean; readonly live?: ArtLive | undefined }) {
  const b = localBounds(def);
  const pad = 0.5;
  const realistic = useContext(RealisticContext) && hasRealisticArt(def.typeId);
  return (
    <Group x={inst.position.x * GRID_PX} y={inst.position.y * GRID_PX} rotation={inst.rotation} scaleX={inst.flipped ? -1 : 1}>
      {hitArea ? (
        <Rect
          x={(b.x - pad) * GRID_PX}
          y={(b.y - pad) * GRID_PX}
          width={(b.width + 2 * pad) * GRID_PX}
          height={(b.height + 2 * pad) * GRID_PX}
          fill="rgba(0,0,0,0)"
        />
      ) : null}
      {realistic ? (
        <>
          <RealisticArt inst={inst} def={def} u={GRID_PX} live={live} />
          {selected ? (
            <Rect
              x={(b.x - 0.3) * GRID_PX}
              y={(b.y - 0.3) * GRID_PX}
              width={(b.width + 0.6) * GRID_PX}
              height={(b.height + 0.6) * GRID_PX}
              cornerRadius={4}
              stroke={color}
              strokeWidth={1.5}
              dash={[5, 3]}
              listening={false}
            />
          ) : null}
        </>
      ) : (
        def.symbol.shapes.map((shape, i) => <KonvaShape key={i} shape={shape} color={color} />)
      )}
    </Group>
  );
}

function KonvaShape({ shape, color }: { readonly shape: SymbolShape; readonly color: string }) {
  const common = { stroke: color, strokeWidth: 2, listening: false, lineCap: 'round', lineJoin: 'round' } as const;
  switch (shape.type) {
    case 'line':
      return <Line points={shape.points.map((v) => v * GRID_PX)} {...common} />;
    case 'polygon':
      return <Line points={shape.points.map((v) => v * GRID_PX)} closed {...common} {...(shape.filled ? { fill: color } : {})} />;
    case 'rect':
      return <Rect x={shape.x * GRID_PX} y={shape.y * GRID_PX} width={shape.width * GRID_PX} height={shape.height * GRID_PX} {...common} />;
    case 'circle':
      return <Circle x={shape.x * GRID_PX} y={shape.y * GRID_PX} radius={shape.radius * GRID_PX} {...common} />;
    case 'text': {
      // Centrado en (x, y); el ancho crece con el texto para que no se parta en líneas.
      const size = shape.size ?? 13;
      const width = Math.max(12, shape.text.length * size * 0.7 + 8);
      return (
        <Text x={shape.x * GRID_PX - width / 2} y={shape.y * GRID_PX - size / 2 - 0.5} width={width} align="center" text={shape.text} fontSize={size} fill={color} listening={false} />
      );
    }
  }
}
