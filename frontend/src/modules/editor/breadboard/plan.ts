import type { Circuit } from '@elab/schema';
import type { Point, Resolver } from '../../../stores/circuit/geometry';
import { BOARD_STEP, LETTERS, MAX_BOARDS, RAILS, boardModel, holeAt, holeKey, holePoint, isRail, railColumns, stripHoles, stripOf, type BoardModel, type BoardSize, type Hole, type RailId } from './board';
import { bench, type Bench, type BoardPart, type Body, type ExternalPart, type Fit } from './parts';

/**
 * Coloca las piezas en la protoboard y traza los cables.
 *
 * Primero va cada pieza, empezando por los chips y siguiendo las conexiones: se prueban todos
 * sus sitios posibles y se queda el más barato (menos cables, cerca de lo que toca, sin
 * apretar los cuerpos). Después cada red une sus tiras con un árbol de cables cortos; las de
 * alimentación pasan por los raíles. Al final se comprueba la continuidad agujero a agujero.
 */

export interface PlacedLeg {
  readonly pin: string;
  readonly net: string;
  readonly hole: Hole;
}

export interface PlacedPart {
  readonly part: BoardPart;
  readonly legs: readonly PlacedLeg[];
  /** Cuerpo con el centro ya en la placa. */
  readonly body: Body;
}

export type WireEndPoint = { readonly hole: Hole } | { readonly external: string; readonly pin: string };
export type WireKind = 'ground' | 'plus' | 'signal' | 'level';

export interface PlanWire {
  readonly id: string;
  readonly net: string;
  readonly kind: WireKind;
  readonly a: WireEndPoint;
  readonly b: WireEndPoint;
  /** Une dos raíles o dos placas. */
  readonly link?: boolean;
  /** Entrada lógica que hace este cable. */
  readonly level?: { readonly ref: string; readonly high: boolean };
}

export interface BreadboardPlan {
  readonly board: BoardModel;
  readonly bench: Bench;
  readonly parts: readonly PlacedPart[];
  readonly wires: readonly PlanWire[];
  /** Red de cada raíl usado, por su clave de tira. */
  readonly rails: ReadonlyMap<string, string>;
}

export const isHole = (e: WireEndPoint): e is { readonly hole: Hole } => 'hole' in e;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const MM = 1 / 2.54;
const overlap = (a: Box, b: Box, gap: number): boolean => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap;
const inside = (p: Point, b: Box): boolean => p.x > b.x0 && p.x < b.x1 && p.y > b.y0 && p.y < b.y1;
const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Caja del cuerpo, un poco más justa que la real: las patillas ceden. */
function boxOf(body: Body, origin: Point): Box {
  const horizontal = Math.abs(body.axis.x) > 0.5;
  const w = ((horizontal ? body.length : body.width) * MM) / 2 - 0.2;
  const h = ((horizontal ? body.width : body.length) * MM) / 2 - 0.2;
  const c = { x: origin.x + body.center.x, y: origin.y + body.center.y };
  return { x0: c.x - w, y0: c.y - h, x1: c.x + w, y1: c.y + h };
}

/** Patas de una pieza que son el mismo pin: por dentro están unidas (las del pulsador). */
const twins = (legs: readonly PlacedLeg[]): [PlacedLeg, PlacedLeg][] => legs.flatMap((a, i) => legs.slice(i + 1).filter((b) => b.pin === a.pin && b.net === a.net && !isFree(a.net)).map((b): [PlacedLeg, PlacedLeg] => [a, b]));

/** La placa no da más de sí con este tamaño. */
class BoardFull extends Error {}

const isFree = (net: string): boolean => net.startsWith('nc:');

/** A igualdad de coste, en filas con sitio a los lados para los cables. */
const ROW_COST: Readonly<Record<string, number>> = { c: 0, h: 0, b: 0.02, i: 0.02, d: 0.04, g: 0.04, a: 0.08, j: 0.08, e: 0.1, f: 0.1 };

interface Spacing {
  readonly crowd: number;
  readonly reach: number;
}
/** De más holgado a más apretado. */
const SPACINGS: readonly Spacing[] = [{ crowd: 4, reach: 0.1 }, { crowd: 1.5, reach: 0.2 }, { crowd: 0, reach: 0.35 }];

