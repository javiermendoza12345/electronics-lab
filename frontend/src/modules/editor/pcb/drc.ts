import type { Point } from '../../../stores/circuit/geometry';
import { t } from '../../../app/i18n';
import { PITCH_MM, type PcbLayout } from './layout';
import { traceAmps, type PcbRules } from './rules';
import { TRACE_MM } from './sheets';
import { layoutSilk } from './silk';

/**
 * Revisión de reglas de diseño (DRC): mide la placa ya trazada, sin fiarse del enrutador, y
 * dice qué no se podría fabricar o no funcionaría. Los errores estropean la placa; los avisos
 * conviene mirarlos.
 */

export type DrcKind = 'short' | 'gap' | 'width' | 'ring' | 'drill' | 'holes' | 'edge' | 'open' | 'jumper' | 'overlap' | 'outside';

export interface DrcIssue {
  readonly kind: DrcKind;
  readonly severity: 'error' | 'warning';
  readonly text: string;
  /** Dónde está, en unidades de rejilla. */
  readonly at: Point;
}

export interface DrcReport {
  readonly issues: readonly DrcIssue[];
  readonly minTrace?: number;
  /** Menor separación entre dos redes, en mm. */
  readonly minGap?: number;
  /** Corriente que aguanta la pista más fina, en amperios (IPC-2221, 10 °C). */
  readonly amps?: number;
}

/** Cobre redondeado: un segmento (o un punto) con su radio, en mm. */
interface Shape {
  readonly a: Point;
  readonly b: Point;
  readonly r: number;
  readonly net: string;
  readonly name: string;
  readonly layers: readonly ('top' | 'bottom')[];
}

const EPS = 1e-6;
export const fmtMm = (v: number): string => (Math.round(v * 100) / 100).toString().replace('.', ',');

function pointSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
}

/** Distancia entre dos segmentos; 0 si se cruzan. */
function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}

const separation = (s: Shape, q: Shape): number => segmentDistance(s.a, s.b, q.a, q.b) - s.r - q.r;

const netName = (net: string): string => (net === '0' ? t('tierra (GND)') : net.startsWith('nc:') ? t('una patilla libre') : t('la red {0}', { 0: net }));

