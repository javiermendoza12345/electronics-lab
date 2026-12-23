import type { LogicNode, Synthesis } from '@elab/digital';
import { cellsOf } from '../assistant/route';
import type { Point } from '../stores/circuit/geometry';

/**
 * Dibujo por niveles de una red de compuertas: entradas a la izquierda, cada compuerta en la
 * columna siguiente a la última que necesita y las sondas a la derecha. Entre columnas hay un
 * canal donde cada conexión tiene su propia vertical, así que siempre caben todos los cables
 * sin buscar caminos ni recurrir a etiquetas.
 */

export type ItemKind = 'input' | 'zero' | 'not' | 'gate' | 'probe' | 'pass';

export interface LayoutPin {
  readonly item: number;
  /** Entrada 0 o 1 de una compuerta; -1 es la salida. */
  readonly input: number;
}

export interface PlacedItem {
  readonly kind: ItemKind;
  /** Nodo de la red (el que atraviesa, en un paso) o índice de la salida, en una sonda. */
  readonly source: number;
  /** Esquina de referencia: el primer terminal de la izquierda (o el origen del símbolo). */
  readonly at: Point;
}

export interface LayoutWire {
  readonly node: number;
  readonly from: Point;
  readonly to: LayoutPin;
  readonly path: readonly Point[];
}

export interface Layout {
  readonly items: readonly PlacedItem[];
  /** Cables en orden: cada uno sale del terminal de su nodo o de un punto ya cableado de él. */
  readonly wires: readonly LayoutWire[];
}

interface Shape {
  /** Espacio que ocupa por encima y por debajo de su primer terminal, con rótulos. */
  readonly above: number;
  readonly below: number;
  readonly width: number;
  readonly inputs: readonly number[];
  readonly output: number;
}

const SHAPES: Readonly<Record<ItemKind, Shape>> = {
  input: { above: 3, below: 3, width: 4, inputs: [], output: 0 },
  zero: { above: 1, below: 3, width: 4, inputs: [], output: 0 },
  not: { above: 3, below: 2, width: 6, inputs: [0], output: 0 },
  gate: { above: 3, below: 4, width: 6, inputs: [0, 2], output: 1 },
  probe: { above: 3, below: 3, width: 3, inputs: [0], output: 0 },
  // Una conexión que salta una columna: solo ocupa su línea.
  pass: { above: 0, below: 1, width: 0, inputs: [0], output: 0 },
};
/** Aire entre una columna y la primera vertical del canal. */
const MARGIN = 2;
/** Con pocas verticales se separan más, para leerlas mejor. */
const WIDE_TRACKS = 6;

interface Item {
  readonly kind: ItemKind;
  readonly source: number;
  /** Nodo que llega a cada entrada. */
  readonly from: readonly number[];
  y: number;
}

const kindOf = (node: LogicNode): ItemKind => {
  if (node.kind !== 'gate') return node.kind;
  return node.from.length === 1 ? 'not' : 'gate';
};

/** `inputs`: cuántas entradas se dibujan, aunque alguna no se use. */
export function layoutNetwork(network: Pick<Synthesis, 'nodes' | 'outputs'>, inputs: number): Layout {
  const { nodes, outputs } = network;
  const level: number[] = [];
  for (const n of nodes) level.push(n.kind === 'gate' ? 1 + Math.max(...n.from.map((f) => level[f] ?? 0)) : 0);
  const last = 1 + Math.max(0, ...level);

  const columns: Item[][] = Array.from({ length: last + 1 }, () => []);
  const used = new Map(nodes.flatMap((n, i) => (n.kind === 'input' ? [[n.variable, i] as const] : [])));
  // Una entrada sin usar no tiene nodo: se guarda en negativo para no confundirla con uno.
  for (let v = 0; v < inputs; v++) columns[0]?.push({ kind: 'input', source: used.get(v) ?? -1 - v, from: [], y: 0 });
  nodes.forEach((n, i) => {
    if (n.kind !== 'input') columns[level[i] ?? 0]?.push({ kind: kindOf(n), source: i, from: n.kind === 'gate' ? n.from : [], y: 0 });
  });
  outputs.forEach((o, i) => columns[last]?.push({ kind: 'probe', source: i, from: [o.node], y: 0 }));
  const reach = [...level];
  columns.forEach((items, c) => items.forEach((it) => it.from.forEach((f) => (reach[f] = Math.max(reach[f] ?? 0, c)))));
  nodes.forEach((_, i) => {
    for (let c = (level[i] ?? 0) + 1; c < (reach[i] ?? 0); c++) columns[c]?.push({ kind: 'pass', source: i, from: [i], y: 0 });
  });

  columns.forEach((items, c) => (c === 0 ? stack(items, new Map()) : stack(items, exits(columns[c - 1] ?? []))));
  return trace(columns);
}

