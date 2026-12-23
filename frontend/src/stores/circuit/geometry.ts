import { orient, type ComponentDefinition, type SymbolShape } from '@elab/component-sdk';
import type { Circuit, ComponentInstance, GridPoint, Wire, WireEnd } from '@elab/schema';

/**
 * Geometría del esquema en unidades de rejilla. Todas las posiciones persistidas son
 * enteras; la conversión a píxeles la hace solo el lienzo.
 */

export type Rotation = ComponentInstance['rotation'];
export { orient };

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Resolver = (typeId: string) => ComponentDefinition | undefined;

/** Posición absoluta de un punto local del símbolo. (`+ 0` evita el -0 de JavaScript.) */
export function toWorld(inst: Pick<ComponentInstance, 'position' | 'rotation' | 'flipped'>, local: Point): Point {
  const o = orient(local, inst.rotation, inst.flipped);
  return { x: inst.position.x + o.x, y: inst.position.y + o.y };
}

/** Punto del esquema en las coordenadas de la pieza: lo contrario de {@link toWorld}. */
export function toLocal(inst: Pick<ComponentInstance, 'position' | 'rotation' | 'flipped'>, world: Point): Point {
  const back = ((360 - inst.rotation) % 360) as ComponentInstance['rotation'];
  const p = orient({ x: world.x - inst.position.x, y: world.y - inst.position.y }, back, false);
  return inst.flipped ? { x: -p.x, y: p.y } : p;
}

export function pinPosition(inst: ComponentInstance, def: ComponentDefinition, pinId: string): Point | undefined {
  const pin = def.pins.find((p) => p.id === pinId);
  return pin ? toWorld(inst, pin.position) : undefined;
}

function shapePoints(shape: SymbolShape): Point[] {
  switch (shape.type) {
    case 'line':
    case 'polygon': {
      const pts: Point[] = [];
      for (let i = 0; i + 1 < shape.points.length; i += 2) pts.push({ x: shape.points[i] ?? 0, y: shape.points[i + 1] ?? 0 });
      return pts;
    }
    case 'rect':
      return [
        { x: shape.x, y: shape.y },
        { x: shape.x + shape.width, y: shape.y + shape.height },
      ];
    case 'circle':
      return [
        { x: shape.x - shape.radius, y: shape.y - shape.radius },
        { x: shape.x + shape.radius, y: shape.y + shape.radius },
      ];
    case 'text':
      return [{ x: shape.x, y: shape.y }];
  }
}

export function boundsOf(points: readonly Point[]): Rect {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const localBoundsCache = new WeakMap<ComponentDefinition, Rect>();

/** Caja local (sin orientar) del símbolo, pines incluidos. */
export function localBounds(def: ComponentDefinition): Rect {
  let b = localBoundsCache.get(def);
  if (!b) {
    b = boundsOf([...def.symbol.shapes.flatMap(shapePoints), ...def.pins.map((p) => p.position)]);
    localBoundsCache.set(def, b);
  }
  return b;
}

/** Caja absoluta de un componente, con un margen mínimo para que sea clicable. */
export function componentBounds(inst: ComponentInstance, def: ComponentDefinition): Rect {
  const b = localBounds(def);
  const corners = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x, y: b.y + b.height },
    { x: b.x + b.width, y: b.y + b.height },
  ].map((p) => toWorld(inst, p));
  const r = boundsOf(corners);
  const padX = r.width < 1 ? (1 - r.width) / 2 : 0;
  const padY = r.height < 1 ? (1 - r.height) / 2 : 0;
  return { x: r.x - padX, y: r.y - padY, width: r.width + 2 * padX, height: r.height + 2 * padY };
}

export const rectContains = (outer: Rect, inner: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

export const rectsOverlap = (a: Rect, b: Rect): boolean => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;

export const rectContainsPoint = (r: Rect, p: Point): boolean => p.x >= r.x && p.y >= r.y && p.x <= r.x + r.width && p.y <= r.y + r.height;

/** Rectángulo normalizado entre dos esquinas cualesquiera. */
export const rectFromCorners = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y),
});

