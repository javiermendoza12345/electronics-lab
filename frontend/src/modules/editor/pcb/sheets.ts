import type { SymbolShape } from '@elab/component-sdk';
import { componentBounds, toWorld, type Point } from '../../../stores/circuit/geometry';
import { displayValue } from '../export-image';
import { DRILL_MM, DRILL_WIRE_MM } from './footprints';
import { PITCH_MM, pinName, type PcbLayout } from './layout';
import { PLANE_BRUSH_MM } from './plane';
import { t } from '../../../app/i18n';
import { layoutSilk, type SilkShape } from './silk';

/**
 * Hojas imprimibles de la placa, en milímetros reales (eje y hacia abajo), listas para
 * convertirlas en páginas de PDF.
 */

export type Prim =
  | { readonly t: 'poly'; readonly pts: readonly Point[]; readonly w: number; readonly color: string; readonly dash?: readonly number[]; readonly close?: boolean; readonly fill?: string }
  | { readonly t: 'circle'; readonly x: number; readonly y: number; readonly r: number; readonly fill?: string; readonly stroke?: string; readonly w?: number }
  | { readonly t: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly size: number; readonly color: string; readonly anchor?: 'start' | 'middle' | 'end'; readonly bold?: boolean; readonly mono?: boolean };

export interface Sheet {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly prims: readonly Prim[];
}

/** Ancho de las pistas, en mm (pads y agujeros: ver cada pad y footprints.ts). */
export const TRACE_MM = 1;
const CHAMFER_MM = 3;
const INK = '#000000';
const MUTED = '#475569';
const PART_INK = '#1e3a8a';
const JUMPER_INK = '#b45309';
const COPPER_HINT = '#cbd5e1';
const TOP_HINT = '#bfdbfe';

interface Frame {
  readonly width: number;
  readonly height: number;
  readonly ox: number;
  readonly oy: number;
}

/** Hoja A4 vertical u horizontal; si la placa no cabe, una hoja a su medida. */
function frame(layout: PcbLayout): Frame {
  const bw = layout.board.width * PITCH_MM;
  const bh = layout.board.height * PITCH_MM;
  const fits = (w: number, h: number) => bw <= w - 30 && bh <= h - 75;
  const [width, height] = fits(210, 297) ? [210, 297] : fits(297, 210) ? [297, 210] : [Math.max(210, bw + 30), Math.max(297, bh + 75)];
  return { width, height, ox: (width - bw) / 2, oy: 42 };
}

/** De la rejilla a la hoja; `mirror` da la vista desde el lado del cobre. */
function mapper(layout: PcbLayout, f: Frame, mirror: boolean): (p: Point) => Point {
  const { board } = layout;
  return (p) => ({
    x: f.ox + (mirror ? board.x + board.width - p.x : p.x - board.x) * PITCH_MM,
    y: f.oy + (p.y - board.y) * PITCH_MM,
  });
}

function outline(layout: PcbLayout, at: (p: Point) => Point): Prim[] {
  if (layout.imported) return layout.imported.outline.map((o) => ({ t: 'poly', pts: o.pts.map(at), w: 0.3, color: INK, close: true }));
  const { x, y, width, height } = layout.board;
  const c = CHAMFER_MM / PITCH_MM;
  const pts = [
    { x: x + c, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y: y + c },
  ].map(at);
  return [{ t: 'poly', pts, w: 0.3, color: INK, close: true }];
}

function header(name: string, title: string, lines: readonly string[]): Prim[] {
  const out: Prim[] = [
    { t: 'text', x: 15, y: 16, text: name, size: 5, color: INK, bold: true },
    { t: 'text', x: 15, y: 23, text: title, size: 3.6, color: INK, bold: true },
  ];
  lines.forEach((text, i) => out.push({ t: 'text', x: 15, y: 29 + i * 4, text, size: 2.8, color: MUTED }));
  return out;
}