/** Altura a la que sale cada nodo de una columna. */
const exits = (items: readonly Item[]): Map<number, number> => new Map(items.flatMap((it) => (it.kind === 'probe' ? [] : [[it.source, it.y + SHAPES[it.kind].output] as const])));

/**
 * Ordena una columna por la altura media de lo que le llega y la coloca lo más cerca posible,
 * sin solapes. Un terminal nunca queda a la altura de la salida de otro nodo: en el canal, sus
 * dos horizontales podrían pisarse.
 */
function stack(items: Item[], arriving: ReadonlyMap<number, number>): void {
  const wanted = new Map(
    items.map((it) => {
      const { inputs } = SHAPES[it.kind];
      const ideal = it.from.map((f, i) => (arriving.get(f) ?? 0) - (inputs[i] ?? 0));
      return [it, ideal.length > 0 ? ideal.reduce((a, b) => a + b, 0) / ideal.length : 0];
    }),
  );
  if (arriving.size > 0) items.sort((a, b) => (wanted.get(a) ?? 0) - (wanted.get(b) ?? 0));
  const offsets: number[] = [];
  items.forEach((it, i) => {
    const prev = items[i - 1];
    offsets.push(prev ? (offsets[i - 1] ?? 0) + SHAPES[prev.kind].below + SHAPES[it.kind].above : 0);
  });
  const ideal = nonDecreasing(items.map((it, i) => (wanted.get(it) ?? 0) - (offsets[i] ?? 0)));
  let floor = -Infinity;
  items.forEach((it, i) => {
    const { above, below, inputs } = SHAPES[it.kind];
    it.y = Math.max(Math.round((ideal[i] ?? 0) + (offsets[i] ?? 0)), floor + above);
    const clashes = (): boolean => it.from.some((f, k) => [...arriving].some(([node, y]) => node !== f && y === it.y + (inputs[k] ?? 0)));
    while (clashes()) it.y++;
    floor = it.y + below;
  });
}

/** Sucesión creciente más parecida a la dada (regresión isotónica por bloques). */
function nonDecreasing(values: readonly number[]): number[] {
  const blocks: { sum: number; count: number }[] = [];
  for (const v of values) {
    let block = { sum: v, count: 1 };
    for (let prev = blocks.at(-1); prev && prev.sum / prev.count > block.sum / block.count; prev = blocks.at(-1)) {
      blocks.pop();
      block = { sum: prev.sum + block.sum, count: prev.count + block.count };
    }
    blocks.push(block);
  }
  return blocks.flatMap((b) => Array.from({ length: b.count }, () => b.sum / b.count));
}

/** Conexión dentro de un canal: entra a una altura y sale a varias. */
interface Bundle {
  readonly node: number;
  readonly enter: number;
  readonly leave: readonly number[];
}

function bundlesOf(left: readonly Item[], right: readonly Item[]): Bundle[] {
  return [...exits(left)].flatMap(([node, enter]) => {
    const leave = right.flatMap((it) => it.from.flatMap((f, k) => (f === node ? [it.y + (SHAPES[it.kind].inputs[k] ?? 0)] : [])));
    return leave.length > 0 ? [{ node, enter, leave }] : [];
  });
}

/** Cruces si la vertical de `a` queda a la izquierda de la de `b`. */
function crossings(a: Bundle, b: Bundle): number {
  const inside = (y: number, s: Bundle): boolean => y > Math.min(s.enter, ...s.leave) && y < Math.max(s.enter, ...s.leave);
  return a.leave.filter((y) => inside(y, b)).length + (inside(b.enter, a) ? 1 : 0);
}

