import type { Point, Rect } from '../../../stores/circuit/geometry';
import type { PcbJumper, PcbPad, PcbSegment, PcbVia } from './layout';
import { groundPlane, type GroundPlane } from './plane';
import type { PcbRules } from './rules';

/**
 * Autoenrutador de dos caras: laberinto (Dijkstra) sobre una rejilla de 1,27 mm con dos capas
 * unidas por vías. Los pads atraviesan la placa, así que sirven en las dos caras.
 *
 * Cuando una red no encuentra paso, atraviesa las pistas de otras pagando un coste, y esas se
 * levantan y se vuelven a trazar («rip-up and reroute»). Cada conflicto encarece ese punto para
 * que las redes acaben repartiéndose el sitio. Lo que aun así no quepa queda como puente de cable.
 *
 * Con plano de tierra, la red de tierra no se enruta: la une el relleno de la cara de abajo.
 * Las señales prefieren entonces la de arriba, para no trocearlo.
 */

export const GROUND_NET = '0';
/** Puntos de la rejilla del enrutador por punto de la del esquema. */
const SUB = 2;
const CELL_MM = 2.54 / SUB;
const EPS = 1e-6;

const TURN_COST = 1.5;
const VIA_COST = 10;
/** Paso por la cara o la dirección que no es la preferida. */
const OFF_LAYER = 2;
const RIP_COST = 30;
/** Veces que se puede retrazar, de media, cada red antes de rendirse. */
const MAX_ROUNDS = 25;

export interface DoubleRouting {
  readonly traces: PcbSegment[];
  readonly vias: PcbVia[];
  readonly jumpers: PcbJumper[];
  readonly plane?: GroundPlane;
}

interface NetRoute {
  readonly traces: PcbSegment[];
  readonly vias: Point[];
}

/** Capa 0: abajo (cobre de siempre); capa 1: arriba. */
type Layer = 0 | 1;
const layerOf = (s: PcbSegment): Layer => (s.layer === 'top' ? 1 : 0);

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