export const snap = (p: Point): GridPoint => ({ x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 });

/**
 * Elementos de una lista por su identificador. Las listas de un circuito nunca se modifican
 * (cada edición crea otras), así que el índice se hace una vez por lista: sin él, recorrer
 * todos los cables de un circuito buscando sus extremos crece con el cuadrado del tamaño.
 */
const indexes = new WeakMap<readonly { readonly id: string }[], ReadonlyMap<string, { readonly id: string }>>();
export function byId<T extends { readonly id: string }>(list: readonly T[], id: string): T | undefined {
  let index = indexes.get(list);
  if (!index) {
    index = new Map(list.map((x) => [x.id, x]));
    indexes.set(list, index);
  }
  return index.get(id) as T | undefined;
}

/** Posición actual del extremo de un cable (pin o unión), o undefined si no existe. */
export function endPosition(circuit: Circuit, end: WireEnd, resolve: Resolver): Point | undefined {
  if ('junctionId' in end) return byId(circuit.junctions, end.junctionId)?.position;
  const inst = byId(circuit.components, end.componentId);
  const def = inst && resolve(inst.typeId);
  return inst && def ? pinPosition(inst, def, end.pinId) : undefined;
}

/**
 * Recorrido ortogonal por una lista de vértices: entre dos vértices no alineados se
 * inserta un codo (primero horizontal, después vertical). Elimina vértices repetidos
 * y colineales para que el resultado sea canónico.
 */
export function orthogonalPath(vertices: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const v of vertices) {
    const prev = out[out.length - 1];
    if (prev && prev.x !== v.x && prev.y !== v.y) out.push({ x: v.x, y: prev.y });
    out.push(v);
  }
  return simplify(out);
}

function simplify(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    const before = out[out.length - 2];
    if (before && last && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) {
      out[out.length - 1] = p;
      continue;
    }
    out.push(p);
  }
  return out;
}

/** Polilínea dibujada de un cable, o undefined si alguno de sus extremos no existe. */
export function wirePath(circuit: Circuit, wire: Wire, resolve: Resolver): Point[] | undefined {
  const a = endPosition(circuit, wire.from, resolve);
  const b = endPosition(circuit, wire.to, resolve);
  if (!a || !b) return undefined;
  return orthogonalPath([a, ...wire.points, b]);
}

export interface PathHit {
  /** Índice del segmento (entre path[i] y path[i+1]). */
  readonly segment: number;
  /** Punto de la rejilla sobre el segmento más cercano al cursor. */
  readonly point: GridPoint;
  readonly distance: number;
}

/** Punto de rejilla más cercano a `p` que cae sobre la polilínea ortogonal. */
export function nearestOnPath(path: readonly Point[], p: Point): PathHit | undefined {
  let best: PathHit | undefined;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    if (!a || !b) continue;
    const q = snap({
      x: a.x === b.x ? a.x : clamp(p.x, a.x, b.x),
      y: a.y === b.y ? a.y : clamp(p.y, a.y, b.y),
    });
    const distance = Math.hypot(q.x - p.x, q.y - p.y);
    if (!best || distance < best.distance) best = { segment: i, point: q, distance };
  }
  return best;
}

const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, Math.min(a, b)), Math.max(a, b));

/** Caja que contiene todo el circuito, o null si está vacío. */
export function circuitBounds(circuit: Circuit, resolve: Resolver): Rect | null {
  const pts: Point[] = [];
  for (const c of circuit.components) {
    const def = resolve(c.typeId);
    const b = def ? componentBounds(c, def) : { x: c.position.x - 2, y: c.position.y - 2, width: 4, height: 4 };
    pts.push({ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height });
  }
  for (const j of circuit.junctions) pts.push(j.position);
  for (const w of circuit.wires) pts.push(...w.points);
  return pts.length === 0 ? null : boundsOf(pts);
}