/** Orden de las verticales de un canal, intercambiando vecinas mientras haya menos cruces. */
function orderTracks(bundles: readonly Bundle[]): Bundle[] {
  const order = bundles.filter((b) => b.leave.some((y) => y !== b.enter));
  for (let pass = 0; pass < order.length; pass++) {
    let swapped = false;
    for (let i = 0; i + 1 < order.length; i++) {
      const a = order[i] as Bundle;
      const b = order[i + 1] as Bundle;
      if (crossings(b, a) >= crossings(a, b)) continue;
      order[i] = b;
      order[i + 1] = a;
      swapped = true;
    }
    if (!swapped) break;
  }
  return order;
}

function trace(columns: readonly (readonly Item[])[]): Layout {
  /** Abscisa de la columna y de la vertical de cada nodo en el canal que la sigue. */
  const lefts: number[] = [];
  const tracks: Map<number, number>[] = [];
  let x = 0;
  columns.forEach((items, c) => {
    lefts.push(x);
    x += Math.max(0, ...items.map((it) => SHAPES[it.kind].width));
    const order = orderTracks(bundlesOf(items, columns[c + 1] ?? []));
    const pitch = order.length <= WIDE_TRACKS ? 2 : 1;
    tracks.push(new Map(order.map((b, i) => [b.node, x + MARGIN + i * pitch])));
    x += 2 * MARGIN + Math.max(0, order.length - 1) * pitch;
  });

  const items: PlacedItem[] = [];
  const wires: LayoutWire[] = [];
  /** Celdas ya cableadas de cada nodo y el camino hasta donde llega en la columna actual. */
  const wired = new Map<number, Set<string>>();
  const paths = new Map<number, Point[]>();
  const cell = (p: Point): string => `${p.x},${p.y}`;

  columns.forEach((column, c) => {
    const left = lefts[c] ?? 0;
    const arrive = (node: number, y: number): Point[] => {
      const before = paths.get(node) ?? [];
      const at = before.at(-1) ?? { x: left, y };
      const turn = tracks[c - 1]?.get(node);
      return [...before, ...(at.y === y || turn === undefined ? [] : [{ x: turn, y: at.y }, { x: turn, y }]), { x: left, y }];
    };
    const next = new Map<number, Point[]>();
    for (const it of column) {
      const shape = SHAPES[it.kind];
      const index = items.push({ kind: it.kind, source: it.source, at: { x: left, y: it.y } }) - 1;
      const right = left + Math.max(0, ...column.map((o) => SHAPES[o.kind].width));
      if (it.kind === 'pass') next.set(it.source, [...arrive(it.source, it.y), { x: right, y: it.y }]);
      else if (it.kind !== 'probe') next.set(it.source, [{ x: left + shape.width, y: it.y + shape.output }]);
      if (it.kind === 'pass') continue;
      it.from.forEach((node, k) => {
        const path = branch(arrive(node, it.y + (shape.inputs[k] ?? 0)), wired.get(node), cell);
        const cells = wired.get(node) ?? new Set<string>();
        wired.set(node, cells);
        cellsOf(path).forEach((p) => cells.add(cell(p)));
        wires.push({ node, from: path[0] ?? { x: left, y: it.y }, to: { item: index, input: k }, path });
      });
    }
    paths.clear();
    next.forEach((path, node) => paths.set(node, path));
  });
  return { items, wires };
}

/** Parte del camino que aún no está cableada, desde la última celda que ya lo está, sin puntos intermedios. */
function branch(path: readonly Point[], wired: ReadonlySet<string> | undefined, cell: (p: Point) => string): Point[] {
  const cells = cellsOf(path).filter((p, i, all) => i === 0 || p.x !== all[i - 1]?.x || p.y !== all[i - 1]?.y);
  const from = wired ? cells.findLastIndex((p) => wired.has(cell(p))) : 0;
  return cells.slice(Math.max(0, from)).filter((p, i, all) => {
    const a = all[i - 1];
    const b = all[i + 1];
    return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}
