import type { ComponentDefinition, SymbolShape } from '@elab/component-sdk';
import { GROUND_NET } from '@elab/netlist';
import { boundsOf, localBounds, orient, type Point, type Rect, type Rotation } from '../stores/circuit/geometry';
import type { Recipe, RecipePart } from './recipe';

/**
 * Coloca las piezas de una receta en la rejilla. Se empieza por la más conectada y cada pieza
 * nueva se pone en el hueco libre que menos cable necesita; después se recolocan una a una
 * mientras mejore. No hay azar: la misma receta da siempre el mismo dibujo.
 */

export interface PlacedPin {
  readonly id: string;
  readonly at: Point;
  /** Hacia dónde sale el cable (vector unitario). */
  readonly out: Point;
  /** Conexión de la receta, o null si el terminal queda libre. */
  readonly net: string | null;
}

export interface PlacedPart {
  readonly part: RecipePart;
  readonly position: Point;
  readonly rotation: Rotation;
  /** Lo que ocupa el dibujo; ningún cable puede pasar por aquí. */
  readonly body: Rect;
  readonly pins: readonly PlacedPin[];
}

/** Celdas libres entre dos piezas, para que quepan los cables y los rótulos. */
const GAP = 3;
/** Espacio bajo un terminal de tierra para dibujar su símbolo. */
const GROUND_ROOM = 3;
const LABEL_ROOM = 2;
const LABEL_WIDTH = 4;
const PASSES = 4;
const REACH = 14;

interface Shape {
  readonly rotation: Rotation;
  readonly body: Rect;
  /** Cuerpo más rótulos y tierras: lo que se separa de las demás piezas. */
  readonly room: Rect;
  readonly pins: readonly PlacedPin[];
  /** Coste propio de esta orientación (tierra hacia arriba, positivo hacia abajo…). */
  readonly bias: number;
}

interface Piece {
  readonly part: RecipePart;
  readonly shapes: readonly Shape[];
}

interface Spot {
  readonly shape: Shape;
  readonly at: Point;
}

/** Definición con la que se mide cada pieza: el símbolo más su dibujo realista. */
export type Measure = (def: ComponentDefinition) => ComponentDefinition;

export function placeParts(recipe: Recipe, measure: Measure): PlacedPart[] {
  const netOf = new Map(recipe.nets.flatMap((n) => n.pins.map((p) => [`${p.ref}.${p.pinId}`, n.name] as const)));
  const rails = positiveRails(recipe);
  const pieces = recipe.parts.map((part): Piece => ({ part, shapes: rotationsOf(part.def).map((r) => shapeOf(part, r, measure, netOf, rails)) }));
  const order = placementOrder(pieces);
  const spots = new Map<Piece, Spot>();
  for (const piece of order) spots.set(piece, bestSpot(piece, spots));
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (const piece of order) {
      const before = spots.get(piece);
      spots.delete(piece);
      const after = bestSpot(piece, spots, before);
      spots.set(piece, after);
      moved ||= after !== before;
    }
    if (!moved) break;
  }
  return pieces.flatMap((piece) => {
    const spot = spots.get(piece);
    if (!spot) return [];
    const { shape, at } = spot;
    return [{ part: piece.part, position: at, rotation: shape.rotation, body: move(shape.body, at), pins: shape.pins.map((p) => ({ ...p, at: add(p.at, at) })) }];
  });
}

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const move = (r: Rect, d: Point): Rect => ({ ...r, x: r.x + d.x, y: r.y + d.y });

/** Solo se giran las piezas pequeñas; un integrado o un módulo se lee mejor derecho. */
function rotationsOf(def: ComponentDefinition): readonly Rotation[] {
  const upright = def.typeId.startsWith('power.') || def.typeId.startsWith('logic.') || def.typeId.startsWith('instrument.') || def.pins.length > 2;
  return upright ? [0] : [0, 90, 180, 270];
}

/** Conexiones que salen del positivo de una fuente: se dibujan hacia arriba. */
function positiveRails(recipe: Recipe): Set<string> {
  const sources = new Set(recipe.parts.filter((p) => p.def.category === 'power').map((p) => p.ref));
  return new Set(recipe.nets.filter((n) => n.name !== GROUND_NET && n.pins.some((p) => p.pinId === '+' && sources.has(p.ref))).map((n) => n.name));
}

/** Coste de un terminal según su salida: ninguno hacia el lado bueno, `against` al contrario y `across` de lado. */
function sideCost(good: number, against: number, across: number): number {
  if (good > 0) return 0;
  return good < 0 ? against : across;
}

