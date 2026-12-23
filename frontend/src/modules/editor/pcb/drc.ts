import type { Point } from '../../../stores/circuit/geometry';
import { t } from '../../../app/i18n';
import { PITCH_MM, type PcbLayout } from './layout';
import { closePairs, edgesOf, pointSegment, Region, segmentDistance, type CopperPair, type CopperShape } from './copper';
import { traceAmps, type PcbRules } from './rules';
import { TRACE_MM } from './sheets';
import { layoutSilk } from './silk';

/**
 * Revisión de reglas de diseño (DRC): mide la placa ya trazada, sin fiarse del enrutador, y
 * dice qué no se podría fabricar o no funcionaría. Los errores estropean la placa; los avisos
 * conviene mirarlos.
 */

export type DrcKind = 'short' | 'gap' | 'width' | 'ring' | 'drill' | 'holes' | 'edge' | 'open' | 'jumper' | 'overlap' | 'outside' | 'circuit';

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

const EPS = 1e-6;
/** Las curvas de una placa importada se miden como polígonos: unas micras no son un fallo. */
const CURVE = 0.003;
export const fmtMm = (v: number): string => (Math.round(v * 100) / 100).toString().replace('.', ',');

const netName = (net: string): string => (net === '0' ? t('tierra (GND)') : net.startsWith('nc:') ? t('una patilla libre') : t('la red {0}', { 0: net }));

