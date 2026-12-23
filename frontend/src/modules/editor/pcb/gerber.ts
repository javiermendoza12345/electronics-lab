import type { Point } from '../../../stores/circuit/geometry';
import { PITCH_MM, type PcbInnerLayer, type PcbLayout, type PcbVia } from './layout';
import { PLANE_BRUSH_MM } from './plane';
import { TRACE_MM, drillGroups, sideOf } from './sheets';
import { layoutSilk } from './silk';
import { strokeText } from './stroke-font';
import { zip } from './zip';

/**
 * Archivos de fabricación (Gerber RS-274X con atributos X2 y taladros Excellon) de la
 * placa: cobre abajo (y arriba en las de dos caras), serigrafía arriba. Es lo que piden los fabricantes de
 * placas (JLCPCB, PCBWay, Aisler…): se sube el ZIP tal cual y se eligen las capas que dice el LEEME.
 *
 * Coordenadas en mm con el origen en la esquina inferior izquierda de la placa e y hacia
 * arriba, vistas desde arriba (también las capas de abajo, como manda el formato).
 */

export const SILK_MM = 0.15;
const EDGE_MM = 0.1;
/** Holgura de la máscara alrededor de cada pad (por lado). */
const MASK_MARGIN_MM = 0.05;
const CHAMFER_MM = 3;

export interface GerberFile {
  readonly name: string;
  readonly text: string;
}

const f6 = (v: number): string => Math.round(v * 1e6).toString();
const mm3 = (v: number): string => (Math.round(v * 1000) / 1000).toFixed(3);

/** De la rejilla del esquema a mm de la placa. */
function mapper(layout: PcbLayout): (p: Point) => [number, number] {
  const { board } = layout;
  return (p) => [(p.x - board.x) * PITCH_MM, (board.y + board.height - p.y) * PITCH_MM];
}

/** Escritor de una capa: aperturas circulares, trazos y destellos. */
class Layer {
  private readonly apertures = new Map<string, number>();
  private readonly body: string[] = [];
  private current = -1;
  constructor(
    private readonly fileFunction: string,
    private readonly polarity: 'Positive' | 'Negative' = 'Positive',
  ) {}

  private aperture(d: number): void {
    const k = mm3(d);
    let code = this.apertures.get(k);
    if (code === undefined) {
      code = 10 + this.apertures.size;
      this.apertures.set(k, code);
    }
    if (code !== this.current) {
      this.body.push(`D${code}*`);
      this.current = code;
    }
  }

  flash(d: number, [x, y]: [number, number]): void {
    this.aperture(d);
    this.body.push(`X${f6(x)}Y${f6(y)}D03*`);
  }

  line(d: number, pts: readonly [number, number][]): void {
    const [first, ...rest] = pts;
    if (!first || rest.length === 0) return;
    this.aperture(d);
    this.body.push(`X${f6(first[0])}Y${f6(first[1])}D02*`);
    for (const [x, y] of rest) this.body.push(`X${f6(x)}Y${f6(y)}D01*`);
  }

  /** Superficie llena de cobre (una región), con su contorno repasado si se pide engordarla. */
  region(polygon: readonly [number, number][], grow = 0): void {
    const [first] = polygon;
    if (!first || polygon.length < 3) return;
    const closed = [...polygon, first];
    if (grow > 0) this.line(2 * grow, closed);
    // La apertura elegida no influye en una región, pero algunos visores exigen que haya una.
    if (this.current < 0) this.aperture(0.1);
    this.body.push('G36*', `X${f6(first[0])}Y${f6(first[1])}D02*`, ...closed.slice(1).map(([x, y]) => `X${f6(x)}Y${f6(y)}D01*`), 'G37*');
  }

  text(): string {
    const head = [
      '%TF.GenerationSoftware,Electronics Lab,Electronics Lab,1*%',
      `%TF.FileFunction,${this.fileFunction}*%`,
      `%TF.FilePolarity,${this.polarity}*%`,
      '%FSLAX46Y46*%',
      '%MOMM*%',
      '%LPD*%',
      ...[...this.apertures].map(([d, code]) => `%ADD${code}C,${d}*%`),
      'G01*',
    ];
    return [...head, ...this.body, 'M02*', ''].join('\n');
  }
}

/** Contorno de la placa: un rectángulo con la esquina superior izquierda en chaflán. */
export function outlinePts(layout: PcbLayout, at: (p: Point) => [number, number]): [number, number][] {
  const { x, y, width, height } = layout.board;
  const c = CHAMFER_MM / PITCH_MM;
  const pts = [
    { x: x + c, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y: y + c },
    { x: x + c, y },
  ];
  return pts.map(at);
}

/** Quita `ch` repetido al principio y al final (sin expresión regular: lineal en cualquier texto). */
function trimChar(text: string, ch: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === ch) start++;
  while (end > start && text[end - 1] === ch) end--;
  return text.slice(start, end);
}

/** Nombre de archivo seguro: «Mi radio AM» → «Mi_radio_AM». */
export const safeName = (name: string): string =>
  trimChar(
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '_'),
    '_',
  ) || 'placa';

