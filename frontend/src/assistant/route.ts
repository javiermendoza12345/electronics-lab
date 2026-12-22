import type { Point, Rect } from '../stores/circuit/geometry';
import { GROUND_NET } from '@elab/netlist';
import type { PlacedPart, PlacedPin } from './place';

/**
 * Traza los cables por la rejilla con una búsqueda del camino más corto (Dijkstra) que
 * penaliza codos y cruces. Un cable no pasa por encima de una pieza ni de un terminal ajeno,
 * no comparte tramo con otra conexión y solo la cruza en perpendicular. Si una conexión no
 * cabe, el terminal queda para una etiqueta de red: el circuito sigue siendo el mismo.
 */

/** Acción para construir el circuito, en orden. */
export type RouteStep =
  /** Cable desde un punto ya conectado de la misma conexión hasta un terminal. */
  | { readonly kind: 'wire'; readonly net: string; readonly from: Point; readonly to: PinAt; readonly path: readonly Point[] }
  /** Símbolo de tierra en el final de un cable que sale del terminal. */
  | { readonly kind: 'ground'; readonly pin: PinAt; readonly path: readonly Point[] }
  /** Etiqueta de red en un terminal que no se pudo cablear. */
  | { readonly kind: 'label'; readonly net: string; readonly pin: PinAt };

export interface PinAt {
  readonly ref: string;
  readonly pinId: string;
  readonly at: Point;
}

type Pin = PlacedPin & { readonly ref: string };

const MARGIN = 8;
const BEND = 3;
const CROSS = 5;
/** Rozar una pieza: se prefiere dejar aire si no alarga el cable. */
const NEAR = 0.6;
/** Alto y medio ancho del símbolo de tierra. */
const GROUND_DEPTH = 2;
const GROUND_MAX = 24;

const DIRS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

const enum Pass {
  Free = 0,
  Horizontal = 1,
  Vertical = 2,
  /** Codo, extremo o unión: ningún cable ajeno puede cruzar por aquí. */
  Closed = 3,
}

/** Intentos de trazado: cada uno empieza por las conexiones que no cupieron en el anterior. */
const ATTEMPTS = 12;

export function routeNets(parts: readonly PlacedPart[], netNames: readonly string[]): RouteStep[] {
  const pins = parts.flatMap((p) => p.pins.map((x): Pin => ({ ...x, ref: p.part.ref })));
  const byNet = new Map<string, Pin[]>();
  for (const p of pins) if (p.net !== null) byNet.set(p.net, [...(byNet.get(p.net) ?? []), p]);

  // Las conexiones cortas primero: tienen menos caminos alternativos.
  const span = new Map([...byNet].map(([n, list]) => [n, spanOf(list)]));
  let signals = netNames.filter((n) => n !== GROUND_NET && byNet.has(n)).sort((a, b) => (span.get(a) ?? 0) - (span.get(b) ?? 0));
  let best: RouteStep[] = [];
  let fewest = Infinity;
  for (let attempt = 0; attempt < ATTEMPTS && fewest > 0; attempt++) {
    const grid = new Grid(parts);
    const steps = signals.flatMap((net) => routeNet(grid, net, byNet.get(net) ?? []));
    for (const pin of byNet.get(GROUND_NET) ?? []) steps.push(routeGround(grid, pin));
    const labels = steps.filter((s) => s.kind === 'label');
    if (labels.length < fewest) {
      best = steps;
      fewest = labels.length;
    }
    const failed = new Set(labels.map((l) => l.net));
    signals = [...signals.filter((n) => failed.has(n)), ...signals.filter((n) => !failed.has(n))];
  }
  return best;
}

function spanOf(pins: readonly Pin[]): number {
  const xs = pins.map((p) => p.at.x);
  const ys = pins.map((p) => p.at.y);
  return Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys);
}

const pinAt = (p: Pin): PinAt => ({ ref: p.ref, pinId: p.id, at: p.at });

function routeNet(grid: Grid, net: string, pins: readonly Pin[]): RouteStep[] {
  const steps: RouteStep[] = [];
  let left = [...pins];
  // Cada grupo de terminales unidos por cables; si queda más de uno, se unen con etiquetas.
  const groups: Pin[] = [];
  while (left.length > 0) {
    const [root, ...others] = left;
    if (!root) break;
    groups.push(root);
    left = others;
    const tree: Point[] = [root.at];
    while (left.length > 0) {
      const targets = new Map(left.map((p) => [grid.index(p.at), p]));
      const path = grid.search(net, tree, (i) => targets.has(i));
      const from = path?.[0];
      const end = path?.[path.length - 1];
      const target = end && targets.get(grid.index(end));
      if (!path || !from || !target) break;
      grid.occupy(net, path);
      tree.push(...cellsOf(path));
      left = left.filter((p) => p !== target);
      steps.push({ kind: 'wire', net, from, to: pinAt(target), path });
    }
  }
  if (groups.length > 1) for (const g of groups) steps.push({ kind: 'label', net, pin: pinAt(g) });
  return steps;
}

