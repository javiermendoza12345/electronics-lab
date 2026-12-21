import type { ComponentDefinition } from '@elab/component-sdk';
import { buildNetlist, pinKey } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { boundsOf, pinPosition, wirePath, type Point, type Rect, type Resolver } from '../../../stores/circuit/geometry';

/**
 * Diseño de placa de una cara (cobre abajo, piezas arriba) a partir del esquema.
 *
 * La placa conserva la disposición del esquema: cada unidad de rejilla mide 2,54 mm
 * (la separación de las patillas de los circuitos integrados), cada pin es un pad con
 * su agujero y cada cable es una pista. Lo que en el esquema no es una pista se resuelve así:
 *  - dos cables de redes distintas que se cruzan: la pista se corta y el hueco se salva
 *    con un puente (un trozo de cable por el lado de las piezas);
 *  - pines unidos sin cable (tierras, etiquetas de red, protoboard): un enrutador de
 *    laberinto busca la pista más corta y con menos codos que no toque otras redes;
 *    si no la hay, un puente.
 * Todo queda en unidades de rejilla; el dibujo pasa a milímetros.
 */

export const PITCH_MM = 2.54;

/** Piezas que no van en la placa ni dejan agujeros (instrumentos de medida, símbolos). */
const SKIPPED = new Set(['power.ground', 'board.breadboard', 'instrument.voltmeter', 'instrument.oscilloscope', 'logic.probe']);
/** Piezas que quedan fuera de la placa: solo dejan pads para soldar sus cables. */
const EXTERNAL_PREFIXES = ['power.dc-', 'power.ac-voltage', 'power.am-antenna', 'power.fm-antenna', 'board.arduino', 'instrument.ammeter', 'logic.input', 'logic.clock'];

export const isExternal = (typeId: string): boolean => EXTERNAL_PREFIXES.some((p) => typeId.startsWith(p));
/** Nombre corto de un pin en las hojas: «R1.1», «V1.+», «Q1.B» (el identificador, que es corto). */
export const pinName = (ref: string, pin: { readonly id: string; readonly label: string }): string => `${ref}.${pin.id.length <= 4 ? pin.id : pin.label}`;

export const isSkipped = (typeId: string): boolean => SKIPPED.has(typeId);

export type PadKind = 'part' | 'external' | 'jumper';

export interface PcbPad {
  readonly x: number;
  readonly y: number;
  readonly net: string;
  readonly kind: PadKind;
  /** Pines que caen en este pad, como «R1.1». */
  readonly pins: readonly string[];
}

export interface PcbSegment {
  readonly net: string;
  readonly a: Point;
  readonly b: Point;
}

export interface PcbJumper {
  readonly net: string;
  readonly a: Point;
  readonly b: Point;
}

export interface PcbPart {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  readonly external: boolean;
}

export interface PcbLayout {
  readonly pads: readonly PcbPad[];
  readonly traces: readonly PcbSegment[];
  readonly jumpers: readonly PcbJumper[];
  readonly parts: readonly PcbPart[];
  readonly warnings: readonly string[];
  /** Contorno de la placa, en unidades de rejilla (con margen). */
  readonly board: Rect;
}

const key = (p: Point): string => `${p.x},${p.y}`;
const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** Punto dentro de un segmento ortogonal (extremos incluidos). */
function onSegment(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x) return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  if (a.y === b.y) return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
  return false;
}

/** Cruce de dos segmentos ortogonales perpendiculares en el interior de ambos. */
function crossing(s: PcbSegment, t: PcbSegment): Point | undefined {
  const sh = s.a.y === s.b.y;
  const th = t.a.y === t.b.y;
  if (sh === th) return undefined;
  const h = sh ? s : t;
  const v = sh ? t : s;
  const p = { x: v.a.x, y: h.a.y };
  const inside = (q: Point, a: Point, b: Point) => onSegment(q, a, b) && !same(q, a) && !same(q, b);
  return inside(p, h.a, h.b) && inside(p, v.a, v.b) ? p : undefined;
}