class Table {
  /** Red de cada tira ocupada. */
  readonly nets = new Map<string, string>();
  private readonly taken = new Set<string>();
  private readonly boxes: Box[] = [];
  private readonly joined = new Map<string, readonly string[]>();
  readonly placed: PlacedPart[] = [];
  private frontier = 0;
  private readonly rails: ReadonlySet<string>;

  constructor(
    readonly model: BoardModel,
    bench: Bench,
    /** Cuánto cuesta juntar los cuerpos y cuánto alargar el montaje. */
    private readonly spacing: Spacing,
  ) {
    this.rails = new Set([...(bench.ground === undefined ? [] : [bench.ground]), ...bench.plus]);
  }

  isTaken(h: Hole): boolean {
    return this.taken.has(holeKey(h));
  }

  /** Agujeros libres de una tira y de las que ya están unidas a ella por dentro de una pieza. */
  freeHoles(strip: string): Hole[] {
    return (this.joined.get(strip) ?? [strip]).flatMap((s) => stripHoles(this.model, s)).filter((h) => !this.isTaken(h));
  }

  /** Tiras de cada red; de las unidas por una pieza (las patas dobles de un pulsador), solo una. */
  stripsByNet(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const [strip, net] of this.nets) if (!isFree(net) && (this.joined.get(strip)?.[0] ?? strip) === strip) out.set(net, [...(out.get(net) ?? []), strip]);
    return out;
  }

  private join(a: string, b: string): void {
    const group = [...new Set([...(this.joined.get(a) ?? [a]), ...(this.joined.get(b) ?? [b])])];
    for (const s of group) this.joined.set(s, group);
  }

  take(h: Hole): void {
    this.taken.add(holeKey(h));
  }

  /** Cuerpos que cruza un cable recto. */
  crossings(a: Point, b: Point): number {
    let n = 0;
    for (const box of this.boxes) for (const f of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      if (inside({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, box)) {
        n++;
        break;
      }
    }
    return n;
  }

  /** Coste de pinchar así la pieza, o null si no cabe o no baja de `limit`. */
  private cost(fit: Fit, board: number, x: number, row: string, y: number, limit: number): { readonly cost: number; readonly legs: PlacedLeg[] } | null {
    if (fit.straddle && row !== 'e') return null;
    const legs: PlacedLeg[] = [];
    const mine = new Map<string, string>();
    for (const leg of fit.legs) {
      const hole = holeAt(this.model, board, x + leg.dx, y + leg.dy);
      if (!hole || this.isTaken(hole)) return null;
      const strip = stripOf(hole);
      const net = this.nets.get(strip) ?? mine.get(strip);
      if (net !== undefined && net !== leg.net) return null;
      mine.set(strip, leg.net);
      legs.push({ pin: leg.pin, net: leg.net, hole });
    }
    const origin = holePoint({ board, row, col: x });
    const box = boxOf(fit.body, origin);
    if (box.x0 < 0 || box.x1 > this.model.columns + 1 || this.boxes.some((b) => overlap(b, box, 0))) return null;
    let cost = ROW_COST[row] ?? 0;
    if (this.boxes.some((b) => overlap(b, box, 1.5))) cost += this.spacing.crowd;
    const right = Math.max(...legs.map((l) => l.hole.col)) + board * (this.model.columns + 20);
    cost += this.spacing.reach * Math.max(0, right - this.frontier);
    for (const [strip, net] of mine) {
      if (isFree(net) || this.nets.get(strip) === net) continue;
      if (this.rails.has(net)) {
        cost += 1.2;
        continue;
      }
      const here = holePoint(legs.find((l) => stripOf(l.hole) === strip)?.hole ?? { board, row, col: x });
      let near = Infinity;
      for (const [other, n] of this.nets) if (n === net) near = Math.min(near, distance(here, holePoint(stripHoles(this.model, other)[2] ?? { board, row, col: x })));
      cost += near === Infinity ? 0.5 : 3 + 0.2 * near;
    }
    // Lo más lento, solo si mejora lo que ya hay.
    if (cost >= limit) return null;
    const covered = this.covered(fit, legs, box, board);
    if (covered.some((h) => this.isTaken(h))) return null;
    // Cada tira con conexiones conserva un agujero libre para su cable.
    const gone = new Set([...covered, ...legs.map((l) => l.hole)].map(holeKey));
    for (const strip of new Set([...covered, ...legs.map((l) => l.hole)].map(stripOf))) {
      const net = this.nets.get(strip) ?? mine.get(strip);
      if (net !== undefined && !isFree(net) && !stripHoles(this.model, strip).some((h) => !this.isTaken(h) && !gone.has(holeKey(h)))) return null;
    }
    return { cost, legs };
  }

  /** Agujeros que quedan tapados por el cuerpo o bajo las patillas estiradas. */
  private covered(fit: Fit, legs: readonly PlacedLeg[], box: Box, board: number): Hole[] {
    const own = new Set(legs.map((l) => holeKey(l.hole)));
    const out: Hole[] = [];
    const consider = (h: Hole): void => {
      if (!own.has(holeKey(h))) out.push(h);
    };
    for (const letter of LETTERS) for (let col = Math.max(1, Math.ceil(box.x0)); col <= Math.min(this.model.columns, box.x1); col++) {
      const h = { board, row: letter, col };
      if (inside(holePoint(h), box)) consider(h);
    }
    for (const rail of RAILS) for (const col of railColumns(this.model)) {
      const h = { board, row: rail, col };
      if (inside(holePoint(h), box)) consider(h);
    }
    const [a, b] = legs;
    if (a && b && fit.legs.length === 2) {
      const p = holePoint(a.hole);
      const q = holePoint(b.hole);
      const n = Math.round(distance(p, q));
      for (let i = 1; i < n; i++) {
        const y = p.y + ((q.y - p.y) * i) / n - board * BOARD_STEP;
        const h = holeAt(this.model, board, p.x + ((q.x - p.x) * i) / n, y);
        if (h && !out.some((o) => holeKey(o) === holeKey(h))) consider(h);
      }
    }
    return out;
  }

  place(part: BoardPart): void {
    let best = null as { cost: number; legs: PlacedLeg[]; fit: Fit; origin: Point; board: number } | null;
    const span = this.model.columns + 20;
    for (let board = 0; board < this.model.count; board++) {
      // Más allá de lo ocupado solo hace falta mirar unas pocas columnas.
      const last = Math.min(this.model.columns, Math.max(0, this.frontier - board * span) + 12);
      for (const fit of part.fits) for (const row of LETTERS) for (let x = 2; x <= last; x++) {
        const y = holePoint({ board: 0, row, col: x }).y;
        const c = this.cost(fit, board, x, row, y, best === null ? Infinity : best.cost - 1e-9);
        if (c) best = { ...c, fit, origin: holePoint({ board, row, col: x }), board };
      }
      if (best) break;
    }
    if (!best) throw new BoardFull();
    const { fit, legs, origin, board } = best;
    const box = boxOf(fit.body, origin);
    for (const h of this.covered(fit, legs, box, board)) this.take(h);
    for (const l of legs) {
      this.take(l.hole);
      this.nets.set(stripOf(l.hole), l.net);
    }
    for (const [a, b] of twins(legs)) this.join(stripOf(a.hole), stripOf(b.hole));
    this.boxes.push(box);
    this.frontier = Math.max(this.frontier, ...legs.map((l) => l.hole.col + board * span));
    this.placed.push({ part, legs, body: { ...fit.body, center: { x: origin.x + fit.body.center.x, y: origin.y + fit.body.center.y } } });
  }

  /** Una tira vacía para reunir cables, lo más cerca posible de `near`. */
  hub(net: string, near: Point | undefined): string {
    let best: string | null = null;
    let d = Infinity;
    for (let board = 0; board < this.model.count; board++) for (let col = 1; col <= this.model.columns; col++) for (const half of ['T', 'B']) {
      const strip = `${board}:${half}${col}`;
      if (this.nets.has(strip) || this.freeHoles(strip).length < 5) continue;
      const middle = holePoint({ board, row: half === 'T' ? 'c' : 'h', col });
      const far = near ? distance(middle, near) : board * 100 + Math.abs(col - this.frontier - 2);
      if (far < d) {
        d = far;
        best = strip;
      }
    }
    if (best === null) throw new BoardFull();
    this.nets.set(best, net);
    return best;
  }
}