function routeGround(grid: Grid, pin: Pin): RouteStep {
  const start = grid.index(pin.at);
  const path = grid.search(GROUND_NET, [pin.at], (i, dir) => i !== start && dir !== 3 && grid.groundFits(i), GROUND_MAX);
  if (!path) return { kind: 'label', net: 'GND', pin: pinAt(pin) };
  grid.occupy(GROUND_NET, path);
  const end = path[path.length - 1];
  if (end) grid.blockGround(end);
  return { kind: 'ground', pin: pinAt(pin), path };
}

/** Todas las celdas de una polilínea ortogonal. */
export function cellsOf(path: readonly Point[]): Point[] {
  const out: Point[] = [];
  path.forEach((p, i) => {
    const prev = path[i - 1];
    if (!prev) {
      out.push(p);
      return;
    }
    const dx = Math.sign(p.x - prev.x);
    const dy = Math.sign(p.y - prev.y);
    for (let x = prev.x, y = prev.y; x !== p.x || y !== p.y; ) {
      x += dx;
      y += dy;
      out.push({ x, y });
    }
  });
  return out;
}

class Grid {
  private readonly x0: number;
  private readonly y0: number;
  private readonly width: number;
  private readonly height: number;
  /** Celdas dentro de una pieza. */
  private readonly solid: Uint8Array;
  /** Celdas pegadas a una pieza. */
  private readonly near: Uint8Array;
  /** Salida de un terminal a través de su propia pieza: solo para su conexión. */
  private readonly reserved = new Map<number, string>();
  private readonly pass: Uint8Array;
  private readonly owner = new Map<number, string>();

  constructor(parts: readonly PlacedPart[]) {
    const box = parts.map((p) => p.body).reduce((a, b) => {
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
    });
    this.x0 = Math.floor(box.x) - MARGIN;
    this.y0 = Math.floor(box.y) - MARGIN;
    this.width = Math.ceil(box.width) + 2 * MARGIN + 2;
    this.height = Math.ceil(box.height) + 2 * MARGIN + 2;
    const size = this.width * this.height;
    this.solid = new Uint8Array(size);
    this.near = new Uint8Array(size);
    this.pass = new Uint8Array(size);
    for (const p of parts) {
      this.fill(this.solid, p.body, 0);
      this.fill(this.near, p.body, 1);
    }
    for (const p of parts) for (const pin of p.pins) this.openPin(p, pin);
  }

  index(p: Point): number {
    return (p.y - this.y0) * this.width + (p.x - this.x0);
  }

  private point(i: number): Point {
    return { x: (i % this.width) + this.x0, y: Math.floor(i / this.width) + this.y0 };
  }

  private inside(p: Point): boolean {
    return p.x > this.x0 && p.y > this.y0 && p.x < this.x0 + this.width - 1 && p.y < this.y0 + this.height - 1;
  }

  private fill(cells: Uint8Array, r: Rect, grow: number): void {
    for (let y = Math.ceil(r.y - grow); y <= r.y + r.height + grow; y++) {
      for (let x = Math.ceil(r.x - grow); x <= r.x + r.width + grow; x++) if (this.inside({ x, y })) cells[this.index({ x, y })] = 1;
    }
  }

  /** Abre el camino de un terminal hasta fuera de su pieza (el dibujo suele sobresalir del símbolo). */
  private openPin(part: PlacedPart, pin: PlacedPin): void {
    const owner = pin.net ?? '';
    const b = part.body;
    let p = pin.at;
    this.reserved.set(this.index(p), owner);
    for (;;) {
      p = { x: p.x + pin.out.x, y: p.y + pin.out.y };
      if (!this.inside(p)) return;
      const i = this.index(p);
      // La primera celda de fuera también es suya: si otro cable la tapa, el terminal queda encerrado.
      if (!this.reserved.has(i)) this.reserved.set(i, owner);
      if (p.x < b.x || p.y < b.y || p.x > b.x + b.width || p.y > b.y + b.height) return;
    }
  }

  /** ¿Puede pasar por la celda un cable de esta conexión? */
  private open(i: number, net: string): boolean {
    const own = this.reserved.get(i);
    return own === undefined ? this.solid[i] === 0 : own === net;
  }

