import type { Mm } from './reader';
import { atom, child, isList, number, type Sexpr } from './sexpr';

/**
 * Formas de una placa de KiCad (líneas, arcos, círculos, pads) convertidas en polilíneas y
 * polígonos, en milímetros y con la «y» hacia abajo, como en el archivo.
 */

/** Lados con los que se dibuja un círculo completo: el error es menor del 0,2 % del radio. */
const CIRCLE = 48;
const TURN = 2 * Math.PI;

export const mmAt = (n: Sexpr[] | undefined): Mm => ({ x: number(n, 1), y: number(n, 2) });

/** Giro de KiCad: grados en contra del reloj, tal como se ve en pantalla. */
export function rotator(degrees: number): (p: Mm) => Mm {
  const a = (degrees * Math.PI) / 180;
  // Los ángulos rectos, exactos: son casi todos y evitan decimales sobrantes.
  const quarter = Number.isInteger(degrees / 90);
  const [c, s] = quarter ? [Math.round(Math.cos(a)), Math.round(Math.sin(a))] : [Math.cos(a), Math.sin(a)];
  return (p) => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s });
}

/** Arco de centro `c` desde `a`, barriendo `sweep` radianes. */
function sweepArc(c: Mm, a: Mm, sweep: number): Mm[] {
  const r = Math.hypot(a.x - c.x, a.y - c.y);
  const from = Math.atan2(a.y - c.y, a.x - c.x);
  const n = Math.max(2, Math.ceil((Math.abs(sweep) / TURN) * CIRCLE));
  return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? a : { x: c.x + r * Math.cos(from + (sweep * i) / n), y: c.y + r * Math.sin(from + (sweep * i) / n) }));
}

/** Arco que pasa por tres puntos (o la recta, si están alineados). */
export function arcThrough(a: Mm, m: Mm, b: Mm): Mm[] {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-9) return [a, b];
  const sq = (p: Mm): number => p.x * p.x + p.y * p.y;
  const c = { x: (sq(a) * (m.y - b.y) + sq(m) * (b.y - a.y) + sq(b) * (a.y - m.y)) / d, y: (sq(a) * (b.x - m.x) + sq(m) * (a.x - b.x) + sq(b) * (m.x - a.x)) / d };
  const angle = (p: Mm): number => Math.atan2(p.y - c.y, p.x - c.x);
  const from = angle(a);
  const ccw = (p: Mm): number => (((angle(p) - from) % TURN) + TURN) % TURN;
  const sweep = ccw(m) <= ccw(b) ? ccw(b) : ccw(b) - TURN;
  return [...sweepArc(c, a, sweep).slice(0, -1), b];
}

export const circlePoints = (c: Mm, r: number): Mm[] => Array.from({ length: CIRCLE }, (_, i) => ({ x: c.x + r * Math.cos((i / CIRCLE) * TURN), y: c.y + r * Math.sin((i / CIRCLE) * TURN) }));

/** Rectángulo centrado en el origen con las esquinas redondeadas. */
function roundRect(w: number, h: number, r: number): Mm[] {
  // Una esquina pequeña no necesita tantos lados como un círculo entero.
  const n = 2 * r >= Math.min(w, h) - 1e-9 ? CIRCLE / 4 : 5;
  const corners = [[w / 2 - r, h / 2 - r, 0], [r - w / 2, h / 2 - r, 1], [r - w / 2, r - h / 2, 2], [w / 2 - r, r - h / 2, 3]] as const;
  return corners.flatMap(([x, y, q]) => (r <= 0 ? [{ x, y }] : Array.from({ length: n + 1 }, (_, i) => ({ x: x + r * Math.cos(((q + i / n) * Math.PI) / 2), y: y + r * Math.sin(((q + i / n) * Math.PI) / 2) }))));
}