/** Barra de 50 mm para comprobar que la hoja salió a tamaño real. */
function scaleBar(f: Frame, layout: PcbLayout): Prim[] {
  const y = f.oy + layout.board.height * PITCH_MM + 12;
  const len = 50;
  const x0 = 15;
  const out: Prim[] = [{ t: 'poly', pts: [{ x: x0, y }, { x: x0 + len, y }], w: 0.4, color: INK }];
  for (let i = 0; i <= 5; i++) out.push({ t: 'poly', pts: [{ x: x0 + i * 10, y: y - (i % 5 === 0 ? 2.5 : 1.5) }, { x: x0 + i * 10, y }], w: 0.3, color: INK });
  out.push({ t: 'text', x: x0 + len + 4, y: y + 1, text: t('Esta barra debe medir 50 mm. Si no, imprime al 100 % (sin «Ajustar a la página»).'), size: 2.8, color: MUTED });
  return out;
}

/** Lo que hay de cobre en una cara: sus pistas y, abajo, el plano de tierra. */
export function sideOf(layout: PcbLayout, side: 'top' | 'bottom'): PcbLayout {
  const { plane, ...rest } = layout;
  const traces = layout.traces.filter((s) => (s.layer === 'top') === (side === 'top'));
  const { imported } = layout;
  if (!imported) return { ...rest, traces, ...(plane && side === 'bottom' ? { plane } : {}) };
  // En una placa importada, cada cara tiene además sus pads de superficie y sus zonas.
  return {
    ...rest,
    traces,
    pads: layout.pads.filter((p) => p.drill > 0 || !p.layers || p.layers.includes(side)),
    vias: layout.vias.filter((v) => !v.layers || v.layers.includes(side)),
    imported: { ...imported, fills: imported.fills.filter((f) => f.layer === side) },
  };
}

function copperPrims(layout: PcbLayout, at: (p: Point) => Point): Prim[] {
  const out: Prim[] = [];
  for (const s of [...(layout.plane?.runs ?? []), ...(layout.plane?.spokes ?? [])]) out.push({ t: 'poly', pts: [at(s.a), at(s.b)], w: PLANE_BRUSH_MM, color: INK });
  for (const f of layout.imported?.fills ?? []) out.push({ t: 'poly', pts: f.pts.map(at), w: 0, color: INK, close: true, fill: INK });
  for (const s of layout.traces) out.push({ t: 'poly', pts: [at(s.a), at(s.b)], w: s.width ?? TRACE_MM, color: INK });
  for (const v of layout.vias) {
    out.push({ t: 'circle', ...at(v), r: v.diameter / 2, fill: INK });
    out.push({ t: 'circle', ...at(v), r: v.drill / 2, fill: '#ffffff' });
  }
  for (const p of layout.pads) out.push(...padPrims(p, at, { fill: INK }));
  // El agujero en blanco sirve de guía para el punzón y la broca.
  for (const p of layout.pads) out.push(...holePrims(p, at, '#ffffff'));
  return out;
}

type Pad = PcbLayout['pads'][number];

/** Cobre de un pad: un círculo o, en las placas importadas, la forma que tenga. */
function padPrims(p: Pad, at: (p: Point) => Point, style: { readonly fill: string; readonly stroke?: string; readonly w?: number }): Prim[] {
  if (!p.shape) return [{ t: 'circle', ...at(p), r: p.diameter / 2, ...style }];
  return p.shape.map((poly) => ({ t: 'poly', pts: poly.map(at), w: style.w ?? 0, color: style.stroke ?? style.fill, close: true, fill: style.fill }));
}

function holePrims(p: Pad, at: (p: Point) => Point, color: string): Prim[] {
  if (p.drill === 0) return [];
  const { slot } = p;
  if (!slot) return [{ t: 'circle', ...at(p), r: p.drill / 2, fill: color }];
  return [{ t: 'poly', pts: [at({ x: p.x - slot.x, y: p.y - slot.y }), at({ x: p.x + slot.x, y: p.y + slot.y })], w: p.drill, color }];
}

const LABEL_INK = '#1d4ed8';
const LABEL_MM = 1.9;
const MAX_LABELS = 400;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Nombre de lo que se suelda en cada pad: «R1» si la pieza tiene dos patillas
 * intercambiables, «Q1 B» o «D1 A» si importa cuál es, «P1» en los puentes.
 */