/** Montículo binario de estados ordenados por su coste. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  push(item: number, k: number): void {
    let i = this.items.length;
    this.items.push(item);
    this.keys.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((this.keys[p] as number) <= k) break;
      this.move(p, i);
      i = p;
    }
    this.items[i] = item;
    this.keys[i] = k;
  }

  pop(): number | undefined {
    const top = this.items[0];
    const item = this.items.pop();
    const k = this.keys.pop();
    const n = this.items.length;
    if (n === 0 || item === undefined || k === undefined) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && (this.keys[c + 1] as number) < (this.keys[c] as number)) c++;
      if ((this.keys[c] as number) >= k) break;
      this.move(c, i);
      i = c;
    }
    this.items[i] = item;
    this.keys[i] = k;
    return top;
  }

  private move(from: number, to: number): void {
    this.items[to] = this.items[from] as number;
    this.keys[to] = this.keys[from] as number;
  }
}

class Router {
  private readonly w: number;
  private readonly h: number;
  private readonly size: number;
  readonly routes = new Map<string, NetRoute>();
  /** Coste acumulado de los puntos disputados, por capa. */
  private readonly history: Float32Array;

  constructor(
    private readonly pads: readonly PcbPad[],
    private readonly area: Rect,
    private readonly rules: PcbRules,
    private readonly plane: boolean,
  ) {
    this.w = Math.round(area.width * SUB) + 1;
    this.h = Math.round(area.height * SUB) + 1;
    this.size = this.w * this.h;
    this.history = new Float32Array(this.size * 2);
  }

  private node(p: Point): number {
    return Math.round((p.y - this.area.y) * SUB) * this.w + Math.round((p.x - this.area.x) * SUB);
  }

  private point(node: number): Point {
    return { x: this.area.x + (node % this.w) / SUB, y: this.area.y + Math.floor(node / this.w) / SUB };
  }

  private inside(p: Point): boolean {
    return p.x >= this.area.x && p.y >= this.area.y && p.x <= this.area.x + this.area.width && p.y <= this.area.y + this.area.height;
  }

  /** Marca los nodos a menos de `mm` milímetros de `node`. */
  private stamp(map: Uint8Array, offset: number, node: number, mm: number): void {
    const r = Math.floor(mm / CELL_MM);
    const cx = node % this.w;
    const cy = Math.floor(node / this.w);
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= this.w || y >= this.h || Math.hypot(dx, dy) * CELL_MM >= mm - EPS) continue;
        map[offset + y * this.w + x] = 1;
      }
  }

  private nodesOf(s: PcbSegment): number[] {
    const n = Math.round((Math.abs(s.b.x - s.a.x) + Math.abs(s.b.y - s.a.y)) * SUB);
    const a = this.node(s.a);
    const step = Math.sign(s.b.x - s.a.x) + Math.sign(s.b.y - s.a.y) * this.w;
    return Array.from({ length: n + 1 }, (_, i) => a + i * step);
  }

  /** Nodos donde una pista (o una vía) de otra red quedaría demasiado cerca del cobre de `route`. */
  private mark(route: NetRoute, track: Uint8Array, via: Uint8Array): void {
    const { trace, gap } = this.rules;
    const viaR = this.rules.via / 2;
    for (const s of route.traces)
      for (const n of this.nodesOf(s)) {
        this.stamp(track, layerOf(s) * this.size, n, trace + gap);
        this.stamp(via, 0, n, viaR + trace / 2 + gap);
      }
    for (const v of route.vias) {
      const n = this.node(v);
      for (const l of [0, 1]) this.stamp(track, l * this.size, n, viaR + trace / 2 + gap);
      this.stamp(via, 0, n, 2 * viaR + gap);
    }
  }

  private obstacles(net: string) {
    const track = new Uint8Array(this.size * 2);
    const via = new Uint8Array(this.size);
    const { trace, gap } = this.rules;
    const viaR = this.rules.via / 2;
    for (const p of this.pads) {
      if (!this.inside(p)) continue;
      const n = this.node(p);
      // Una vía pegada a un pad, aunque sea de su red, dejaría dos agujeros casi juntos.
      this.stamp(via, 0, n, p.diameter / 2 + viaR + gap);
      if (p.net !== net) for (const l of [0, 1]) this.stamp(track, l * this.size, n, p.diameter / 2 + trace / 2 + gap);
    }
    const softTrack = new Uint8Array(this.size * 2);
    const softVia = new Uint8Array(this.size);
    for (const [other, route] of this.routes) if (other !== net) this.mark(route, softTrack, softVia);
    return { track, via, softTrack, softVia };
  }

  /** Redes cuyo cobre queda demasiado cerca del de `route`. */
  private conflicts(net: string, route: NetRoute): string[] {
    const track = new Uint8Array(this.size * 2);
    const via = new Uint8Array(this.size);
    this.mark(route, track, via);
    const hit: string[] = [];
    for (const [other, r] of this.routes) {
      if (other === net) continue;
      let clash = false;
      for (const s of r.traces)
        for (const n of this.nodesOf(s)) {
          const i = layerOf(s) * this.size + n;
          if (!track[i]) continue;
          clash = true;
          this.history[i] = (this.history[i] as number) + 3;
        }
      if (clash || r.vias.some((v) => via[this.node(v)])) hit.push(other);
    }
    return hit;
  }

  /**
   * Une todos los grupos de `groups` (nodos por capa ya conectados entre sí). Con `soft` puede
   * atravesar otras redes. Los grupos sin paso se quedan sin unir.
   */
  connect(net: string, groups: readonly (readonly number[])[], soft: boolean): NetRoute {
    const obs = this.obstacles(net);
    const route: NetRoute = { traces: [], vias: [] };
    const joined = new Set(groups[0] ?? []);
    let rest = groups.slice(1);
    while (rest.length > 0) {
      const goal = new Int32Array(this.size * 2);
      rest.forEach((g, i) => g.forEach((s) => (goal[s] = i + 1)));
      const path = this.search(joined, goal, obs, soft);
      if (!path) break;
      const reached = (goal[path[path.length - 1] as number] as number) - 1;
      for (const s of path) joined.add(s);
      for (const s of rest[reached] ?? []) joined.add(s);
      this.draw(net, path, route);
      rest = rest.filter((_, i) => i !== reached);
    }
    return route;
  }

  /** Camino más barato desde `from` hasta cualquier nodo de `goal`: nodos (con capa) en orden. */
  private search(from: ReadonlySet<number>, goal: Int32Array, obs: ReturnType<Router['obstacles']>, soft: boolean): number[] | undefined {
    const states = this.size * 8;
    const cost = new Float64Array(states).fill(Infinity);
    const prev = new Int32Array(states).fill(-1);
    const heap = new Heap();
    const relax = (state: number, c: number, parent: number) => {
      if (c >= (cost[state] as number) - EPS) return;
      cost[state] = c;
      prev[state] = parent;
      heap.push(state, c);
    };
    for (const n of from) if (!obs.track[n] && (soft || !obs.softTrack[n])) for (let d = 0; d < 4; d++) relax(n * 4 + d, 0, -1);
    const done = new Uint8Array(states);
    for (let s = heap.pop(); s !== undefined; s = heap.pop()) {
      if (done[s]) continue;
      done[s] = 1;
      const at = s >> 2;
      const dir = s & 3;
      if (goal[at]) return this.walk(s, prev);
      const layer = at >= this.size ? 1 : 0;
      const n = at - layer * this.size;
      const base = cost[s] as number;
      const x = n % this.w;
      const y = Math.floor(n / this.w);
      for (let d = 0; d < 4; d++) {
        const nx = x + (DX[d] as number);
        const ny = y + (DY[d] as number);
        if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        const q = layer * this.size + ny * this.w + nx;
        if (obs.track[q] || (!soft && obs.softTrack[q])) continue;
        const preferred = this.plane ? layer === 1 : (layer === 1) === (d % 2 === 0);
        const step = (preferred ? 1 : OFF_LAYER) + (d === dir ? 0 : TURN_COST) + (obs.softTrack[q] ? RIP_COST + (this.history[q] as number) : 0);
        relax(q * 4 + d, base + step, s);
      }
      if (obs.via[n] || (!soft && obs.softVia[n])) continue;
      const other = (1 - layer) * this.size + n;
      if (obs.track[other] || (!soft && obs.softTrack[other])) continue;
      relax(other * 4 + dir, base + VIA_COST + (obs.softVia[n] ? RIP_COST : 0), s);
    }
    return undefined;
  }

  private walk(end: number, prev: Int32Array): number[] {
    const out: number[] = [];
    for (let s = end; s >= 0; s = prev[s] as number) if (out[out.length - 1] !== s >> 2) out.push(s >> 2);
    return out.reverse();
  }

  private draw(net: string, path: readonly number[], route: NetRoute): void {
    const { size } = this;
    let start = 0;
    const flush = (end: number) => {
      const a = path[start] as number;
      const b = path[end] as number;
      if (a === b) return;
      const top = a >= size;
      route.traces.push({ net, a: this.point(a % size), b: this.point(b % size), width: this.rules.trace, ...(top ? { layer: 'top' as const } : {}) });
    };
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1] as number;
      const q = path[i] as number;
      if (p >= size !== q >= size) {
        flush(i - 1);
        route.vias.push(this.point(q % size));
        start = i;
      } else if (i - 1 > start && q - p !== p - (path[i - 2] as number)) {
        flush(i - 1);
        start = i - 1;
      }
    }
    flush(path.length - 1);
  }

  /** Nodo de un pad en las dos capas. */
  padNodes(p: Point): number[] {
    const n = this.node(p);
    return [n, n + this.size];
  }

  /** Nodo de un punto en la cara de abajo. */
  bottomNode(p: Point): number {
    return this.node(p);
  }

  /** Todos los puntos de la rejilla del enrutador. */
  points(): Point[] {
    return Array.from({ length: this.size }, (_, i) => this.point(i));
  }

  routeNodes(route: NetRoute): number[] {
    return [...route.traces.flatMap((s) => this.nodesOf(s).map((n) => n + layerOf(s) * this.size)), ...route.vias.flatMap((v) => this.padNodes(v))];
  }

  routeAll(nets: readonly string[]): void {
    const groups = new Map(nets.map((net) => [net, this.pads.filter((p) => p.net === net).map((p) => this.padNodes(p))] as const));
    const span = (net: string): number => {
      const ps = this.pads.filter((p) => p.net === net);
      return Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x)) + Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
    };
    // Primero las redes cortas, que tienen menos sitios por donde ir.
    const queue = nets.filter((n) => (groups.get(n)?.length ?? 0) > 1).sort((a, b) => span(a) - span(b));
    let budget = queue.length * MAX_ROUNDS;
    for (let net = queue.shift(); net !== undefined; net = queue.shift()) {
      const g = groups.get(net) ?? [];
      const soft = budget-- > 0;
      const route = this.connect(net, g, soft);
      this.routes.set(net, route);
      if (!soft) continue;
      for (const other of this.conflicts(net, route)) {
        this.routes.delete(other);
        queue.push(other);
      }
    }
  }
}

