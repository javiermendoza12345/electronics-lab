import type { Point } from '../../../stores/circuit/geometry';

/**
 * Distancias entre piezas de cobre, en mm. Las placas importadas tienen miles de pistas y zonas
 * de miles de lados, así que solo se miden las que están cerca: los lados se reparten en una
 * cuadrícula y cada uno se compara con los de sus casillas.
 */

/** Cobre redondeado: un segmento (o un punto) con su radio, o uno o varios polígonos. */
export interface CopperShape {
  readonly a: Point;
  readonly b: Point;
  readonly r: number;
  readonly polys?: readonly (readonly Point[])[];
  readonly net: string;
  readonly name: string;
  readonly layers: readonly string[];
}

export interface CopperPair {
  readonly i: number;
  readonly j: number;
  /** Separación en mm; negativa si se tocan. */
  readonly gap: number;
  readonly at: Point;
}

export const free = (net: string): boolean => net.startsWith('nc:');
/** Dibujo de cobre de una huella, que puede tocar sus pads. */
const art = (net: string): boolean => net === 'nc:dibujo';
/** Dos cobres que da igual que se toquen. */
const harmless = (a: string, b: string): boolean => (free(a) && free(b)) || art(a) || art(b);

export function pointSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
}

/** Distancia entre dos segmentos; 0 si se cruzan. */
export function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}

/** Lados de una forma: el propio segmento o los de sus polígonos. */
export const edgesOf = (s: CopperShape): (readonly [Point, Point])[] => (s.polys ? s.polys.flatMap((p) => p.map((a, i) => [a, p[(i + 1) % p.length] as Point] as const)) : [[s.a, s.b]]);

/** Punto dentro de un polígono, con sus lados repartidos en franjas para no recorrerlos todos. */
export class Region {
  private readonly bands = new Map<number, (readonly [Point, Point])[]>();
  constructor(polygon: readonly Point[]) {
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length] as Point;
      for (let y = Math.floor(Math.min(a.y, b.y)); y <= Math.floor(Math.max(a.y, b.y)); y++) {
        const band = this.bands.get(y);
        if (band) band.push([a, b]);
        else this.bands.set(y, [[a, b]]);
      }
    });
  }

  has(p: Point): boolean {
    let odd = false;
    for (const [a, b] of this.bands.get(Math.floor(p.y)) ?? []) if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
    return odd;
  }
}

interface Edge {
  readonly item: number;
  readonly a: Point;
  readonly b: Point;
  readonly r: number;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** Parejas de cobre en una misma capa a menos de `reach` mm (o tocándose). */
export function closePairs(shapes: readonly CopperShape[], reach: number): CopperPair[] {
  const found = new Map<number, CopperPair>();
  const n = shapes.length;
  const note = (i: number, j: number, gap: number, at: Point): void => {
    const [p, q] = i < j ? [i, j] : [j, i];
    const k = p * n + q;
    const known = found.get(k);
    if (!known || gap < known.gap) found.set(k, { i: p, j: q, gap, at });
  };
  const layers = new Set(shapes.flatMap((s) => s.layers));
  const CELL = Math.max(0.5, reach);
  for (const layer of layers) {
    const cells = new Map<number, Edge[]>();
    shapes.forEach((s, item) => {
      if (!s.layers.includes(layer)) return;
      for (const [a, b] of edgesOf(s)) {
        const edge: Edge = { item, a, b, r: s.r, x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
        const grow = s.r + reach / 2;
        const [x0, x1] = [Math.floor((edge.x0 - grow) / CELL), Math.floor((edge.x1 + grow) / CELL)];
        const [y0, y1] = [Math.floor((edge.y0 - grow) / CELL), Math.floor((edge.y1 + grow) / CELL)];
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) {
            // Un tramo largo en diagonal solo ocupa las casillas por las que pasa.
            if (x1 > x0 && y1 > y0 && pointSegment({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL }, a, b) > grow + CELL * 0.71) continue;
            const key = x * 100_003 + y;
            const cell = cells.get(key);
            if (!cell) cells.set(key, [edge]);
            else {
              for (const o of cell) {
                if (o.item === item) continue;
                const q = shapes[o.item] as CopperShape;
                if (harmless(q.net, s.net)) continue;
                const near = reach + s.r + o.r;
                if (edge.x0 > o.x1 + near || o.x0 > edge.x1 + near || edge.y0 > o.y1 + near || o.y0 > edge.y1 + near) continue;
                // Si ya se sabe que se tocan, da igual cuánto.
                if ((found.get(item < o.item ? item * n + o.item : o.item * n + item)?.gap ?? 0) < -1e-6) continue;
                const d = segmentDistance(a, b, o.a, o.b);
                const gap = d === 0 ? Math.min(-1e-3, -s.r - o.r) : d - s.r - o.r;
                if (gap < reach) note(item, o.item, gap, pointSegment(a, o.a, o.b) <= pointSegment(b, o.a, o.b) ? a : b);
              }
              cell.push(edge);
            }
          }
      }
    });
    // Lo que queda del todo dentro de un polígono no roza ninguno de sus lados.
    shapes.forEach((s, i) => {
      if (!s.polys || !s.layers.includes(layer)) return;
      for (const poly of s.polys) {
        const region = new Region(poly);
        let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const p of poly) [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)];
        shapes.forEach((q, j) => {
          if (i === j || !q.layers.includes(layer) || harmless(q.net, s.net)) return;
          // Un punto del cobre; el centro de un pad con hueco podría no serlo.
          for (const p of q.polys ? q.polys.map((x) => x[0] as Point) : [q.a]) if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1 && region.has(p)) note(i, j, Math.min(-1e-3, -s.r - q.r), p);
        });
      }
    });
  }
  return [...found.values()].sort((a, b) => a.i - b.i || a.j - b.j);
}
