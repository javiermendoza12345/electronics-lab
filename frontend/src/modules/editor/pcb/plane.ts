import type { Point, Rect } from '../../../stores/circuit/geometry';
import type { PcbPad, PcbSegment, PcbVia } from './layout';

/**
 * Plano de tierra de la cara de abajo: rellena de cobre lo que dejan libre las demás redes.
 *
 * Se calcula sobre una trama de 0,2 mm como si se pintara con un pincel redondo: cada celda
 * activa es un sitio donde cabe el centro del pincel sin acercarse a otra red ni al borde.
 * Así no quedan hilos de cobre más finos que el pincel. Las zonas a las que no llega ninguna
 * patilla de tierra (islas muertas) se descartan.
 *
 * Los pads de tierra se unen con cuatro radios (alivio térmico): un pad hundido en el cobre
 * macizo se lleva el calor del soldador y no hay quien lo suelde.
 */

const PITCH_MM = 2.54;
const CELL = 0.2;
/** Ancho del pincel y de los radios de los pads. */
export const PLANE_BRUSH_MM = 0.4;
/** Hueco entre el pad y el relleno. */
const THERMAL_GAP = 0.4;
const CHAMFER_MM = 3;

export interface GroundPlane {
  /** Pasadas horizontales del pincel (extremos de su centro), en unidades de rejilla. */
  readonly runs: readonly { readonly a: Point; readonly b: Point }[];
  /** Radios que unen los pads con el relleno. */
  readonly spokes: readonly { readonly a: Point; readonly b: Point }[];
  /** Cobre de tierra (pads, pistas y vías) que toca cada zona del relleno. */
  readonly groups: readonly { readonly island: number; readonly points: readonly Point[] }[];
  /** Zona del relleno (1, 2…) que hay en un punto; 0 si no hay cobre. */
  islandAt(p: Point): number;
}

interface PlaneInput {
  readonly pads: readonly PcbPad[];
  readonly traces: readonly PcbSegment[];
  readonly vias: readonly PcbVia[];
  readonly board: Rect;
  readonly net: string;
  readonly gap: number;
  readonly edge: number;
}