/** Puntos de una red que siguen sin unirse: se resuelven con puentes entre sus pads más cercanos. */
function bridge(net: string, groups: readonly (readonly Point[])[], jumpers: PcbJumper[]): void {
  const joined = [...(groups[0] ?? [])];
  const rest = groups.slice(1);
  while (rest.length > 0) {
    let best = { i: 0, a: joined[0] as Point, b: rest[0]?.[0] as Point, d: Infinity };
    rest.forEach((g, i) => {
      for (const a of joined) for (const b of g) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < best.d) best = { i, a, b, d };
      }
    });
    jumpers.push({ net, a: best.a, b: best.b });
    joined.push(...(rest.splice(best.i, 1)[0] ?? []));
  }
}

const pointKey = (p: Point): string => `${p.x},${p.y}`;

/** Pads de una red agrupados según lo que ya une su cobre. */
function padGroups(router: Router, pads: readonly PcbPad[], route: NetRoute | undefined): PcbPad[][] {
  const groups: { nodes: Set<number>; pads: PcbPad[] }[] = pads.map((p) => ({ nodes: new Set(router.padNodes(p)), pads: [p] }));
  const pieces = route ? [...route.traces.map((s) => router.routeNodes({ traces: [s], vias: [] })), ...route.vias.map((v) => router.padNodes(v))] : [];
  for (const piece of pieces) {
    const hit = groups.filter((g) => piece.some((n) => g.nodes.has(n)));
    const merged = { nodes: new Set([...piece, ...hit.flatMap((g) => [...g.nodes])]), pads: hit.flatMap((g) => g.pads) };
    for (const g of hit) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.map((g) => g.pads).filter((g) => g.length > 0);
}

export function routeDouble(pads: readonly PcbPad[], board: Rect, rules: PcbRules, wantPlane: boolean): DoubleRouting {
  const area = { x: board.x + 0.5, y: board.y + 0.5, width: board.width - 1, height: board.height - 1 };
  const nets = [...new Set(pads.map((p) => p.net))].filter((n) => !n.startsWith('nc:'));
  const hasPlane = wantPlane && pads.some((p) => p.net === GROUND_NET);
  const router = new Router(pads, area, rules, hasPlane);
  const jumpers: PcbJumper[] = [];
  router.routeAll(nets.filter((n) => !hasPlane || n !== GROUND_NET));

  const copper = () => {
    const traces = [...router.routes.values()].flatMap((r) => r.traces);
    const vias = [...router.routes].flatMap(([net, r]) => uniquePoints(r.vias).map((v) => ({ ...v, net, diameter: rules.via, drill: rules.viaDrill })));
    return { traces, vias };
  };
  const build = () => groundPlane({ ...copper(), pads, board, net: GROUND_NET, gap: Math.max(rules.gap, 0.3), edge: Math.max(rules.minEdge, 0.5) });

  let plane: GroundPlane | undefined;
  if (hasPlane) {
    const ground = pads.filter((p) => p.net === GROUND_NET);
    const done: NetRoute = { traces: [], vias: [] };
    router.routes.set(GROUND_NET, done);
    plane = build();
    // Lo que el relleno deja aislado se lleva al resto con una pista de tierra o una vía.
    for (let i = 0; i < ground.length; i++) {
      const islands = planeGroups(router, plane, ground, done);
      if (islands.length < 2) break;
      const [first, ...others] = islands.sort((a, b) => a.length - b.length) as [number[], ...number[][]];
      const route = router.connect(GROUND_NET, [first, others.flat()], false);
      // Sin paso: lo que falte se une con puentes.
      if (route.traces.length === 0 && route.vias.length === 0) break;
      done.traces.push(...route.traces);
      done.vias.push(...route.vias);
      plane = build();
    }
    const nodesToPads = planeGroups(router, plane, ground, done).map((nodes) => {
      const set = new Set(nodes);
      return ground.filter((p) => set.has(router.bottomNode(p)));
    });
    bridge(GROUND_NET, nodesToPads.filter((g) => g.length > 0), jumpers);
  }
  for (const net of nets) {
    if (hasPlane && net === GROUND_NET) continue;
    bridge(net, padGroups(router, pads.filter((p) => p.net === net), router.routes.get(net)), jumpers);
  }
  return { ...copper(), jumpers, ...(plane ? { plane } : {}) };
}

function uniquePoints(points: readonly Point[]): Point[] {
  return [...new Map(points.map((p) => [pointKey(p), p])).values()];
}

/** Nodos de cada trozo de tierra: pads, pistas y vías de tierra y el relleno que los une. */
function planeGroups(router: Router, plane: GroundPlane, ground: readonly PcbPad[], route: NetRoute): number[][] {
  // Cada trozo empieza por su lado; los que comparten un nodo se funden.
  const parent: number[] = [];
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const owner = new Map<number, number>();
  const add = (nodes: readonly number[]) => {
    const id = parent.push(parent.length) - 1;
    for (const n of nodes) {
      const other = owner.get(n);
      if (other === undefined) owner.set(n, id);
      else parent[find(other)] = find(id);
    }
  };
  for (const p of ground) add(router.padNodes(p));
  for (const s of route.traces) add(router.routeNodes({ traces: [s], vias: [] }));
  for (const v of route.vias) add(router.padNodes(v));
  const fill = new Map<number, number[]>();
  for (const p of router.points()) {
    const island = plane.islandAt(p);
    if (island === 0) continue;
    const list = fill.get(island);
    if (list) list.push(router.bottomNode(p));
    else fill.set(island, [router.bottomNode(p)]);
  }
  for (const g of plane.groups) add([...(fill.get(g.island) ?? []), ...g.points.map((p) => router.bottomNode(p))]);
  const out = new Map<number, number[]>();
  for (const [n, id] of owner) {
    const root = find(id);
    const list = out.get(root);
    if (list) list.push(n);
    else out.set(root, [n]);
  }
  return [...out.values()];
}