/** Los segmentos se tocan (cualquier punto común). */
function touches(s: PcbSegment, t: PcbSegment): boolean {
  if (onSegment(s.a, t.a, t.b) || onSegment(s.b, t.a, t.b) || onSegment(t.a, s.a, s.b) || onSegment(t.b, s.a, s.b)) return true;
  return crossing(s, t) !== undefined;
}

class UnionFind {
  private readonly parent = new Map<string, string>();
  find(k: string): string {
    let p = this.parent.get(k);
    if (p === undefined) {
      this.parent.set(k, k);
      return k;
    }
    while (p !== k) {
      const next: string = this.parent.get(p) ?? p;
      this.parent.set(k, next);
      k = p;
      p = next;
    }
    return k;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function pcbLayout(circuit: Circuit, resolve: Resolver): PcbLayout {
  const netlist = buildNetlist(circuit, { resolve });
  const warnings: string[] = [];
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const parts: PcbPart[] = [];
  const pads = new Map<string, { x: number; y: number; net: string; kind: PadKind; pins: string[] }>();

  // 1. Pads: un agujero por pin de cada pieza (los de piezas externas, solo si están conectados).
  const pinsPerNet = new Map<string, number>();
  for (const net of netlist.nets) pinsPerNet.set(net.id, net.pins.length);
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (!def || isSkipped(inst.typeId)) continue;
    const external = isExternal(inst.typeId);
    let used = 0;
    for (const pin of def.pins) {
      const net = netlist.netOfPin.get(pinKey(inst.id, pin.id));
      const pos = pinPosition(inst, def, pin.id);
      if (!pos || net === undefined) continue;
      if (external && (pinsPerNet.get(net) ?? 0) < 2) continue;
      const k = key(pos);
      const pad = pads.get(k);
      const name = pinName(inst.ref, pin);
      if (pad) {
        pad.pins.push(name);
        if (pad.net !== net) warnings.push(`${pad.pins.join(' y ')} están en el mismo punto pero en redes distintas: sepáralos en el esquema.`);
        if (!external) pad.kind = 'part';
      } else pads.set(k, { x: pos.x, y: pos.y, net, kind: external ? 'external' : 'part', pins: [name] });
      used++;
    }
    if (used > 0) parts.push({ inst, def, external });
  }

  // 2. Red de cada extremo de cable: los pines la traen de la netlist; las uniones, de sus cables.
  const endKey = (e: WireEnd): string => ('junctionId' in e ? `j|${e.junctionId}` : `p|${e.componentId}|${e.pinId}`);
  const measuring = (e: WireEnd): boolean => {
    if ('junctionId' in e) return false;
    const t = byId.get(e.componentId)?.typeId;
    return t !== undefined && isSkipped(t) && t !== 'power.ground' && t !== 'board.breadboard';
  };
  const ends = new UnionFind();
  for (const w of circuit.wires) ends.union(endKey(w.from), endKey(w.to));
  const netOfGroup = new Map<string, string>();
  for (const w of circuit.wires) {
    for (const e of [w.from, w.to]) {
      if ('junctionId' in e) continue;
      const net = netlist.netOfPin.get(pinKey(e.componentId, e.pinId));
      if (net !== undefined && !netOfGroup.has(ends.find(endKey(e)))) netOfGroup.set(ends.find(endKey(e)), net);
    }
  }

  // 3. Pistas de los cables; un cruce con otra red ya trazada se salva con un puente.
  const traces: PcbSegment[] = [];
  const jumpers: PcbJumper[] = [];
  const jumperPads: Point[] = [];
  for (const w of circuit.wires) {
    if (measuring(w.from) || measuring(w.to)) continue;
    const net = netOfGroup.get(ends.find(endKey(w.from)));
    const path = wirePath(circuit, w, resolve);
    if (net === undefined || !path) continue;
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (a && b) addWireSegment({ net, a, b }, traces, jumpers, jumperPads);
    }
  }