export function groundPlane({ pads, traces, vias, board, net, gap, edge }: PlaneInput): GroundPlane {
  const width = board.width * PITCH_MM;
  const height = board.height * PITCH_MM;
  const w = Math.floor(width / CELL) + 1;
  const h = Math.floor(height / CELL) + 1;
  const mm = (p: Point): Point => ({ x: (p.x - board.x) * PITCH_MM, y: (p.y - board.y) * PITCH_MM });
  const units = (x: number, y: number): Point => ({ x: board.x + x / PITCH_MM, y: board.y + y / PITCH_MM });
  const cellAt = (p: Point): number => {
    const x = Math.round(p.x / CELL);
    const y = Math.round(p.y / CELL);
    return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
  };

  const half = PLANE_BRUSH_MM / 2;
  /** Celdas donde el pincel se acercaría demasiado a otra red o al borde. */
  const foe = new Uint8Array(w * h);
  /** Celdas ocupadas por el hueco de los alivios térmicos. */
  const relief = new Uint8Array(w * h);
  /** Marca lo que queda a menos de `r` mm del segmento a-b (horizontal o vertical). */
  const stamp = (map: Uint8Array, a: Point, b: Point, r: number) => {
    const [x0, x1, y0, y1] = [Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.y, b.y), Math.max(a.y, b.y)];
    for (let y = Math.max(0, Math.floor((y0 - r) / CELL)); y <= Math.min(h - 1, Math.ceil((y1 + r) / CELL)); y++)
      for (let x = Math.max(0, Math.floor((x0 - r) / CELL)); x <= Math.min(w - 1, Math.ceil((x1 + r) / CELL)); x++) {
        const dx = Math.max(x0 - x * CELL, 0, x * CELL - x1);
        const dy = Math.max(y0 - y * CELL, 0, y * CELL - y1);
        if (dx * dx + dy * dy < r * r) map[y * w + x] = 1;
      }
  };
  const inset = edge + half;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = x * CELL;
      const py = y * CELL;
      if (px < inset || py < inset || px > width - inset || py > height - inset || px + py < CHAMFER_MM + inset * Math.SQRT2) foe[y * w + x] = 1;
    }
  const bottom = traces.filter((s) => s.layer !== 'top');
  for (const s of bottom) if (s.net !== net) stamp(foe, mm(s.a), mm(s.b), (s.width ?? 1) / 2 + gap + half);
  for (const v of vias) if (v.net !== net) stamp(foe, mm(v), mm(v), v.diameter / 2 + gap + half);
  for (const p of pads) {
    if (p.net === net) stamp(relief, mm(p), mm(p), p.diameter / 2 + THERMAL_GAP + half);
    else stamp(foe, mm(p), mm(p), p.diameter / 2 + gap + half);
  }

  // Zonas conectadas del relleno.
  const label = new Int32Array(w * h);
  let islands = 0;
  const stack: number[] = [];
  const visit = (i: number) => {
    if (foe[i] || relief[i] || label[i]) return;
    label[i] = islands;
    stack.push(i);
  };
  for (let i = 0; i < w * h; i++) {
    if (foe[i] || relief[i] || label[i]) continue;
    islands++;
    visit(i);
    for (let c = stack.pop(); c !== undefined; c = stack.pop()) {
      const x = c % w;
      if (x > 0) visit(c - 1);
      if (x < w - 1) visit(c + 1);
      if (c >= w) visit(c - w);
      if (c < w * (h - 1)) visit(c + w);
    }
  }

  const touching = new Map<number, Point[]>();
  const attach = (island: number, p: Point) => {
    const list = touching.get(island);
    if (list) list.push(p);
    else touching.set(island, [p]);
  };
  const spokes: { a: Point; b: Point }[] = [];
  for (const p of pads) {
    if (p.net !== net) continue;
    const c = mm(p);
    const reach = p.diameter / 2 + THERMAL_GAP + half + CELL;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const end = { x: c.x + dx * reach, y: c.y + dy * reach };
      const cell = cellAt(end);
      const island = cell < 0 ? 0 : (label[cell] as number);
      if (island === 0) continue;
      // El radio tampoco puede acercarse a otra red por el camino.
      let clear = true;
      for (let d = p.diameter / 2; d < reach; d += CELL / 2) {
        const i = cellAt({ x: c.x + dx * d, y: c.y + dy * d });
        if (i < 0 || foe[i]) clear = false;
      }
      if (!clear) continue;
      spokes.push({ a: { x: p.x, y: p.y }, b: units(end.x, end.y) });
      attach(island, { x: p.x, y: p.y });
    }
  }
  for (const v of vias) {
    const cell = cellAt(mm(v));
    if (v.net === net && cell >= 0 && label[cell]) attach(label[cell] as number, { x: v.x, y: v.y });
  }
  for (const s of bottom) {
    if (s.net !== net) continue;
    const a = mm(s.a);
    const b = mm(s.b);
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / CELL);
    const seen = new Set<number>();
    for (let i = 0; i <= n; i++) {
      const cell = cellAt({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
      const island = cell < 0 ? 0 : (label[cell] as number);
      if (island > 0 && !seen.has(island)) attach(island, s.a);
      seen.add(island);
    }
  }

  const runs: { a: Point; b: Point }[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const island = label[y * w + x] as number;
      if (!touching.has(island)) continue;
      let end = x;
      while (end + 1 < w && label[y * w + end + 1] === island) end++;
      runs.push({ a: units(x * CELL, y * CELL), b: units(end * CELL, y * CELL) });
      x = end;
    }
  return {
    runs,
    spokes,
    groups: [...touching].map(([island, points]) => ({ island, points })),
    islandAt: (p) => {
      const cell = cellAt(mm(p));
      const island = cell < 0 ? 0 : (label[cell] as number);
      return touching.has(island) ? island : 0;
    },
  };
}