export function gerberFiles(layout: PcbLayout, name: string): GerberFile[] {
  const at = mapper(layout);
  const base = safeName(name);

  const { imported } = layout;
  const pads = (l: Layer, side?: 'top' | 'bottom') => {
    for (const p of layout.pads) {
      if (side && p.layers && !p.layers.includes(side)) continue;
      // En las capas interiores solo aparecen los que atraviesan la placa.
      if (!side && p.drill === 0) continue;
      if (p.shape) for (const poly of p.shape) l.region(poly.map(at));
      else l.flash(p.diameter, at(p));
    }
  };
  const inner = (layer: PcbInnerLayer, i: number) => {
    const l = new Layer(`Copper,L${i + 2},Inr`);
    for (const f of layer.fills) l.region(f.pts.map(at));
    for (const s of layer.traces) l.line(s.width ?? TRACE_MM, [at(s.a), at(s.b)]);
    pads(l);
    for (const v of layer.vias) l.flash(v.diameter, at(v));
    return l;
  };
  const copper = (side: 'top' | 'bottom', fileFunction: string) => {
    const l = new Layer(fileFunction);
    for (const f of imported?.fills ?? []) if (f.layer === side) l.region(f.pts.map(at));
    const { plane, traces } = sideOf(layout, side);
    for (const s of [...(plane?.runs ?? []), ...(plane?.spokes ?? [])]) {
      // Una pasada de una sola celda es un punto, no un trazo.
      if (s.a.x === s.b.x && s.a.y === s.b.y) l.flash(PLANE_BRUSH_MM, at(s.a));
      else l.line(PLANE_BRUSH_MM, [at(s.a), at(s.b)]);
    }
    for (const s of traces) l.line(s.width ?? TRACE_MM, [at(s.a), at(s.b)]);
    pads(l, side);
    for (const v of layout.vias) if (!v.layers || v.layers.includes(side)) l.flash(v.diameter, at(v));
    return l;
  };

  const mask = (side: 'Bot' | 'Top') => {
    const l = new Layer(`Soldermask,${side}`, 'Negative');
    const face = side === 'Bot' ? 'bottom' : 'top';
    for (const p of layout.pads) {
      if (p.mask && !p.mask.includes(face)) continue;
      const margin = p.margin ?? MASK_MARGIN_MM;
      if (p.shape && p.shape.length > 0) for (const poly of p.shape) l.region(poly.map(at), margin);
      else l.flash((p.diameter || p.drill) + 2 * margin, at(p));
    }
    for (const o of imported?.openings ?? []) if (o.side === face) l.region(o.pts.map(at));
    return l;
  };

  const silk = new Layer('Legend,Top');
  const silkBottom = new Layer('Legend,Bot');
  const texts = (t: string, x: number, y: number, size: number, anchor: 'start' | 'middle') => {
    for (const s of strokeText(t, x, y, size, anchor)) silk.line(SILK_MM, s);
  };
  for (const part of layoutSilk(layout)) {
    for (const s of part.shapes) {
      if (s.t === 'poly') {
        const l = s.side === 'bottom' ? silkBottom : silk;
        if (s.fill) l.region(s.pts.map(at));
        if (s.width !== 0) l.line(s.width ?? SILK_MM, s.close ? [...s.pts, s.pts[0] as Point].map(at) : s.pts.map(at));
      }
      else if (s.t === 'circle') {
        const pts: [number, number][] = [];
        for (let i = 0; i <= 32; i++) pts.push(at({ x: s.c.x + Math.cos((i / 32) * 2 * Math.PI) * s.r, y: s.c.y + Math.sin((i / 32) * 2 * Math.PI) * s.r }));
        silk.line(SILK_MM, pts);
      } else {
        const [x, y] = at(s.at);
        texts(s.text, x, y, s.size, s.anchor);
      }
    }
  }
  // Puentes: una línea entre sus dos agujeros y su nombre (P1, P2…).
  layout.jumpers.forEach((j, i) => {
    const a = at(j.a);
    const b = at(j.b);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const r = 1.3 / Math.max(len, 1e-6);
    silk.line(SILK_MM, [
      [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r],
      [b[0] - (b[0] - a[0]) * r, b[1] - (b[1] - a[1]) * r],
    ]);
    texts(`P${i + 1}`, (a[0] + b[0]) / 2 + 0.6, (a[1] + b[1]) / 2 + 0.6, 1, 'start');
  });
  // Pads de los cables de piezas externas: su nombre (V1+, V1-…).
  for (const part of layout.parts) {
    if (!part.external) continue;
    for (const pad of layout.pads) {
      const pin = pad.pins.find((p) => p.startsWith(`${part.inst.ref}.`));
      if (!pin || pad.kind !== 'external') continue;
      const [x, y] = at(pad);
      texts(pin.replace('.', ''), x + pad.diameter / 2 + 0.4, y + 0.5, 1, 'start');
    }
  }

  const edge = new Layer('Profile,NP');
  if (imported) for (const o of imported.outline) edge.line(EDGE_MM, [...o.pts, o.pts[0] as Point].map(at));
  else edge.line(EDGE_MM, outlinePts(layout, at));

  return [
    ...(layout.sides === 2 ? [{ name: `${base}-F_Cu.gtl`, text: copper('top', 'Copper,L1,Top').text() }] : []),
    { name: `${base}-B_Cu.gbl`, text: copper('bottom', layout.sides === 2 ? `Copper,L${(imported?.inner.length ?? 0) + 2},Bot` : 'Copper,L1,Bot').text() },
    ...(imported?.inner ?? []).map((l, i) => ({ name: `${base}-${l.name.replace('.', '_')}.g${i + 1}`, text: inner(l, i).text() })),
    { name: `${base}-B_Mask.gbs`, text: mask('Bot').text() },
    { name: `${base}-F_Mask.gts`, text: mask('Top').text() },
    { name: `${base}-F_Silkscreen.gto`, text: silk.text() },
    ...(imported ? [{ name: `${base}-B_Silkscreen.gbo`, text: silkBottom.text() }] : []),
    { name: `${base}-Edge_Cuts.gm1`, text: edge.text() },
    { name: `${base}.drl`, text: excellon(layout, at) },
    { name: 'LEEME.txt', text: readme(layout, name, base) },
  ];
}