  // 4. Islas de cobre de cada red y unión de las islas por la pista más corta.
  pruneStubs(traces, new Set([...pads.keys(), ...jumperPads.map(key)]));
  bridgeIslands([...pads.values()], traces, jumpers, jumperPads, netlist.nets.map((n) => n.id));

  pruneStubs(traces, new Set([...pads.keys(), ...jumperPads.map(key)]));

  for (const p of jumperPads) {
    if (pads.has(key(p))) continue;
    const net = jumpers.find((j) => same(j.a, p) || same(j.b, p))?.net ?? '';
    pads.set(key(p), { x: p.x, y: p.y, net, kind: 'jumper', pins: [] });
  }

  // 5. Comprobación final: nada de cobre de una red puede tocar el de otra.
  const padList = [...pads.values()];
  checkShorts(padList, traces, warnings);

  const pts: Point[] = [...padList, ...traces.flatMap((t) => [t.a, t.b])];
  const b = pts.length > 0 ? boundsOf(pts) : { x: 0, y: 0, width: 0, height: 0 };
  const board = { x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 };
  return { pads: padList, traces, jumpers, parts, warnings: [...new Set(warnings)], board };
}

/** Longitud y punto a distancia `s` de `a` sobre un segmento ortogonal. */
const along = (a: Point, b: Point, s: number): Point => {
  const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const f = len === 0 ? 0 : s / len;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
};

function addWireSegment(seg: PcbSegment, traces: PcbSegment[], jumpers: PcbJumper[], jumperPads: Point[]): void {
  const len = Math.abs(seg.b.x - seg.a.x) + Math.abs(seg.b.y - seg.a.y);
  if (len === 0) return;
  const cuts = traces
    .filter((t) => t.net !== seg.net)
    .map((t) => crossing(seg, t))
    .filter((p): p is Point => p !== undefined)
    .map((p) => Math.abs(p.x - seg.a.x) + Math.abs(p.y - seg.a.y))
    .sort((x, y) => x - y);
  if (cuts.length === 0) {
    traces.push(seg);
    return;
  }
  // Cruces cercanos comparten puente; cada puente empieza y acaba una unidad antes y después.
  const spans: [number, number][] = [];
  for (const c of cuts) {
    const last = spans[spans.length - 1];
    if (last && c - last[1] <= 2) last[1] = c;
    else spans.push([c, c]);
  }
  let start = 0;
  for (const [c0, c1] of spans) {
    const j0 = Math.max(0, c0 - 1);
    const j1 = Math.min(len, c1 + 1);
    if (j0 > start) traces.push({ net: seg.net, a: along(seg.a, seg.b, start), b: along(seg.a, seg.b, j0) });
    const a = along(seg.a, seg.b, j0);
    const b = along(seg.a, seg.b, j1);
    jumpers.push({ net: seg.net, a, b });
    jumperPads.push(a, b);
    start = j1;
  }
  if (start < len) traces.push({ net: seg.net, a: along(seg.a, seg.b, start), b: seg.b });
}

interface Island {
  readonly net: string;
  readonly points: Point[];
}

function bridgeIslands(pads: readonly PcbPad[], traces: PcbSegment[], jumpers: PcbJumper[], jumperPads: Point[], nets: readonly string[]): void {
  const all = [...pads, ...traces.flatMap((t) => [t.a, t.b])];
  if (all.length === 0) return;
  const b = boundsOf(all);
  // Se puede rodear por fuera de lo dibujado, hasta dos puntos de rejilla más allá.
  const area = { x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 };
  for (const net of nets) {
    const islands = copperIslands(net, pads, traces, jumpers);
    if (islands.length < 2) continue;
    // Prim: se une la isla más cercana a las ya conectadas, una a una.
    const joined: Point[] = [...(islands[0]?.points ?? [])];
    const rest = islands.slice(1);
    while (rest.length > 0) {
      let best: { i: number; a: Point; b: Point; d: number } | undefined;
      rest.forEach((isl, i) => {
        for (const a of joined)
          for (const q of isl.points) {
            const d = Math.abs(a.x - q.x) + Math.abs(a.y - q.y);
            if (!best || d < best.d) best = { i, a, b: q, d };
          }
      });
      if (!best) break;
      const [isl] = rest.splice(best.i, 1);
      if (!isl) break;
      const path = mazeRoute(net, joined, isl.points, area, pads, traces, jumpers, jumperPads);
      if (path) {
        for (let i = 0; i + 1 < path.length; i++) traces.push({ net, a: path[i] as Point, b: path[i + 1] as Point });
        joined.push(...path);
      } else {
        jumpers.push({ net, a: best.a, b: best.b });
        jumperPads.push(best.a, best.b);
      }
      joined.push(...isl.points);
    }
  }
}