/** Contorno de un trazo grueso de `a` a `b` con las puntas redondas. */
export function capsule(a: Mm, b: Mm, r: number): Mm[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const u = len === 0 ? { x: 1, y: 0 } : { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  return roundRect(len + 2 * r, 2 * r, r).map((p) => ({ x: mid.x + p.x * u.x - p.y * u.y, y: mid.y + p.x * u.y + p.y * u.x }));
}

/** Puntos de un `(pts (xy …) (arc …))`. */
export const ptsOf = (n: Sexpr[] | undefined): Mm[] =>
  (n ?? []).flatMap((p) => {
    if (isList(p, 'xy')) return [mmAt(p)];
    if (isList(p, 'arc')) return arcThrough(mmAt(child(p, 'start')), mmAt(child(p, 'mid')), mmAt(child(p, 'end')));
    return [];
  });

export interface Drawing {
  readonly pts: readonly Mm[];
  readonly close: boolean;
  readonly fill: boolean;
  readonly width: number;
}

/** Curva de Bézier de cuatro puntos. */
const bezier = ([a, b, c, d]: readonly Mm[]): Mm[] =>
  !a || !b || !c || !d
    ? []
    : Array.from({ length: 25 }, (_, i) => {
        const v = i / 24;
        const [k0, k1, k2, k3] = [(1 - v) ** 3, 3 * v * (1 - v) ** 2, 3 * v * v * (1 - v), v ** 3];
        return { x: k0 * a.x + k1 * b.x + k2 * c.x + k3 * d.x, y: k0 * a.y + k1 * b.y + k2 * c.y + k3 * d.y };
      });

const strokeOf = (n: Sexpr[]): number => number(child(child(n, 'stroke'), 'width') ?? child(n, 'width'));
/** `(fill yes)`, `(fill solid)`; en los polígonos antiguos, sin decir nada, van rellenos. */
function filled(n: Sexpr[], implied: boolean): boolean {
  const f = child(n, 'fill');
  return f ? ['yes', 'solid'].includes(atom(f) ?? '') : implied;
}

/** Una figura `gr_…` o `fp_…` (o una primitiva de un pad) como polilínea, o null si es otra cosa. */
export function drawingOf(n: Sexpr[]): Drawing | null {
  const width = strokeOf(n);
  const [start, end] = [mmAt(child(n, 'start')), mmAt(child(n, 'end'))];
  switch (String(n[0]).replace(/^(gr|fp)_/, '')) {
    case 'line':
      return { pts: [start, end], close: false, fill: false, width };
    case 'arc': {
      const mid = child(n, 'mid');
      // Hasta KiCad 5, `start` era el centro, `end` el principio y `angle` el recorrido.
      const pts = mid ? arcThrough(start, mmAt(mid), end) : sweepArc(start, end, (number(child(n, 'angle')) * Math.PI) / 180);
      return { pts, close: false, fill: false, width };
    }
    case 'circle': {
      const c = mmAt(child(n, 'center'));
      return { pts: circlePoints(c, Math.hypot(end.x - c.x, end.y - c.y)), close: true, fill: filled(n, false), width };
    }
    case 'rect':
      return { pts: [start, { x: end.x, y: start.y }, end, { x: start.x, y: end.y }], close: true, fill: filled(n, false), width };
    case 'poly':
      return { pts: ptsOf(child(n, 'pts')), close: true, fill: filled(n, true), width };
    case 'curve':
      return { pts: bezier(ptsOf(child(n, 'pts'))), close: false, fill: false, width };
    default:
      return null;
  }
}

/** Polígonos de cobre de una figura: su interior, si va rellena, y su trazo. */
export function solidOf(d: Drawing): Mm[][] {
  const out: Mm[][] = d.fill && d.pts.length > 2 ? [[...d.pts]] : [];
  if (d.width > 0) {
    const pts = d.close ? [...d.pts, d.pts[0] as Mm] : d.pts;
    for (let i = 0; i + 1 < pts.length; i++) out.push(capsule(pts[i] as Mm, pts[i + 1] as Mm, d.width / 2));
  }
  return out;
}

const CORNERS = ['top_left', 'top_right', 'bottom_right', 'bottom_left'] as const;

/** Rectángulo con chaflán en las esquinas indicadas y redondeo en el resto. */
function chamfered(w: number, h: number, r: number, cut: number, corners: ReadonlySet<string>): Mm[] {
  const signs = { top_left: [-1, -1], top_right: [1, -1], bottom_right: [1, 1], bottom_left: [-1, 1] } as const;
  return CORNERS.flatMap((name, i): Mm[] => {
    const [sx, sy] = signs[name];
    const at = (dx: number, dy: number): Mm => ({ x: sx * (w / 2 - dx), y: sy * (h / 2 - dy) });
    // En las esquinas pares se llega por el lado vertical; en las impares, por el horizontal.
    const pair = (d: number): Mm[] => (i % 2 === 0 ? [at(0, d), at(d, 0)] : [at(d, 0), at(0, d)]);
    if (corners.has(name)) return pair(cut);
    if (r <= 0) return [at(0, 0)];
    const [a, b] = pair(r) as [Mm, Mm];
    const c = at(r, r);
    const k = r * Math.SQRT1_2;
    return arcThrough(a, { x: c.x + sx * k, y: c.y + sy * k }, b);
  });
}

/** Cobre de un pad en su propio marco (sin girar), centrado en su posición. */
export function padShape(pad: Sexpr[]): Mm[][] {
  const kind = atom(pad, 3);
  const size = child(pad, 'size');
  const [w, h] = [number(size, 1), number(size, 2) || number(size, 1)];
  const offset = mmAt(child(child(pad, 'drill'), 'offset'));
  const move = (pts: readonly Mm[]): Mm[] => pts.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
  if (kind === 'custom') {
    const anchor = atom(child(child(pad, 'options'), 'anchor')) === 'rect' ? roundRect(w, h, 0) : roundRect(w, w, w / 2);
    const extra = (child(pad, 'primitives') ?? []).flatMap((p) => {
      const d = isList(p) ? drawingOf(p) : null;
      return d ? solidOf(d) : [];
    });
    return [anchor, ...extra].map(move);
  }
  if (w <= 0 || h <= 0) return [];
  const ratio = Math.min(0.5, number(child(pad, 'roundrect_rratio')));
  if (kind === 'circle') return [move(roundRect(w, w, w / 2))];
  if (kind === 'oval') return [move(roundRect(w, h, Math.min(w, h) / 2))];
  if (kind === 'trapezoid') {
    // KiCad guarda (dy, dx): cuánto se abre cada lado respecto al rectángulo.
    const delta = child(pad, 'rect_delta');
    const [dy, dx] = [number(delta, 1) / 2, number(delta, 2) / 2];
    return [move([{ x: -w / 2 - dx, y: h / 2 + dy }, { x: w / 2 + dx, y: h / 2 - dy }, { x: w / 2 - dx, y: -h / 2 + dy }, { x: -w / 2 + dx, y: -h / 2 - dy }])];
  }
  const corners = child(pad, 'chamfer');
  if (corners && kind === 'roundrect') return [move(chamfered(w, h, ratio * Math.min(w, h), number(child(pad, 'chamfer_ratio')) * Math.min(w, h), new Set(corners.slice(1).map(String))))];
  return [move(roundRect(w, h, kind === 'roundrect' ? ratio * Math.min(w, h) : 0))];
}

export const area = (pts: readonly Mm[]): number => {
  let sum = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as Mm;
    sum += p.x * q.y - q.x * p.y;
  });
  return Math.abs(sum) / 2;
};