export function runDrc(layout: PcbLayout, rules: PcbRules): DrcReport {
  const issues: DrcIssue[] = [];
  const mm = (p: Point): Point => ({ x: p.x * PITCH_MM, y: p.y * PITCH_MM });
  const units = (p: Point): Point => ({ x: p.x / PITCH_MM, y: p.y / PITCH_MM });
  const add = (severity: DrcIssue['severity'], kind: DrcKind, at: Point, text: string) => issues.push({ severity, kind, at, text });

  const shapes = copperOf(layout);
  const { imported } = layout;

  for (const c of layout.clashes) add('error', 'short', c, t('{0} comparten agujero, pero son de redes distintas: separa las piezas en el esquema.', { 0: c.pins.join(' / ') }));

  let minGap = Infinity;
  const reported = new Set<string>();
  const pairs = closePairs(shapes, imported ? Math.max(rules.minGap, 0.5) : 2.54);
  for (const { i, j, gap, at: spot } of pairs) {
    const s = shapes[i] as CopperShape;
    const q = shapes[j] as CopperShape;
    if (s.net === q.net) continue;
    minGap = Math.min(minGap, Math.max(gap, 0));
    if (gap >= rules.minGap - (imported ? CURVE : EPS)) continue;
    const kind = gap <= EPS ? 'short' : 'gap';
    const id = `${kind}|${[s.name, q.name].sort((x, y) => x.localeCompare(y)).join('|')}`;
    if (reported.has(id)) continue;
    reported.add(id);
    const at = units(spot);
    if (kind === 'short') add('error', kind, at, t('Cortocircuito: {0} toca {1}.', { 0: s.name, 1: q.name }));
    else add('error', kind, at, t('Demasiado juntos: hay {0} mm entre {1} y {2} (mínimo {3} mm).', { 0: fmtMm(gap), 1: s.name, 2: q.name, 3: fmtMm(rules.minGap) }));
  }

  const thin = new Set<string>();
  for (const s of allTraces(layout)) {
    const w = s.width ?? TRACE_MM;
    if (w >= rules.minTrace - EPS || thin.has(s.net)) continue;
    thin.add(s.net);
    add('error', 'width', { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, t('Pista demasiado fina: {0} mide {1} mm de ancho (mínimo {2} mm).', { 0: netName(s.net), 1: fmtMm(w), 2: fmtMm(rules.minTrace) }));
  }

  const holes: (Point & { readonly diameter: number; readonly drill: number; readonly name: string; readonly shape?: readonly (readonly Point[])[] })[] = [...layout.pads.filter((p) => p.drill > 0).map((p) => ({ ...p, name: padName(p.pins) })), ...layout.vias.map((v) => ({ ...v, name: t('una vía de {0}', { 0: netName(v.net) }) }))];
  const { board } = layout;
  holes.forEach((h, i) => {
    // Un agujero sin metalizar (diámetro 0) no lleva corona.
    const ring = h.shape ? coronaOf(mm(h), h.shape.map((p) => p.map(mm)), h.drill / 2) : (h.diameter - h.drill) / 2;
    if (h.diameter > 0 && ring < rules.minRing - EPS) add('error', 'ring', h, t('Poco cobre alrededor del agujero: {0} deja una corona de {1} mm (mínimo {2} mm).', { 0: h.name, 1: fmtMm(ring), 2: fmtMm(rules.minRing) }));
    if (h.drill < rules.minDrill - EPS) add('error', 'drill', h, t('Agujero demasiado pequeño: {0} lleva broca de {1} mm (mínimo {2} mm).', { 0: h.name, 1: fmtMm(h.drill), 2: fmtMm(rules.minDrill) }));
    for (const q of holes.slice(i + 1)) {
      const d = Math.hypot(h.x - q.x, h.y - q.y) * PITCH_MM - (h.drill + q.drill) / 2;
      if (d < rules.minHoleGap - EPS) add('error', 'holes', h, t('Agujeros demasiado juntos: {0} mm entre {1} y {2} (mínimo {3} mm).', { 0: fmtMm(Math.max(d, 0)), 1: h.name, 2: q.name, 3: fmtMm(rules.minHoleGap) }));
    }
  });

  if (imported) importedEdge(layout, shapes, rules, (at, text) => add('error', 'edge', units(at), text));
  else {
    const [x0, y0, x1, y1] = [board.x * PITCH_MM, board.y * PITCH_MM, (board.x + board.width) * PITCH_MM, (board.y + board.height) * PITCH_MM];
    for (const s of shapes) {
      const d = Math.min(s.a.x - x0, s.b.x - x0, s.a.y - y0, s.b.y - y0, x1 - s.a.x, x1 - s.b.x, y1 - s.a.y, y1 - s.b.y) - s.r;
      if (d < rules.minEdge - EPS) add('error', 'edge', units(s.a), nearEdge(s.name, d, rules));
    }
  }

  for (const o of openNets(layout, shapes, pairs)) add('error', 'open', units(o.at), t('Sin unir: {0} queda en {1} trozos separados.', { 0: netName(o.net), 1: o.pieces }));

  if (layout.sides === 2)
    layout.jumpers.forEach((j, i) => add('warning', 'jumper', j.a, t('El enrutador no encontró paso para {0}: hay que soldar un cable (P{1}). Separa las piezas en el esquema para evitarlo.', { 0: netName(j.net), 1: i + 1 })));

  // Cuerpos de las piezas, con algo de tolerancia: dos contornos que apenas se rozan caben.
  const bodies = layoutSilk(layout);
  const SLACK = 0.4 / PITCH_MM;
  if (!imported) bodies.forEach((p, i) => {
    for (const q of bodies.slice(i + 1)) {
      const w = Math.min(p.box.x1, q.box.x1) - Math.max(p.box.x0, q.box.x0);
      const h = Math.min(p.box.y1, q.box.y1) - Math.max(p.box.y0, q.box.y0);
      if (w > SLACK && h > SLACK) add('warning', 'overlap', { x: Math.max(p.box.x0, q.box.x0) + w / 2, y: Math.max(p.box.y0, q.box.y0) + h / 2 }, t('{0} y {1} se pisan: puede que no quepan las dos. Sepáralas en el esquema.', { 0: p.ref, 1: q.ref }));
    }
    const { box } = p;
    if (box.x0 < board.x || box.y0 < board.y || box.x1 > board.x + board.width || box.y1 > board.y + board.height)
      add('warning', 'outside', { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, t('{0} sobresale del borde de la placa.', { 0: p.ref }));
  });

  const widths = allTraces(layout).map((s) => s.width ?? TRACE_MM);
  const minTrace = widths.length > 0 ? Math.min(...widths) : undefined;
  issues.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
  return { issues, ...(minTrace === undefined ? {} : { minTrace, amps: traceAmps(minTrace) }), ...(Number.isFinite(minGap) ? { minGap } : {}) };
}

const padName = (pins: readonly string[]): string => (pins.length > 0 ? t('el pad {0}', { 0: pins.join('/') }) : t('un puente'));
/** Los rótulos de cobre se dibujan con otra letra que en KiCad: medirlos daría avisos falsos. */
const lettering = (f: { readonly net: string }): boolean => f.net === 'nc:rotulo';
const allTraces = (layout: PcbLayout) => [...layout.traces, ...(layout.imported?.inner ?? []).flatMap((l) => l.traces)];
const nearEdge = (name: string, d: number, rules: PcbRules): string => t('Demasiado cerca del borde: {0} queda a {1} mm (mínimo {2} mm).', { 0: name, 1: fmtMm(Math.max(d, 0)), 2: fmtMm(rules.minEdge) });

/** Todo el cobre de la placa en mm; los pads, los primeros. */
function copperOf(layout: PcbLayout): CopperShape[] {
  const mm = (p: Point): Point => ({ x: p.x * PITCH_MM, y: p.y * PITCH_MM });
  const both = layout.sides === 2 ? (['top', 'bottom'] as const) : (['bottom'] as const);
  const { imported } = layout;
  const inner = (imported?.inner ?? []).map((l) => l.name);
  const point = (p: Point & { readonly diameter: number }) => ({ a: mm(p), b: mm(p), r: p.diameter / 2 });
  const trace = (s: PcbLayout['traces'][number], layer: string): CopperShape => ({ a: mm(s.a), b: mm(s.b), r: (s.width ?? TRACE_MM) / 2, net: s.net, name: t('una pista de {0}', { 0: netName(s.net) }), layers: [layer] });
  const fill = (f: { readonly net: string; readonly pts: readonly Point[] }, layer: string): CopperShape => {
    const poly = f.pts.map(mm);
    const first = poly[0] as Point;
    return { a: first, b: first, r: 0, polys: [poly], net: f.net, name: t('la zona de {0}', { 0: netName(f.net) }), layers: [layer] };
  };
  const via = (v: PcbLayout['vias'][number], layers: readonly string[]): CopperShape => ({ ...point(v), net: v.net, name: t('una vía de {0}', { 0: netName(v.net) }), layers });
  return [
    ...layout.pads
      .filter((p) => !p.shape || p.shape.length > 0)
      .map((p): CopperShape => ({ ...point(p), ...(p.shape ? { r: 0, polys: p.shape.map((poly) => poly.map(mm)) } : {}), net: p.net, name: padName(p.pins), layers: [...(p.layers ?? both), ...(p.drill > 0 ? inner : [])] })),
    ...layout.vias.map((v) => via(v, [...(v.layers ?? both), ...(imported?.inner ?? []).filter((l) => l.vias.includes(v)).map((l) => l.name)])),
    ...layout.traces.map((s) => trace(s, s.layer ?? 'bottom')),
    ...(imported?.fills ?? []).filter((f) => !lettering(f)).map((f) => fill(f, f.layer)),
    ...(imported?.inner ?? []).flatMap((l) => [...l.traces.map((s) => trace(s, l.name)), ...l.fills.filter((f) => !lettering(f)).map((f) => fill(f, l.name))]),
  ];
}

/** Cobre que queda alrededor de un agujero en un pad de cualquier forma. */
function coronaOf(center: Point, polys: readonly (readonly Point[])[], radius: number): number {
  const around = polys.filter((p) => new Region(p).has(center)).map((p) => Math.min(...p.map((a, i) => pointSegment(center, a, p[(i + 1) % p.length] as Point))) - radius);
  return around.length > 0 ? Math.max(...around) : -radius;
}

/** Cobre fuera de la placa o demasiado cerca de su borde o de un recorte. */
function importedEdge(layout: PcbLayout, shapes: readonly CopperShape[], rules: PcbRules, add: (at: Point, text: string) => void): void {
  const loops = (layout.imported?.outline ?? []).map((o) => o.pts.map((p) => ({ x: p.x * PITCH_MM, y: p.y * PITCH_MM })));
  const border = loops.flatMap((p) => p.map((a, i) => [a, p[(i + 1) % p.length] as Point] as const));
  const regions = loops.map((p) => new Region(p));
  const seen = new Set<string>();
  for (const s of shapes) {
    if (seen.has(s.name)) continue;
    let nearest = Infinity;
    let at = s.a;
    for (const [a, b] of edgesOf(s))
      for (const [c, d] of border) {
        const gap = segmentDistance(a, b, c, d) - s.r;
        if (gap < nearest) [nearest, at] = [gap, a];
      }
    const start = s.polys?.[0]?.[0] ?? s.a;
    // Dentro de un número par de contornos: fuera de la placa o en un recorte.
    if (regions.filter((r) => r.has(start)).length % 2 === 0) nearest = Math.min(nearest, 0);
    if (nearest >= rules.minEdge - EPS) continue;
    seen.add(s.name);
    add(at, nearEdge(s.name, nearest, rules));
  }
}

/** Redes cuyo cobre (con puentes y plano de tierra) no queda de una pieza. */
function openNets(layout: PcbLayout, shapes: readonly CopperShape[], pairs: readonly CopperPair[]): { net: string; pieces: number; at: Point }[] {
  const out: { net: string; pieces: number; at: Point }[] = [];
  const nets = new Set(layout.pads.map((p) => p.net));
  const members = new Map<string, number[]>();
  shapes.forEach((s, i) => members.set(s.net, [...(members.get(s.net) ?? []), i]));
  const contacts = new Map<string, CopperPair[]>();
  for (const p of pairs) {
    const net = (shapes[p.i] as CopperShape).net;
    if (p.gap >= -EPS || net !== (shapes[p.j] as CopperShape).net) continue;
    const list = contacts.get(net);
    if (list) list.push(p);
    else contacts.set(net, [p]);
  }
  for (const net of nets) {
    if (net.startsWith('nc:')) continue;
    const ids = members.get(net) ?? [];
    const own = ids.map((i) => shapes[i] as CopperShape);
    const place = new Map(ids.map((id, i) => [id, i]));
    const parent = own.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
      return i;
    };
    const join = (i: number, j: number) => {
      parent[find(i)] = find(j);
    };
    for (const p of contacts.get(net) ?? []) join(place.get(p.i) as number, place.get(p.j) as number);
    const touching = (p: Point, layer?: 'bottom') => own.findIndex((s) => (!layer || s.layers.includes(layer)) && pointSegment({ x: p.x * PITCH_MM, y: p.y * PITCH_MM }, s.a, s.b) < s.r);
    const link = (points: readonly Point[], layer?: 'bottom') => {
      const found = points.map((p) => touching(p, layer)).filter((i) => i >= 0);
      for (const i of found.slice(1)) join(i, found[0] as number);
    };
    for (const j of layout.jumpers) if (j.net === net) link([j.a, j.b]);
    if (net === '0') for (const g of layout.plane?.groups ?? []) link(g.points, 'bottom');
    // Solo cuentan los trozos con algún pad (en `shapes`, los pads van primero).
    const padCount = layout.pads.filter((p) => p.net === net && (!p.shape || p.shape.length > 0)).length;
    const group = own.slice(0, padCount).map((_, i) => find(i));
    const pieces = new Set(group);
    if (pieces.size > 1) out.push({ net, pieces: pieces.size, at: own[group.findIndex((g) => g !== group[0])]?.a ?? { x: 0, y: 0 } });
  }
  return out;
}