function padNames(layout: PcbLayout): Map<PcbLayout['pads'][number], string> {
  const plain = new Set(layout.parts.filter(({ def }) => def.pins.length === 2 && def.pins.every((p) => p.polarity === undefined && /^\d$/.test(p.label))).map((p) => p.inst.ref));
  const names = new Map<PcbLayout['pads'][number], string>();
  for (const pad of layout.pads) {
    if (pad.kind === 'jumper') {
      const i = layout.jumpers.findIndex((j) => (j.a.x === pad.x && j.a.y === pad.y) || (j.b.x === pad.x && j.b.y === pad.y));
      if (i >= 0) names.set(pad, `P${i + 1}`);
      continue;
    }
    const text = pad.pins
      .map((pin) => {
        const dot = pin.indexOf('.');
        const ref = pin.slice(0, dot);
        return plain.has(ref) ? ref : `${ref} ${pin.slice(dot + 1)}`;
      })
      .join(' / ')
      .replaceAll('−', '-');
    names.set(pad, text);
  }
  return names;
}

/**
 * Rótulos junto a cada pad con la pieza que se suelda en él. Se prueba alrededor del pad
 * (derecha, izquierda, arriba, abajo y diagonales) y se queda el primer sitio que no pisa
 * pistas, pads ni otros rótulos y cae dentro de la placa.
 */
function padLabels(layout: PcbLayout, at: (p: Point) => Point): Prim[] {
  // Los rótulos son para soldar a mano: en una placa muy poblada no caben.
  if (layout.pads.length > MAX_LABELS) return [];
  const half = TRACE_MM / 2 + 0.15;
  const busy: Box[] = [];
  for (const t of layout.traces) {
    const a = at(t.a);
    const b = at(t.b);
    busy.push({ x0: Math.min(a.x, b.x) - half, y0: Math.min(a.y, b.y) - half, x1: Math.max(a.x, b.x) + half, y1: Math.max(a.y, b.y) + half });
  }
  for (const p of layout.pads) {
    const c = at(p);
    const r = p.diameter / 2 + 0.15;
    busy.push({ x0: c.x - r, y0: c.y - r, x1: c.x + r, y1: c.y + r });
  }
  const c0 = at(layout.board);
  const c1 = at({ x: layout.board.x + layout.board.width, y: layout.board.y + layout.board.height });
  const board: Box = { x0: Math.min(c0.x, c1.x) + 0.5, y0: Math.min(c0.y, c1.y) + 0.5, x1: Math.max(c0.x, c1.x) - 0.5, y1: Math.max(c0.y, c1.y) - 0.5 };
  const inside = (b: Box) => b.x0 >= board.x0 && b.y0 >= board.y0 && b.x1 <= board.x1 && b.y1 <= board.y1;

  const out: Prim[] = [];
  const names = padNames(layout);
  for (const pad of layout.pads) {
    const text = names.get(pad);
    if (!text) continue;
    const c = at(pad);
    const w = text.length * LABEL_MM * 0.56;
    const h = LABEL_MM;
    const g = pad.diameter / 2 + 0.3;
    // Esquina superior izquierda de cada sitio candidato.
    const spots: Point[] = [
      { x: c.x + g, y: c.y - h / 2 },
      { x: c.x - g - w, y: c.y - h / 2 },
      { x: c.x - w / 2, y: c.y - g - h },
      { x: c.x - w / 2, y: c.y + g },
      { x: c.x + g * 0.7, y: c.y - g * 0.7 - h },
      { x: c.x - g * 0.7 - w, y: c.y - g * 0.7 - h },
      { x: c.x + g * 0.7, y: c.y + g * 0.7 },
      { x: c.x - g * 0.7 - w, y: c.y + g * 0.7 },
    ];
    const boxes = spots.map((s) => ({ x0: s.x, y0: s.y, x1: s.x + w, y1: s.y + h }));
    const score = (b: Box) => busy.filter((o) => overlaps(o, b)).length + (inside(b) ? 0 : 100);
    let best: Box | undefined;
    let bestScore = Infinity;
    for (const b of boxes) {
      const sc = score(b);
      if (sc < bestScore) {
        best = b;
        bestScore = sc;
      }
      if (sc === 0) break;
    }
    if (!best) continue;
    busy.push({ x0: best.x0 - 0.6, y0: best.y0 - 0.3, x1: best.x1 + 0.6, y1: best.y1 + 0.3 });
    out.push({ t: 'text', x: best.x0, y: best.y1 - h * 0.18, text, size: LABEL_MM, color: LABEL_INK });
  }
  return out;
}