/** Orden de montaje en la placa: lo más conectado con lo ya puesto; en caso de duda, los chips. */
function order(parts: readonly BoardPart[], rails: ReadonlySet<string>): BoardPart[] {
  const netsOf = new Map(parts.map((p) => [p, new Set((p.fits[0]?.legs ?? []).map((l) => l.net).filter((n) => !rails.has(n) && !isFree(n)))] as const));
  const left = [...parts];
  const seen = new Set<string>();
  const out: BoardPart[] = [];
  while (left.length > 0) {
    let best = 0;
    let score = -1;
    left.forEach((p, i) => {
      const shared = [...(netsOf.get(p) ?? [])].filter((n) => seen.has(n)).length;
      const s = shared * 10 + (p.kind === 'chip' ? 15 : 0) + (p.fits[0]?.legs.length ?? 0) * 0.5;
      if (s > score) {
        score = s;
        best = i;
      }
    });
    const [next] = left.splice(best, 1);
    if (!next) break;
    out.push(next);
    for (const n of netsOf.get(next) ?? []) seen.add(n);
  }
  return out;
}

function pair(table: Table, from: readonly Hole[], to: readonly Hole[]): { readonly a: Hole; readonly b: Hole; readonly cost: number } {
  let best: { a: Hole; b: Hole; cost: number } | null = null;
  for (const a of from) for (const b of to) {
    const p = holePoint(a);
    const q = holePoint(b);
    const cost = distance(p, q) + 2.5 * table.crossings(p, q);
    if (!best || cost < best.cost) best = { a, b, cost };
  }
  if (!best) throw new BoardFull();
  return best;
}