  /**
   * Camino más barato desde cualquiera de los puntos `from` hasta una celda que cumpla `goal`.
   * El estado incluye la dirección de llegada, para poder cobrar los codos.
   */
  search(net: string, from: readonly Point[], goal: (index: number, dir: number) => boolean, limit = Infinity): Point[] | null {
    const size = this.width * this.height * 4;
    const best = new Float64Array(size).fill(Infinity);
    const previous = new Int32Array(size).fill(-1);
    const heap = new Heap();
    const sources = new Set(from.map((p) => this.index(p)));
    for (const i of sources) {
      for (let d = 0; d < 4; d++) {
        best[i * 4 + d] = 0;
        heap.push(i * 4 + d, 0);
      }
    }
    for (let state = heap.pop(); state !== undefined; state = heap.pop()) {
      const dir = state % 4;
      const i = (state - dir) / 4;
      const cost = best[state] ?? Infinity;
      if (heap.lastCost > cost) continue;
      if (cost > limit) return null;
      if (goal(i, dir)) return this.trace(state, previous);
      const start = sources.has(i);
      // Sobre un cable ajeno solo se puede seguir recto.
      const crossing = !start && this.owner.has(i) && this.owner.get(i) !== net;
      for (let d = 0; d < 4; d++) {
        if (d !== dir && (crossing || start)) continue;
        if ((d + 2) % 4 === dir && !start) continue;
        const step = DIRS[d];
        if (!step) continue;
        const p = this.point(i);
        const q = { x: p.x + step.x, y: p.y + step.y };
        if (!this.inside(q)) continue;
        const j = this.index(q);
        const extra = sources.has(j) ? Infinity : this.enterCost(j, d, net);
        const total = cost + 1 + extra + (d === dir ? 0 : BEND);
        const next = j * 4 + d;
        if (total < (best[next] ?? Infinity)) {
          best[next] = total;
          previous[next] = state;
          heap.push(next, total);
        }
      }
    }
    return null;
  }

  private enterCost(j: number, dir: number, net: string): number {
    if (!this.open(j, net)) return Infinity;
    const near = this.near[j] === 1 ? NEAR : 0;
    const other = this.owner.get(j);
    if (other === undefined) return near;
    if (other === net) return Infinity;
    const wanted: Pass = dir % 2 === 0 ? Pass.Vertical : Pass.Horizontal;
    return this.pass[j] === wanted ? CROSS : Infinity;
  }

  /** Vértices del camino, sin los puntos intermedios de cada tramo recto. */
  private trace(state: number, previous: Int32Array): Point[] {
    const cells: Point[] = [];
    for (let s = state; s !== -1; s = previous[s] ?? -1) cells.push(this.point(Math.floor(s / 4)));
    cells.reverse();
    return cells.filter((p, i) => {
      const a = cells[i - 1];
      const b = cells[i + 1];
      return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
    });
  }

  /** Marca un cable. Los extremos y los codos quedan cerrados a los demás. */
  occupy(net: string, path: readonly Point[]): void {
    const corners = new Set(path.map((p) => this.index(p)));
    const cells = cellsOf(path);
    cells.forEach((p, k) => {
      const i = this.index(p);
      const next = cells[k + 1];
      const crossed = this.owner.has(i) && this.owner.get(i) !== net;
      if (corners.has(i) || crossed || !next) this.pass[i] = Pass.Closed;
      else this.pass[i] = next.y === p.y ? Pass.Horizontal : Pass.Vertical;
      if (!crossed) this.owner.set(i, net);
    });
  }

  private groundCells(i: number): Point[] {
    const p = this.point(i);
    const out: Point[] = [];
    for (let y = p.y; y <= p.y + GROUND_DEPTH; y++) for (let x = p.x - 1; x <= p.x + 1; x++) out.push({ x, y });
    return out;
  }

  /** ¿Cabe un símbolo de tierra colgado de esta celda? */
  groundFits(i: number): boolean {
    return this.groundCells(i).every((p, k) => {
      if (!this.inside(p)) return false;
      const j = this.index(p);
      if (this.solid[j] === 1 || this.owner.has(j)) return false;
      // La celda del propio símbolo puede ser la salida de su terminal; las demás, de nadie.
      return !this.reserved.has(j) || (k === 1 && this.reserved.get(j) === GROUND_NET);
    });
  }

  blockGround(at: Point): void {
    for (const p of this.groundCells(this.index(at))) this.solid[this.index(p)] = 1;
  }
}

/** Montículo binario mínimo de estados con su coste. */
class Heap {
  private readonly states: number[] = [];
  private readonly costs: number[] = [];
  /** Coste con el que se guardó el último estado sacado (para descartar entradas viejas). */
  lastCost = 0;

  push(state: number, cost: number): void {
    let i = this.states.length;
    this.states.push(state);
    this.costs.push(cost);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.cost(up) <= cost) break;
      this.swap(i, up);
      i = up;
    }
  }

  pop(): number | undefined {
    const top = this.states[0];
    if (top === undefined) return undefined;
    this.lastCost = this.cost(0);
    this.swap(0, this.states.length - 1);
    this.states.pop();
    this.costs.pop();
    for (let i = 0; ; ) {
      const left = 2 * i + 1;
      const small = this.cost(left + 1) < this.cost(left) ? left + 1 : left;
      if (this.cost(small) >= this.cost(i)) break;
      this.swap(i, small);
      i = small;
    }
    return top;
  }

  private cost(i: number): number {
    return this.costs[i] ?? Infinity;
  }

  private swap(a: number, b: number): void {
    const s = this.states[a] ?? 0;
    const c = this.cost(a);
    this.states[a] = this.states[b] ?? 0;
    this.costs[a] = this.cost(b);
    this.states[b] = s;
    this.costs[b] = c;
  }
}