function symbolPrims(shape: SymbolShape, world: (p: Point) => Point): Prim | undefined {
  const pairs = (pts: readonly number[]) => {
    const out: Point[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) out.push(world({ x: pts[i] ?? 0, y: pts[i + 1] ?? 0 }));
    return out;
  };
  switch (shape.type) {
    case 'line':
      return { t: 'poly', pts: pairs(shape.points), w: 0.25, color: PART_INK };
    case 'polygon':
      return { t: 'poly', pts: pairs(shape.points), w: 0.25, color: PART_INK, close: true, ...(shape.filled ? { fill: PART_INK } : {}) };
    case 'rect': {
      const { x, y, width: w, height: h } = shape;
      return { t: 'poly', pts: pairs([x, y, x + w, y, x + w, y + h, x, y + h]), w: 0.25, color: PART_INK, close: true };
    }
    case 'circle': {
      const c = world({ x: shape.x, y: shape.y });
      return { t: 'circle', x: c.x, y: c.y, r: shape.radius * PITCH_MM, stroke: PART_INK, w: 0.25 };
    }
    case 'text':
      return undefined;
  }
}

function silkPrim(s: SilkShape, at: (p: Point) => Point, color: string): Prim {
  switch (s.t) {
    case 'poly':
      return { t: 'poly', pts: s.pts.map(at), w: s.width ?? 0.25, ...(s.fill ? { fill: color } : {}), color, ...(s.close ? { close: true } : {}) };
    case 'circle':
      return { t: 'circle', ...at(s.c), r: s.r * PITCH_MM, stroke: color, w: 0.25 };
    case 'text':
      return { t: 'text', ...at(s.at), text: s.text, size: s.size * 1.4, color, anchor: s.anchor, bold: true };
  }
}

function partsPrims(layout: PcbLayout, at: (p: Point) => Point): Prim[] {
  const out: Prim[] = [];
  // El cobre de abajo en gris y el de arriba en azul claro, para orientarse.
  for (const s of [...layout.traces].sort((a, b) => Number(a.layer === 'top') - Number(b.layer === 'top')))
    out.push({ t: 'poly', pts: [at(s.a), at(s.b)], w: s.width ?? TRACE_MM, color: s.layer === 'top' ? TOP_HINT : COPPER_HINT });
  // En una placa importada la serigrafía ya trae el contorno y la referencia de cada pieza.
  if (layout.imported) for (const part of layoutSilk(layout)) for (const s of part.shapes) if (s.t !== 'poly' || !s.side) out.push(silkPrim(s, at, PART_INK));
  const silk = new Map(layoutSilk(layout).map((s) => [s.ref, s]));
  for (const { inst, def, footprint } of layout.imported ? [] : layout.parts) {
    if (!footprint) continue;
    if (footprint.generic) {
      // Sin huella propia: el símbolo del esquema indica dónde va.
      const world = (p: Point) => at(toWorld(inst, p));
      for (const s of def.symbol.shapes) {
        const prim = symbolPrims(s, world);
        if (prim) out.push(prim);
      }
      continue;
    }
    for (const s of silk.get(inst.ref)?.shapes ?? []) if (s.t !== 'text') out.push(silkPrim(s, at, PART_INK));
  }
  for (const p of layout.pads) {
    out.push(...padPrims(p, at, { fill: '#ffffff', stroke: INK, w: 0.25 }), ...holePrims(p, at, INK));
  }
  for (const v of layout.vias) {
    out.push({ t: 'circle', ...at(v), r: v.diameter / 2, fill: '#ffffff', stroke: MUTED, w: 0.25 });
    out.push({ t: 'circle', ...at(v), r: v.drill / 2, fill: MUTED });
  }
  layout.jumpers.forEach((j, i) => {
    const a = at(j.a);
    const b = at(j.b);
    out.push({ t: 'poly', pts: [a, b], w: 0.6, color: JUMPER_INK, dash: [1.2, 0.9] });
    out.push({ t: 'text', x: (a.x + b.x) / 2 + 1.2, y: (a.y + b.y) / 2 - 1.2, text: `P${i + 1}`, size: 2.2, color: JUMPER_INK, bold: true });
  });
  for (const { inst, def, external, footprint } of layout.imported ? [] : layout.parts) {
    if (external) {
      for (const pin of def.pins) {
        const pad = layout.pads.find((p) => p.pins.includes(pinName(inst.ref, pin)));
        if (!pad) continue;
        const c = at(pad);
        out.push({ t: 'text', x: c.x + 1.6, y: c.y - 1.4, text: pinName(inst.ref, pin).replace('.', ' '), size: 2.2, color: JUMPER_INK, bold: true });
      }
      continue;
    }
    // En piezas horizontales, referencia arriba y valor abajo; en las verticales, a un lado.
    const sb = footprint && !footprint.generic ? silk.get(inst.ref)?.box : undefined;
    const box = sb ? { x: sb.x0, y: sb.y0, width: sb.x1 - sb.x0, height: sb.y1 - sb.y0 } : componentBounds(inst, def);
    const p0 = at({ x: box.x, y: box.y });
    const p1 = at({ x: box.x + box.width, y: box.y + box.height });
    const [left, right, top, bottom] = [Math.min(p0.x, p1.x), Math.max(p0.x, p1.x), Math.min(p0.y, p1.y), Math.max(p0.y, p1.y)];
    const value = def.valueProperty === undefined ? undefined : displayValue(def, inst);
    if (box.width >= box.height) {
      out.push({ t: 'text', x: (left + right) / 2, y: top - 1, text: inst.ref, size: 2.4, color: PART_INK, anchor: 'middle', bold: true });
      if (value) out.push({ t: 'text', x: (left + right) / 2, y: bottom + 3, text: value, size: 2, color: MUTED, anchor: 'middle' });
    } else {
      const mid = (top + bottom) / 2;
      out.push({ t: 'text', x: right + 1.5, y: mid - 0.5, text: inst.ref, size: 2.4, color: PART_INK, bold: true });
      if (value) out.push({ t: 'text', x: right + 1.5, y: mid + 2.3, text: value, size: 2, color: MUTED });
    }
  }
  return out;
}