interface Loose {
  readonly part: ExternalPart;
  readonly pin: string;
}

class Router {
  readonly wires: PlanWire[] = [];
  readonly rails = new Map<string, string>();

  constructor(
    private readonly table: Table,
    private readonly bench: Bench,
  ) {}

  private kind(net: string): WireKind {
    if (net === this.bench.ground) return 'ground';
    return this.bench.plus.includes(net) ? 'plus' : 'signal';
  }

  private add(net: string, a: WireEndPoint, b: WireEndPoint, extra: Partial<Pick<PlanWire, 'link' | 'level' | 'kind'>> = {}): void {
    for (const e of [a, b]) if (isHole(e)) this.table.take(e.hole);
    this.wires.push({ id: `w${this.wires.length + 1}`, net, kind: this.kind(net), a, b, ...extra });
  }

  /** Raíles que puede usar una red, en cada placa. */
  private railsOf(net: string): string[] {
    const [first, second] = this.bench.plus;
    const ids: RailId[] = net === this.bench.ground ? ['TN', 'BN'] : net === first ? (second === undefined ? ['TP', 'BP'] : ['TP']) : ['BP'];
    return Array.from({ length: this.table.model.count }, (_, b) => ids.map((r) => `${b}:${r}`)).flat();
  }

  route(): void {
    const strips = this.table.stripsByNet();
    const loose = new Map<string, Loose[]>();
    for (const part of this.bench.externals) for (const p of part.pins) loose.set(p.net, [...(loose.get(p.net) ?? []), { part, pin: p.id }]);
    const supply = [this.bench.ground, ...this.bench.plus].filter((n) => n !== undefined);
    const levels = new Set(this.bench.levels.map((l) => l.net));
    const railed = supply.filter((net) => {
      const levelled = this.bench.levels.some((l) => net === (l.high ? this.bench.plus[0] : this.bench.ground));
      // Entre dos cosas sueltas y nada más no hace falta pasar por la placa.
      return levelled || (strips.get(net) ?? []).length > 0 || (loose.get(net) ?? []).length > 1;
    });
    for (const net of railed) this.toRails(net, strips.get(net) ?? []);
    // Todo lo de fuera entra por el mismo lado: el que ya tiene más raíles en uso.
    const usedOn = (side: string) => railed.filter((net) => this.railsOf(net).some((r) => r.startsWith(`0:${side}`) && this.rails.get(r) === net)).length;
    // Las señales que vienen de fuera también tiran hacia su mitad de la placa.
    const signalsOn = (side: string) => [...loose.keys()].filter((net) => !supply.includes(net) && strips.get(net)?.[0]?.includes(`:${side}`)).length;
    const side = 2 * usedOn('B') + signalsOn('B') > 2 * usedOn('T') + signalsOn('T') ? 'B' : 'T';
    for (const net of railed) this.feed(net, loose.get(net) ?? [], side);
    const all = [...new Set([...strips.keys(), ...loose.keys()])].filter((n) => !supply.includes(n));
    // De izquierda a derecha, para que los cables se numeren en el orden en que se ven.
    const left = (net: string): number => Math.min(...(strips.get(net) ?? []).map((s) => stripHoles(this.table.model, s)[0]?.col ?? 0), 999);
    for (const net of all.sort((a, b) => left(a) - left(b))) this.signal(net, strips.get(net) ?? [], loose.get(net) ?? [], levels.has(net));
  }