function shapeOf(part: RecipePart, rotation: Rotation, measure: Measure, netOf: ReadonlyMap<string, string>, rails: ReadonlySet<string>): Shape {
  const turn = (p: Point): Point => orient(p, rotation, false);
  const body = turned(localBounds(measure(part.def)), turn);
  const symbol = localBounds(part.def);
  const pins = part.def.pins.map((pin): PlacedPin => ({ id: pin.id, at: turn(pin.position), out: turn(pinDirection(part.def, pin.position, symbol)), net: netOf.get(`${part.ref}.${pin.id}`) ?? null }));

  let room = labelRoom(body);
  let bias = 0;
  for (const p of pins) {
    if (p.net === GROUND_NET) {
      const foot = add(p.at, p.out);
      room = union(room, { x: foot.x - 1, y: foot.y, width: 2, height: GROUND_ROOM - 1 });
      if (pins.length === 2) bias += sideCost(p.out.y, 8, 3);
    } else if (p.net !== null && rails.has(p.net) && pins.length === 2) bias += sideCost(-p.out.y, 6, 1);
  }
  // Ánodo o terminal 1 a la izquierda: la señal se lee de izquierda a derecha.
  if (rotation === 180) bias += 2;
  return { rotation, body, room, pins, bias };
}

function turned(r: Rect, turn: (p: Point) => Point): Rect {
  return boundsOf([turn({ x: r.x, y: r.y }), turn({ x: r.x + r.width, y: r.y + r.height })]);
}

/** El lienzo pone los rótulos encima y debajo de una pieza horizontal, y a la derecha de una vertical. */
function labelRoom(b: Rect): Rect {
  return b.width >= b.height ? { ...b, y: b.y - LABEL_ROOM, height: b.height + 2 * LABEL_ROOM } : { ...b, width: b.width + LABEL_WIDTH };
}

const union = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
};

/** Caja que contiene todas las demás. */
export const unionAll = (boxes: readonly Rect[]): Rect => boundsOf(boxes.flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }]));

/**
 * Hacia dónde sale un terminal: como el trazo del símbolo que acaba en él o, si no lo hay o
 * llegan varios (el mástil de una antena), hacia el borde más cercano que no tape el dibujo.
 */
function pinDirection(def: ComponentDefinition, pin: Point, bounds: Rect): Point {
  const leads = def.symbol.shapes.flatMap((shape) => leadsInto(shape, pin));
  const [only] = leads;
  const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
  if (only && leads.every((l) => same(l, only))) return only;
  const sides: readonly (readonly [number, Point])[] = [
    [pin.x - bounds.x, { x: -1, y: 0 }],
    [bounds.x + bounds.width - pin.x, { x: 1, y: 0 }],
    [pin.y - bounds.y, { x: 0, y: -1 }],
    [bounds.y + bounds.height - pin.y, { x: 0, y: 1 }],
  ];
  // Un trazo que llega desde un lado lo ocupa.
  const clear = sides.filter(([, d]) => !leads.some((l) => l.x === -d.x && l.y === -d.y));
  return (clear.length > 0 ? clear : sides).reduce((best, s) => (s[0] < best[0] ? s : best))[1];
}

/** Direcciones con las que un trazo del símbolo llega a un terminal en uno de sus extremos. */
function leadsInto(shape: SymbolShape, pin: Point): Point[] {
  if (shape.type !== 'line') return [];
  const p = shape.points;
  const n = p.length;
  const ends = [
    [p[0], p[1], p[2], p[3]],
    [p[n - 2], p[n - 1], p[n - 4], p[n - 3]],
  ];
  return ends.flatMap(([x, y, fromX, fromY]) => {
    if (x !== pin.x || y !== pin.y || fromX === undefined || fromY === undefined) return [];
    const dx = Math.sign(x - fromX);
    const dy = Math.sign(y - fromY);
    return (dx === 0) !== (dy === 0) ? [{ x: dx, y: dy }] : [];
  });
}

/** Primero la pieza con más terminales; después, siempre la más unida a las ya puestas. */
function placementOrder(pieces: readonly Piece[]): Piece[] {
  const nets = new Map(pieces.map((p) => [p, new Set((p.shapes[0]?.pins ?? []).flatMap((x) => (x.net === null || x.net === GROUND_NET ? [] : [x.net])))]));
  const left = new Set(pieces);
  const seen = new Set<string>();
  const order: Piece[] = [];
  while (left.size > 0) {
    let best: Piece | undefined;
    let bestScore = -1;
    for (const p of left) {
      const own = nets.get(p) ?? new Set<string>();
      const shared = [...own].filter((n) => seen.has(n)).length;
      const score = shared * 100 + own.size;
      if (score > bestScore) {
        best = p;
        bestScore = score;
      }
    }
    if (!best) break;
    left.delete(best);
    order.push(best);
    for (const n of nets.get(best) ?? []) seen.add(n);
  }
  return order;
}