function copperIslands(net: string, pads: readonly PcbPad[], traces: readonly PcbSegment[], jumpers: readonly PcbJumper[]): Island[] {
  const uf = new UnionFind();
  const points = new Map<string, Point>();
  const add = (p: Point) => {
    points.set(key(p), p);
    uf.find(key(p));
  };
  for (const p of pads) if (p.net === net) add(p);
  for (const j of jumpers)
    if (j.net === net) {
      add(j.a);
      add(j.b);
      uf.union(key(j.a), key(j.b));
    }
  // Cada punto de rejilla de una pista sirve de salida o de llegada para unir islas.
  for (const s of traces)
    if (s.net === net)
      for (const p of gridPoints(s.a, s.b)) {
        add(p);
        uf.union(key(p), key(s.a));
      }
  const groups = new Map<string, Island>();
  for (const [k, p] of points) {
    const root = uf.find(k);
    const g = groups.get(root) ?? { net, points: [] };
    g.points.push(p);
    groups.set(root, g);
  }
  return [...groups.values()];
}

/** Todos los puntos de rejilla de un segmento ortogonal. */
function gridPoints(a: Point, b: Point): Point[] {
  const n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) out.push(along(a, b, i));
  return out;
}

const DIRS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];
/** Coste extra de cada codo: prefiere pistas rectas, más fáciles de calcar. */
const TURN_COST = 3;

/**
 * Enrutador de laberinto (Lee/Dijkstra) sobre la rejilla de 2,54 mm: busca el camino
 * más corto, con pocos codos, desde el cobre ya unido hasta la isla nueva sin pisar
 * cobre de otras redes. Devuelve los vértices del camino o undefined si no lo hay.
 */
function mazeRoute(
  net: string,
  from: readonly Point[],
  to: readonly Point[],
  area: Rect,
  pads: readonly PcbPad[],
  traces: readonly PcbSegment[],
  jumpers: readonly PcbJumper[],
  jumperPads: readonly Point[],
): Point[] | undefined {
  const w = area.width + 1;
  const h = area.height + 1;
  const idx = (p: Point) => (p.y - area.y) * w + (p.x - area.x);
  const inside = (p: Point) => p.x >= area.x && p.y >= area.y && p.x <= area.x + area.width && p.y <= area.y + area.height;
  const blocked = new Uint8Array(w * h);
  const block = (p: Point) => inside(p) && (blocked[idx(p)] = 1);
  for (const t of traces) if (t.net !== net) gridPoints(t.a, t.b).forEach(block);
  for (const p of pads) if (p.net !== net) block(p);
  for (const p of jumperPads) if (!jumpers.some((j) => j.net === net && (same(j.a, p) || same(j.b, p)))) block(p);
  const target = new Uint8Array(w * h);
  for (const p of to) if (inside(p)) target[idx(p)] = 1;
  // También cuenta llegar a cualquier punto de una pista de la isla de destino.
  for (const t of traces) if (t.net === net && to.some((p) => onSegment(p, t.a, t.b))) for (const q of gridPoints(t.a, t.b)) if (inside(q)) target[idx(q)] = 1;

  const size = w * h * 4;
  const cost = new Float64Array(size).fill(Infinity);
  const prev = new Int32Array(size).fill(-1);
  const heap: number[] = [];
  const push = (state: number) => {
    heap.push(state);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((cost[heap[parent] as number] as number) <= (cost[state] as number)) break;
      heap[i] = heap[parent] as number;
      i = parent;
    }
    heap[i] = state;
  };
  const pop = (): number | undefined => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last !== undefined) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= heap.length) break;
        const r = l + 1;
        const c = r < heap.length && (cost[heap[r] as number] as number) < (cost[heap[l] as number] as number) ? r : l;
        if ((cost[heap[c] as number] as number) >= (cost[last] as number)) break;
        heap[i] = heap[c] as number;
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  for (const p of from) {
    if (!inside(p)) continue;
    for (let d = 0; d < 4; d++) {
      const s = idx(p) * 4 + d;
      cost[s] = 0;
      push(s);
    }
  }
  const done = new Uint8Array(size);
  for (let s = pop(); s !== undefined; s = pop()) {
    if (done[s]) continue;
    done[s] = 1;
    const cell = s >> 2;
    const dir = s & 3;
    if (target[cell] && (cost[s] as number) > 0) return tracePath(s, prev, w, area);
    const p = { x: (cell % w) + area.x, y: Math.floor(cell / w) + area.y };
    for (let d = 0; d < 4; d++) {
      const step = DIRS[d] as Point;
      const q = { x: p.x + step.x, y: p.y + step.y };
      if (!inside(q) || blocked[idx(q)]) continue;
      const ns = idx(q) * 4 + d;
      const c = (cost[s] as number) + 1 + (d === dir ? 0 : TURN_COST);
      if (c < (cost[ns] as number)) {
        cost[ns] = c;
        prev[ns] = s;
        push(ns);
      }
    }
  }
  return undefined;
}