const dec = (v: number): string => (Math.round(v * 10) / 10).toString().replace('.', ',');

/** Agujeros agrupados por broca: «Agujeros: 18 de 0,8 mm y 6 de 1 mm.» */
export function drillGroups(layout: PcbLayout): { readonly drill: number; readonly count: number }[] {
  const by = new Map<number, number>();
  // Los pads de superficie no llevan agujero.
  for (const p of [...layout.pads, ...layout.vias]) if (p.drill > 0) by.set(p.drill, (by.get(p.drill) ?? 0) + 1);
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([drill, count]) => ({ drill, count }));
}

function countHoles(layout: PcbLayout): string {
  const groups = drillGroups(layout).map((g) => t('{0} de {1} mm', { 0: g.count, 1: dec(g.drill) }));
  const list = groups.length > 1 ? `${groups.slice(0, -1).join(', ')} y ${groups[groups.length - 1] ?? ''}` : (groups[0] ?? '0');
  return t('Agujeros: {0}.', { 0: list });
}

/**
 * Hojas del diseño de placa:
 *  1. cobre visto desde el lado del cobre, para calcarlo directamente sobre la placa;
 *  2. lado de las piezas: dónde va cada una, los puentes y los agujeros a perforar;
 *  3. cobre visto desde arriba, para transferencia de tóner (planchado);
 *  4. lista de piezas, puentes, avisos y pasos.
 */