  private toRails(net: string, strips: readonly string[]): void {
    const options = this.railsOf(net);
    for (const strip of strips) {
      let best: { a: Hole; b: Hole; rail: string; cost: number } | null = null;
      for (const rail of options) {
        const free = this.table.freeHoles(strip);
        const c = pair(this.table, free, this.table.freeHoles(rail));
        const cost = c.cost + (this.rails.has(rail) ? 0 : 3);
        if (!best || cost < best.cost) best = { ...c, rail, cost };
      }
      if (!best) throw new BoardFull();
      this.rails.set(best.rail, net);
      this.add(net, { hole: best.a }, { hole: best.b });
    }
  }

  /** Une entre sí los raíles de una red y les lleva lo que viene de fuera. */
  private feed(net: string, loose: readonly Loose[], side: string): void {
    const options = this.railsOf(net);
    const main = options.find((r) => r.startsWith(`0:${side}`)) ?? options[0] ?? '0:TN';
    if (loose.length > 0 || !options.some((r) => this.rails.has(r))) this.rails.set(main, net);
    this.linkRails(net, options);
    // Las fuentes entran por la izquierda, y los módulos por el otro lado.
    for (const l of loose) {
      const holes = this.table.freeHoles(main);
      const hole = l.part.role === 'supply' ? holes[0] : holes.at(-1);
      if (!hole) throw new BoardFull();
      this.add(net, { external: l.part.id, pin: l.pin }, { hole });
    }
  }

  private linkRails(net: string, options: readonly string[]): void {
    const used = options.filter((r) => this.rails.get(r) === net);
    for (let i = 1; i < used.length; i++) {
      // Por el borde derecho, fuera de las piezas.
      const a = this.table.freeHoles(used[i - 1] ?? '').at(-1);
      const b = this.table.freeHoles(used[i] ?? '').at(-1);
      if (!a || !b) throw new BoardFull();
      this.add(net, { hole: a }, { hole: b }, { link: true });
    }
  }

  private signal(net: string, own: readonly string[], loose: readonly Loose[], level: boolean): void {
    const extra = loose.length + (level ? 1 : 0);
    const [l1, l2] = loose;
    if (own.length === 0) {
      if (!level && loose.length < 2) return;
      if (!level && l1 && l2 && loose.length === 2) {
        this.add(net, { external: l1.part.id, pin: l1.pin }, { external: l2.part.id, pin: l2.pin });
        return;
      }
    }
    const strips = [...own];
    const room = (s: string): number => this.table.freeHoles(s).length;
    const enough = (): boolean => strips.length > 0 && strips.reduce((sum, s) => sum + room(s), 0) >= 2 * (strips.length - 1) + extra;
    while (!enough()) strips.push(this.table.hub(net, strips[0] ? holePoint(stripHoles(this.table.model, strips[0])[2] ?? { board: 0, row: 'c', col: 1 }) : undefined));
    // Las tiras con más sitio primero: así siempre queda un agujero donde enganchar la siguiente.
    const pending = strips.sort((a, b) => room(b) - room(a));
    const done = pending.splice(0, 1);
    while (pending.length > 0) {
      const most = room(pending[0] ?? '');
      let best: { a: Hole; b: Hole; strip: string; cost: number } | null = null;
      for (const strip of pending.filter((s) => room(s) === most)) for (const other of done) {
        if (room(other) === 0) continue;
        const c = pair(this.table, this.table.freeHoles(other), this.table.freeHoles(strip));
        if (!best || c.cost < best.cost) best = { ...c, strip };
      }
      if (!best) throw new BoardFull();
      this.add(net, { hole: best.a }, { hole: best.b });
      pending.splice(pending.indexOf(best.strip), 1);
      done.push(best.strip);
    }
    const outer = (): Hole => {
      const strip = done.reduce((a, b) => (room(b) > room(a) ? b : a), done[0] ?? '');
      const holes = this.table.freeHoles(strip);
      // El agujero más cercano al borde de la placa.
      const hole = strip.includes(':T') ? holes[0] : holes.at(-1);
      if (!hole) throw new BoardFull();
      return hole;
    };
    for (const l of loose) this.add(net, { external: l.part.id, pin: l.pin }, { hole: outer() });
    for (const l of this.bench.levels.filter((k) => k.net === net).slice(0, 1)) {
      const hole = outer();
      const railNet = l.high ? this.bench.plus[0] : this.bench.ground;
      const rails = [...this.rails].filter(([, n]) => n === railNet).map(([r]) => r);
      const best = pair(this.table, [hole], rails.flatMap((r) => this.table.freeHoles(r)));
      this.add(net, { hole }, { hole: best.b }, { kind: 'level', level: { ref: l.ref, high: l.high } });
    }
  }
}