function tracePath(end: number, prev: Int32Array, w: number, area: Rect): Point[] {
  const cells: Point[] = [];
  for (let s = end; s >= 0; s = prev[s] as number) {
    const cell = s >> 2;
    const p = { x: (cell % w) + area.x, y: Math.floor(cell / w) + area.y };
    const last = cells[cells.length - 1];
    if (!last || !same(last, p)) cells.push(p);
  }
  // Solo los vértices: los puntos alineados con sus vecinos sobran.
  return cells.filter((p, i) => {
    const a = cells[i - 1];
    const b = cells[i + 1];
    return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

/**
 * Quita los tramos que acaban en el aire (por ejemplo, el cable hasta un símbolo de
 * tierra que no deja pad): de un extremo libre hacia dentro hasta llegar a un pad o a una T.
 */
function pruneStubs(traces: PcbSegment[], anchors: ReadonlySet<string>): void {
  for (;;) {
    const degree = new Map<string, number>();
    for (const t of traces) for (const p of [t.a, t.b]) degree.set(key(p), (degree.get(key(p)) ?? 0) + 1);
    const loose = (p: Point, self: PcbSegment) =>
      !anchors.has(key(p)) && degree.get(key(p)) === 1 && !traces.some((t) => t !== self && t.net === self.net && onSegment(p, t.a, t.b));
    const i = traces.findIndex((t) => loose(t.a, t) || loose(t.b, t));
    if (i < 0) return;
    traces.splice(i, 1);
  }
}

function checkShorts(pads: readonly PcbPad[], traces: readonly PcbSegment[], warnings: string[]): void {
  const name = (net: string) => (net === '0' ? 'tierra (GND)' : `la red ${net}`);
  for (const p of pads) {
    const t = traces.find((s) => s.net !== p.net && onSegment(p, s.a, s.b));
    if (t) warnings.push(`${p.pins.length > 0 ? `El pad de ${p.pins.join('/')}` : 'Un puente'} queda encima de una pista de ${name(t.net)}: mueve el cable o la pieza en el esquema.`);
  }
  for (let i = 0; i < traces.length; i++)
    for (let j = i + 1; j < traces.length; j++) {
      const s = traces[i];
      const t = traces[j];
      if (s && t && s.net !== t.net && touches(s, t)) warnings.push(`Las pistas de ${name(s.net)} y ${name(t.net)} se tocan cerca de (${s.a.x}, ${s.a.y}): separa los cables en el esquema.`);
    }
}