interface NetBox {
  readonly box: Rect;
  readonly pins: readonly PlacedPin[];
}

/** Hueco libre con menos cable. Con `current`, solo cambia si mejora de verdad. */
function bestSpot(piece: Piece, spots: ReadonlyMap<Piece, Spot>, current?: Spot): Spot {
  const first = piece.shapes[0];
  if (!first) throw new Error('Pieza sin orientaciones.');
  if (spots.size === 0) return current ?? { shape: first, at: { x: 0, y: 0 } };
  const rooms = [...spots.values()].map((s) => move(s.shape.room, s.at));
  const all = unionAll(rooms);
  const placed = new Map<string, { box: Rect; pins: PlacedPin[] }>();
  for (const s of spots.values()) {
    for (const p of s.shape.pins) {
      if (p.net === null || p.net === GROUND_NET) continue;
      const pin = { ...p, at: add(p.at, s.at) };
      const box = { x: pin.at.x, y: pin.at.y, width: 0, height: 0 };
      const known = placed.get(p.net);
      if (known) {
        known.box = union(known.box, box);
        known.pins.push(pin);
      } else placed.set(p.net, { box, pins: [pin] });
    }
  }

  const free = (spot: Spot): boolean => {
    const r = move(spot.shape.room, spot.at);
    return rooms.every((o) => r.x >= o.x + o.width + GAP || o.x >= r.x + r.width + GAP || r.y >= o.y + o.height + GAP || o.y >= r.y + r.height + GAP);
  };
  let best = current && free(current) ? current : undefined;
  let bestCost = best ? cost(best, placed, all) - 0.5 : Infinity;
  for (const shape of piece.shapes) {
    const minX = Math.floor(all.x - shape.room.x - shape.room.width - REACH);
    const maxX = Math.ceil(all.x + all.width - shape.room.x + REACH);
    const minY = Math.floor(all.y - shape.room.y - shape.room.height - REACH);
    const maxY = Math.ceil(all.y + all.height - shape.room.y + REACH);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const spot = { shape, at: { x, y } };
        const c = cost(spot, placed, all);
        if (c < bestCost && free(spot)) {
          best = spot;
          bestCost = c;
        }
      }
    }
  }
  return best ?? { shape: first, at: { x: Math.ceil(all.x + all.width + GAP - first.room.x), y: Math.round(all.y - first.room.y) } };
}

/** Cable que añade una pieza en un sitio, más lo que estorba a la lectura. */
function cost({ shape, at }: Spot, placed: ReadonlyMap<string, NetBox>, all: Rect): number {
  let total = shape.bias;
  for (const p of shape.pins) {
    if (p.net === null) continue;
    const net = placed.get(p.net);
    if (!net) continue;
    const x = at.x + p.at.x;
    const y = at.y + p.at.y;
    // Lo que crece la caja de la conexión, más algo por lo lejos que queda su terminal más cercano.
    const { box } = net;
    const grow = Math.max(0, box.x - x, x - box.x - box.width) + Math.max(0, box.y - y, y - box.y - box.height);
    let nearest = Infinity;
    for (const q of net.pins) {
      const dx = q.at.x - x;
      const dy = q.at.y - y;
      // Dar la vuelta para entrar o salir por el lado contrario cuesta codos.
      const back = (dx * p.out.x + dy * p.out.y < 0 ? 3 : 0) + (dx * q.out.x + dy * q.out.y > 0 ? 3 : 0);
      const bend = dx !== 0 && dy !== 0 ? 1 : 0;
      nearest = Math.min(nearest, Math.abs(dx) + Math.abs(dy) + back + bend);
    }
    total += grow + nearest;
  }
  // Dibujo recogido y fuentes a la izquierda.
  const r = move(shape.room, at);
  const u = union(all, r);
  total += 0.15 * (u.width - all.width + 1.4 * (u.height - all.height));
  return total + 0.02 * (Math.abs(r.x + r.width / 2 - all.x - all.width / 2) + Math.abs(r.y + r.height / 2 - all.y - all.height / 2));
}