export function runDrc(layout: PcbLayout, rules: PcbRules): DrcReport {
  const issues: DrcIssue[] = [];
  const mm = (p: Point): Point => ({ x: p.x * PITCH_MM, y: p.y * PITCH_MM });
  const units = (p: Point): Point => ({ x: p.x / PITCH_MM, y: p.y / PITCH_MM });
  const add = (severity: DrcIssue['severity'], kind: DrcKind, at: Point, text: string) => issues.push({ severity, kind, at, text });

  const both = layout.sides === 2 ? (['top', 'bottom'] as const) : (['bottom'] as const);
  const padName = (pins: readonly string[]) => (pins.length > 0 ? t('el pad {0}', { 0: pins.join('/') }) : t('un puente'));
  const shapes: Shape[] = [
    ...layout.pads.map((p) => ({ a: mm(p), b: mm(p), r: p.diameter / 2, net: p.net, name: padName(p.pins), layers: both })),
    ...layout.vias.map((v) => ({ a: mm(v), b: mm(v), r: v.diameter / 2, net: v.net, name: t('una vía de {0}', { 0: netName(v.net) }), layers: both })),
    ...layout.traces.map((s) => ({ a: mm(s.a), b: mm(s.b), r: (s.width ?? TRACE_MM) / 2, net: s.net, name: t('una pista de {0}', { 0: netName(s.net) }), layers: [s.layer ?? 'bottom'] as const })),
  ];

  for (const c of layout.clashes) add('error', 'short', c, t('{0} comparten agujero, pero son de redes distintas: separa las piezas en el esquema.', { 0: c.pins.join(' / ') }));

  let minGap = Infinity;
  const reported = new Set<string>();
  for (let i = 0; i < shapes.length; i++)
    for (let j = i + 1; j < shapes.length; j++) {
      const s = shapes[i] as Shape;
      const q = shapes[j] as Shape;
      if (s.net === q.net || !s.layers.some((l) => q.layers.includes(l))) continue;
      const gap = separation(s, q);
      minGap = Math.min(minGap, Math.max(gap, 0));
      if (gap >= rules.minGap - EPS) continue;
      const kind = gap <= EPS ? 'short' : 'gap';
      const id = `${kind}|${[s.name, q.name].sort((x, y) => x.localeCompare(y)).join('|')}`;
      if (reported.has(id)) continue;
      reported.add(id);
      const at = units(closest(s, q));
      if (kind === 'short') add('error', kind, at, t('Cortocircuito: {0} toca {1}.', { 0: s.name, 1: q.name }));
      else add('error', kind, at, t('Demasiado juntos: hay {0} mm entre {1} y {2} (mínimo {3} mm).', { 0: fmtMm(gap), 1: s.name, 2: q.name, 3: fmtMm(rules.minGap) }));
    }

  const thin = new Set<string>();
  for (const s of layout.traces) {
    const w = s.width ?? TRACE_MM;
    if (w >= rules.minTrace - EPS || thin.has(s.net)) continue;
    thin.add(s.net);
    add('error', 'width', { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, t('Pista demasiado fina: {0} mide {1} mm de ancho (mínimo {2} mm).', { 0: netName(s.net), 1: fmtMm(w), 2: fmtMm(rules.minTrace) }));
  }

  const holes = [...layout.pads.map((p) => ({ ...p, name: padName(p.pins) })), ...layout.vias.map((v) => ({ ...v, name: t('una vía de {0}', { 0: netName(v.net) }) }))];
  const { board } = layout;
  holes.forEach((h, i) => {
    const ring = (h.diameter - h.drill) / 2;
    if (ring < rules.minRing - EPS) add('error', 'ring', h, t('Poco cobre alrededor del agujero: {0} deja una corona de {1} mm (mínimo {2} mm).', { 0: h.name, 1: fmtMm(ring), 2: fmtMm(rules.minRing) }));
    if (h.drill < rules.minDrill - EPS) add('error', 'drill', h, t('Agujero demasiado pequeño: {0} lleva broca de {1} mm (mínimo {2} mm).', { 0: h.name, 1: fmtMm(h.drill), 2: fmtMm(rules.minDrill) }));
    for (const q of holes.slice(i + 1)) {
      const d = Math.hypot(h.x - q.x, h.y - q.y) * PITCH_MM - (h.drill + q.drill) / 2;
      if (d < rules.minHoleGap - EPS) add('error', 'holes', h, t('Agujeros demasiado juntos: {0} mm entre {1} y {2} (mínimo {3} mm).', { 0: fmtMm(Math.max(d, 0)), 1: h.name, 2: q.name, 3: fmtMm(rules.minHoleGap) }));
    }
  });

  const [x0, y0, x1, y1] = [board.x * PITCH_MM, board.y * PITCH_MM, (board.x + board.width) * PITCH_MM, (board.y + board.height) * PITCH_MM];
  for (const s of shapes) {
    const d = Math.min(s.a.x - x0, s.b.x - x0, s.a.y - y0, s.b.y - y0, x1 - s.a.x, x1 - s.b.x, y1 - s.a.y, y1 - s.b.y) - s.r;
    if (d < rules.minEdge - EPS) add('error', 'edge', units(s.a), t('Demasiado cerca del borde: {0} queda a {1} mm (mínimo {2} mm).', { 0: s.name, 1: fmtMm(Math.max(d, 0)), 2: fmtMm(rules.minEdge) }));
  }

  for (const o of openNets(layout, shapes)) add('error', 'open', units(o.at), t('Sin unir: {0} queda en {1} trozos separados.', { 0: netName(o.net), 1: o.pieces }));

  if (layout.sides === 2)
    layout.jumpers.forEach((j, i) => add('warning', 'jumper', j.a, t('El enrutador no encontró paso para {0}: hay que soldar un cable (P{1}). Separa las piezas en el esquema para evitarlo.', { 0: netName(j.net), 1: i + 1 })));

  // Cuerpos de las piezas, con algo de tolerancia: dos contornos que apenas se rozan caben.
  const bodies = layoutSilk(layout);
  const SLACK = 0.4 / PITCH_MM;
  bodies.forEach((p, i) => {
    for (const q of bodies.slice(i + 1)) {
      const w = Math.min(p.box.x1, q.box.x1) - Math.max(p.box.x0, q.box.x0);
      const h = Math.min(p.box.y1, q.box.y1) - Math.max(p.box.y0, q.box.y0);
      if (w > SLACK && h > SLACK) add('warning', 'overlap', { x: Math.max(p.box.x0, q.box.x0) + w / 2, y: Math.max(p.box.y0, q.box.y0) + h / 2 }, t('{0} y {1} se pisan: puede que no quepan las dos. Sepáralas en el esquema.', { 0: p.ref, 1: q.ref }));
    }
    const { box } = p;
    if (box.x0 < board.x || box.y0 < board.y || box.x1 > board.x + board.width || box.y1 > board.y + board.height)
      add('warning', 'outside', { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, t('{0} sobresale del borde de la placa.', { 0: p.ref }));
  });

  const widths = layout.traces.map((s) => s.width ?? TRACE_MM);
  const minTrace = widths.length > 0 ? Math.min(...widths) : undefined;
  issues.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
  return { issues, ...(minTrace === undefined ? {} : { minTrace, amps: traceAmps(minTrace) }), ...(Number.isFinite(minGap) ? { minGap } : {}) };
}

/** Punto representativo entre dos formas: el extremo más cercano a la otra. */
function closest(s: Shape, q: Shape): Point {
  const first: [Point, number] = [s.a, pointSegment(s.a, q.a, q.b)];
  const others: [Point, number][] = [
    [s.b, pointSegment(s.b, q.a, q.b)],
    [q.a, pointSegment(q.a, s.a, s.b)],
    [q.b, pointSegment(q.b, s.a, s.b)],
  ];
  return others.reduce((best, o) => (o[1] < best[1] ? o : best), first)[0];
}

/** Redes cuyo cobre (con puentes y plano de tierra) no queda de una pieza. */
function openNets(layout: PcbLayout, shapes: readonly Shape[]): { net: string; pieces: number; at: Point }[] {
  const out: { net: string; pieces: number; at: Point }[] = [];
  const nets = new Set(layout.pads.map((p) => p.net));
  for (const net of nets) {
    if (net.startsWith('nc:')) continue;
    const own = shapes.filter((s) => s.net === net);
    const group = own.map((_, i) => i);
    const join = (i: number, j: number) => {
      const [from, to] = [group[i], group[j]];
      if (from !== to) group.forEach((g, k) => g === from && (group[k] = to as number));
    };
    for (let i = 0; i < own.length; i++)
      for (let j = i + 1; j < own.length; j++) {
        const [s, q] = [own[i] as Shape, own[j] as Shape];
        if (s.layers.some((l) => q.layers.includes(l)) && separation(s, q) < -EPS) join(i, j);
      }
    const touching = (p: Point, layer?: 'bottom') => own.findIndex((s) => (!layer || s.layers.includes(layer)) && pointSegment({ x: p.x * PITCH_MM, y: p.y * PITCH_MM }, s.a, s.b) < s.r);
    const link = (points: readonly Point[], layer?: 'bottom') => {
      const found = points.map((p) => touching(p, layer)).filter((i) => i >= 0);
      for (const i of found.slice(1)) join(i, found[0] as number);
    };
    for (const j of layout.jumpers) if (j.net === net) link([j.a, j.b]);
    if (net === '0') for (const g of layout.plane?.groups ?? []) link(g.points, 'bottom');
    // Solo cuentan los trozos con algún pad (en `shapes`, los pads van primero).
    const padCount = layout.pads.filter((p) => p.net === net).length;
    const pieces = new Set(group.slice(0, padCount));
    if (pieces.size > 1) out.push({ net, pieces: pieces.size, at: own[group.findIndex((g) => g !== group[0])]?.a ?? { x: 0, y: 0 } });
  }
  return out;
}