/** Taladros en Excellon (mm, con punto decimal), una herramienta por diámetro. */
function excellon(layout: PcbLayout, at: (p: Point) => [number, number]): string {
  const groups = drillGroups(layout);
  const out = ['M48', '; Electronics Lab', '; FORMAT={-:-/ absolute / metric / decimal}', 'FMAT,2', 'METRIC'];
  groups.forEach((g, i) => out.push(`T${i + 1}C${mm3(g.drill)}`));
  out.push('%', 'G90', 'G05');
  groups.forEach((g, i) => {
    out.push(`T${i + 1}`);
    for (const p of [...layout.pads, ...layout.vias.map((v): PcbVia & { readonly slot?: Point } => v)])
      if (p.drill === g.drill) {
        const { slot } = p;
        const xy = (q: Point): string => at(q).map((v, i) => `${'XY'[i]}${mm3(v)}`).join('');
        out.push(slot ? `${xy({ x: p.x - slot.x, y: p.y - slot.y })}G85${xy({ x: p.x + slot.x, y: p.y + slot.y })}` : xy(p));
      }
  });
  out.push('T0', 'M30', '');
  return out.join('\n');
}

const dec = (v: number): string => (Math.round(v * 10) / 10).toString().replace('.', ',');

function readme(layout: PcbLayout, name: string, base: string): string {
  const w = layout.board.width * PITCH_MM;
  const h = layout.board.height * PITCH_MM;
  const layers = 2 + (layout.imported?.inner.length ?? 0);
  return [
    `${name}: archivos para fabricar la placa`,
    '',
    layout.sides === 2
      ? `Placa de ${layers > 2 ? `${layers} capas` : 'dos caras'} de ${dec(w)} x ${dec(h)} mm. Al pedirla: ${layers} capas, espesor 1,6 mm, cobre 1 oz.`
      : `Placa de una cara de ${dec(w)} x ${dec(h)} mm. Al pedirla: 1 capa, espesor 1,6 mm, cobre 1 oz.`,
    'Sube este ZIP tal cual; el fabricante reconoce cada capa por su extensión.',
    '',
    ...(layout.sides === 2 ? [`${base}-F_Cu.gtl          cobre (cara de arriba)`] : []),
    `${base}-B_Cu.gbl          cobre (cara de abajo${layout.plane ? ', con plano de tierra' : ''})`,
    ...(layout.imported?.inner ?? []).map((l, i) => `${base}-${l.name.replace('.', '_')}.g${i + 1}         cobre interior ${i + 1}`),
    `${base}-B_Mask.gbs        máscara de soldadura de abajo`,
    `${base}-F_Mask.gts        máscara de soldadura de arriba`,
    `${base}-F_Silkscreen.gto  serigrafía (cara de las piezas)`,
    ...(layout.imported ? [`${base}-B_Silkscreen.gbo  serigrafía de abajo`] : []),
    `${base}-Edge_Cuts.gm1     contorno de la placa`,
    `${base}.drl               taladros (Excellon, mm): ${drillGroups(layout)
      .map((g) => `${g.count} de ${dec(g.drill)} mm`)
      .join(', ')}`,
    '',
    ...(layout.vias.length > 0 ? [`Lleva ${layout.vias.length} vías que unen las dos caras, cubiertas por la máscara.`] : []),
    layout.jumpers.length > 0
      ? `La placa lleva ${layout.jumpers.length} puentes (P1, P2...): trozos de cable que se sueldan por la cara de las piezas.`
      : 'La placa no lleva puentes.',
    ...(layout.warnings.length > 0 ? ['', 'Revisa antes de fabricar:', ...layout.warnings.map((x) => `- ${x}`)] : []),
    '',
    'Generado por Electronics Lab.',
    '',
  ].join('\r\n');
}

/** ZIP con todas las capas, listo para subir al fabricante. */
export function gerberZip(layout: PcbLayout, name: string): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  return zip(gerberFiles(layout, name).map((f) => ({ name: f.name, data: enc.encode(f.text) })));
}