export function inside(p: Mm, polygon: readonly Mm[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i] as Mm, polygon[j] as Mm];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

/** Une los tramos sueltos del borde en contornos cerrados; `open` dice si alguno no cierra. */
export function chainOutline(drawings: readonly Drawing[]): { readonly loops: Mm[][]; readonly open: boolean } {
  const loops = drawings.filter((d) => d.close && d.pts.length > 2).map((d) => [...d.pts]);
  const rest = drawings.filter((d) => !d.close && d.pts.length > 1).map((d) => [...d.pts]);
  let open = false;
  // KiCad da por cerrado un contorno si los extremos distan menos de 0,01 mm; se tolera algo más.
  const near = (a: Mm | undefined, b: Mm | undefined): boolean => a !== undefined && b !== undefined && Math.hypot(a.x - b.x, a.y - b.y) < 0.05;
  for (let path = rest.pop(); path; path = rest.pop()) {
    while (!near(path[0], path.at(-1)) || path.length < 3) {
      const tail = path.at(-1);
      const i: number = rest.findIndex((r) => near(r[0], tail) || near(r.at(-1), tail));
      if (i < 0) break;
      const [next] = rest.splice(i, 1) as [Mm[]];
      path.push(...(near(next[0], tail) ? next : next.reverse()).slice(1));
    }
    if (path.length > 3 && near(path[0], path.at(-1))) loops.push(path.slice(0, -1));
    else open = true;
  }
  return { loops, open };
}