function attempt(b: Bench, model: BoardModel, spacing: Spacing): BreadboardPlan {
  const table = new Table(model, b, spacing);
  for (const part of order(b.parts, new Set([...(b.ground === undefined ? [] : [b.ground]), ...b.plus]))) table.place(part);
  const router = new Router(table, b);
  router.route();
  return { board: model, bench: b, parts: table.placed, wires: router.wires, rails: router.rails };
}

/** Plan de montaje, o null si el circuito no cabe en cuatro placas. */
export function breadboardPlan(circuit: Circuit, resolve: Resolver, size: BoardSize | 'auto' = 'auto'): BreadboardPlan | null {
  const b = bench(circuit, resolve);
  const models = [...(size === 830 ? [] : [boardModel(400, 1)]), ...Array.from({ length: MAX_BOARDS }, (_, i) => boardModel(size === 400 ? 400 : 830, i + 1))];
  // Primero con aire entre las piezas; si no caben, apretadas; y si no, en una placa mayor.
  for (const model of models) for (const spacing of SPACINGS) {
    try {
      return attempt(b, model, spacing);
    } catch (e) {
      if (!(e instanceof BoardFull)) throw e;
    }
  }
  return null;
}

/**
 * Comprobación independiente, agujero a agujero: qué queda unido de verdad en la placa
 * frente a lo que pide el esquema. Devuelve los fallos (vacío si está bien).
 */
export function checkPlan(plan: BreadboardPlan): string[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    const p = parent.get(k);
    if (p === undefined || p === k) return k;
    const root = find(p);
    parent.set(k, root);
    return root;
  };
  const node = (e: WireEndPoint): string => (isHole(e) ? stripOf(e.hole) : `x:${e.external}:${e.pin}`);
  const problems: string[] = [];
  const used = new Set<string>();
  const occupy = (h: Hole): void => {
    const k = holeKey(h);
    if (used.has(k)) problems.push(`agujero repetido ${k}`);
    if (isRail(h.row) ? !railColumns(plan.board).includes(h.col) : h.col < 1 || h.col > plan.board.columns) problems.push(`agujero inexistente ${k}`);
    used.add(k);
  };
  const pins: { net: string; node: string }[] = [];
  for (const p of plan.parts) for (const l of p.legs) {
    occupy(l.hole);
    pins.push({ net: l.net, node: stripOf(l.hole) });
  }
  for (const p of plan.parts) for (const [a, b] of twins(p.legs)) parent.set(find(stripOf(a.hole)), find(stripOf(b.hole)));
  for (const w of plan.wires) {
    for (const e of [w.a, w.b]) if (isHole(e)) occupy(e.hole);
    if (w.kind !== 'level') parent.set(find(node(w.a)), find(node(w.b)));
  }
  for (const x of plan.bench.externals) for (const p of x.pins) pins.push({ net: p.net, node: `x:${x.id}:${p.id}` });
  const netAt = new Map<string, string>();
  const rootOf = new Map<string, string>();
  for (const { net, node: n } of pins) {
    const root = find(n);
    const other = netAt.get(root);
    if (other !== undefined && other !== net) problems.push(`corto entre ${other} y ${net}`);
    netAt.set(root, net);
    const first = rootOf.get(net);
    if (first !== undefined && first !== root) problems.push(`la red ${net} queda partida`);
    rootOf.set(net, root);
  }
  return problems;
}