export function pcbSheets(layout: PcbLayout, name: string): Sheet[] {
  const f = frame(layout);
  const a4 = (f.width === 210 && f.height === 297) || (f.width === 297 && f.height === 210);
  const size = t('Placa de {0} × {1} mm, tamaño real.{2}', { 0: dec(layout.board.width * PITCH_MM), 1: dec(layout.board.height * PITCH_MM), 2: a4 ? '' : t(' No cabe en A4: imprime en A3 o pide «Póster / varias hojas» sin reducir.') });
  const copperSide = mapper(layout, f, true);
  const top = mapper(layout, f, false);
  if (layout.sides === 2) return doubleSheets(layout, name, f, size);
  const sheets: Sheet[] = [
    {
      title: t('Cobre para calcar (visto desde el lado del cobre)'),
      width: f.width,
      height: f.height,
      prims: [
        ...header(name, t('Cobre para calcar (visto desde el lado del cobre)'), [
          size,
          t('Pon la hoja sobre la cara de cobre, calca pistas y pads (papel carbón o punzón) y repásalos con rotulador indeleble.'),
          t('En azul, la pieza y la patilla que se sueldan en cada pad. La esquina recortada es la misma en todas las hojas.'),
        ]),
        ...outline(layout, copperSide),
        ...copperPrims(layout, copperSide),
        ...padLabels(layout, copperSide),
        ...scaleBar(f, layout),
      ],
    },
    {
      title: t('Lado de las piezas y perforado (visto desde arriba)'),
      width: f.width,
      height: f.height,
      prims: [
        ...header(name, t('Lado de las piezas y perforado (visto desde arriba)'), [
          size,
          t('{0} Perfora en el centro de cada pad.', { 0: countHoles(layout) }),
          layout.jumpers.length > 0 ? t('Los {0} puentes (P1, P2…) son trozos de cable por este lado: salvan cruces entre pistas.', { 0: layout.jumpers.length }) : t('Las pistas en gris están debajo, en la cara de cobre.'),
        ]),
        ...outline(layout, top),
        ...partsPrims(layout, top),
        ...scaleBar(f, layout),
      ],
    },
    {
      title: t('Cobre para transferencia de tóner (visto desde arriba)'),
      width: f.width,
      height: f.height,
      prims: [
        ...header(name, t('Cobre para transferencia de tóner (visto desde arriba)'), [
          size,
          t('Imprime con láser en papel satinado, apoya la hoja boca abajo sobre el cobre y plancha: queda en el sentido correcto.'),
          t('Para calcar a mano usa la primera hoja, no esta.'),
        ]),
        ...outline(layout, top),
        ...copperPrims(layout, top),
        ...scaleBar(f, layout),
      ],
    },
    infoSheet(layout, name, f),
  ];
  return sheets;
}

/** Las dos caras de cobre para calcar y para tóner, el lado de las piezas y la lista. */
function doubleSheets(layout: PcbLayout, name: string, f: Frame, size: string): Sheet[] {
  const straight = mapper(layout, f, false);
  const mirrored = mapper(layout, f, true);
  const bottom = sideOf(layout, 'bottom');
  const top = sideOf(layout, 'top');
  const page = (title: string, lines: readonly string[], at: (p: Point) => Point, prims: Prim[]): Sheet => ({
    title,
    width: f.width,
    height: f.height,
    prims: [...header(name, title, [size, ...lines]), ...outline(layout, at), ...prims, ...scaleBar(f, layout)],
  });
  const align = layout.imported
    ? t('Alinea las dos caras con los agujeros: perfora primero y usa tres pads alejados como guía.')
    : t('Alinea las dos caras con los agujeros: perfora primero y usa tres pads alejados como guía. La esquina recortada es la misma en todas.');
  return [
    page(t('Cobre de abajo para calcar (visto desde abajo)'), [t('Es la cara donde se sueldan las patillas.'), align], mirrored, [...copperPrims(bottom, mirrored), ...(layout.plane ? [] : padLabels(bottom, mirrored))]),
    page(t('Cobre de arriba para calcar (visto desde arriba)'), [t('Es la cara de las piezas.'), align], straight, [...copperPrims(top, straight), ...padLabels(top, straight)]),
    page(
      t('Lado de las piezas y perforado (visto desde arriba)'),
      [t('{0} Perfora en el centro de cada pad.', { 0: countHoles(layout) }), t('Pistas de abajo en gris y de arriba en azul. Los círculos grises sin nombre son las {0} vías.', { 0: layout.vias.length })],
      straight,
      partsPrims(layout, straight),
    ),
    page(t('Cobre de abajo para tóner'), [t('Imprime con láser en papel satinado, apoya la hoja boca abajo sobre el cobre y plancha: queda en el sentido correcto.'), align], straight, copperPrims(bottom, straight)),
    page(t('Cobre de arriba para tóner'), [t('Imprime con láser en papel satinado, apoya la hoja boca abajo sobre el cobre y plancha: queda en el sentido correcto.'), align], mirrored, copperPrims(top, mirrored)),
    infoSheet(layout, name, f),
  ];
}

const singleSteps = (): string[] => [
  t('1. Imprime al 100 % y comprueba la barra de 50 mm.'),
  t('2. Lija la placa con lana de acero y límpiala con alcohol.'),
  t('3. Calca la hoja 1 sobre el cobre (o plancha la hoja 3 si usas tóner) y repasa con rotulador indeleble.'),
  t('4. Graba en cloruro férrico (o persulfato), enjuaga y quita la tinta con alcohol o acetona.'),
  t('5. Marca el centro de cada pad con un punzón y perfora: {0} mm para patillas finas, {1} mm para patillas gruesas, cables y puentes.', { 0: dec(DRILL_MM), 1: dec(DRILL_WIRE_MM) }),
  t('6. Coloca las piezas según la hoja 2, suelda los puentes primero y luego las piezas.'),
  t('Cada pieza usa su huella real (entre corchetes): la separación entre agujeros es la de la pieza de verdad.'),
  t('Respeta las marcas: banda del diodo, cara plana del transistor y del LED, franja «−» del electrolítico y muesca del integrado.'),
];

const doubleSteps = (): string[] => [
  t('1. Imprime al 100 % y comprueba la barra de 50 mm.'),
  t('2. Lija las dos caras con lana de acero y límpialas con alcohol.'),
  t('3. Perfora los agujeros con la hoja de las piezas como guía: sirven para alinear las dos caras.'),
  t('4. Pasa el dibujo de cada cara (calcado o con tóner), graba en cloruro férrico y quita la tinta.'),
  t('5. En casa los agujeros no quedan metalizados: mete un hilo en cada vía y suéldalo por las dos caras.'),
  t('6. Por lo mismo, suelda cada patilla por arriba y por abajo si le llega una pista en las dos caras.'),
  t('Si la encargas a un fabricante, usa el Gerber: las vías y los agujeros ya vienen metalizados.'),
];

function infoSheet(layout: PcbLayout, name: string, f: Frame): Sheet {
  const lines: { text: string; bold?: boolean; color?: string }[] = [];
  lines.push({ text: t('Piezas'), bold: true });
  for (const { inst, def, external, footprint } of layout.parts) {
    const value = def.valueProperty === undefined ? undefined : displayValue(def, inst);
    const where = external ? t('  (fuera de la placa: suelda sus cables en los pads marcados)') : footprint ? `  [${footprint.name}]` : '';
    lines.push({ text: `${inst.ref}  ${def.name}${value ? ` · ${value}` : ''}${where}` });
  }
  lines.push({ text: '' });
  if (layout.jumpers.length > 0) {
    lines.push({ text: t('Puentes'), bold: true });
    layout.jumpers.forEach((j, i) => lines.push({ text: t('P{0}  cable de {1} mm por el lado de las piezas', { 0: i + 1, 1: mmLen(j) }) }));
    lines.push({ text: '' });
  }
  if (layout.warnings.length > 0) {
    lines.push({ text: t('Revisa antes de fabricar'), bold: true, color: '#b91c1c' });
    for (const w of layout.warnings) lines.push({ text: w, color: '#b91c1c' });
    lines.push({ text: '' });
  }
  lines.push({ text: t('Pasos'), bold: true });
  (layout.sides === 2 ? doubleSteps() : singleSteps()).forEach((text) => lines.push({ text }));

  const prims: Prim[] = header(name, t('Piezas, puentes y pasos'), [countHoles(layout)]);
  let y = 42;
  for (const l of lines) {
    for (const text of wrap(l.text, 110)) {
      prims.push({ t: 'text', x: 15, y, text, size: l.bold ? 3.4 : 2.9, color: l.color ?? INK, ...(l.bold ? { bold: true } : {}) });
      y += l.bold ? 5.5 : 4.4;
    }
    if (l.text === '') y += 1;
  }
  return { title: t('Piezas, puentes y pasos'), width: f.width, height: Math.max(f.height, y + 15), prims };
}

const mmLen = (j: { a: Point; b: Point }) => (Math.round(Math.hypot(j.a.x - j.b.x, j.a.y - j.b.y) * PITCH_MM * 10) / 10).toString().replace('.', ',');

function wrap(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > max) {
      out.push(line);
      line = `    ${word}`;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}
