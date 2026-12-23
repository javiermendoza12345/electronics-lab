import { orient, type Rotation } from '@elab/component-sdk';
import type { Point } from '../../../stores/circuit/geometry';
import { placeFootprint, type PlacedFootprint } from '../pcb/footprints';
import { outlinePts } from '../pcb/gerber';
import { pinName, type PcbLayout, type PcbPart } from '../pcb/layout';
import type { PcbRules } from '../pcb/rules';
import { TRACE_MM } from '../pcb/sheets';
import { footprintSilk, layoutSilk, type SilkShape } from '../pcb/silk';
import { EXPORT_MM, LIB, hiddenFields, kicadValue, pinNumbers, stableUuid } from './parts';
import { symbolUuid } from './schematic';
import { q, writeSexpr, type Out } from './sexpr';

/**
 * Placa de KiCad (`.kicad_pcb`) con la misma colocación, pistas, vías y plano de tierra que el
 * diseño de la aplicación, y su biblioteca de huellas (`.pretty`).
 *
 * Cada huella se guarda una vez, sin girar, y la placa dice dónde va y con qué giro, como en
 * cualquier diseño de KiCad: así se puede mover, girar o cambiar por otra de sus bibliotecas.
 */

const PCB_VERSION = '20221018';
/** KiCad pone aquí su nombre al guardar: así se sabe si alguien ha tocado la placa. */
const GENERATOR = 'electronics_lab';
export const isUntouched = (text: string): boolean => new RegExp(String.raw`\(generator "?${GENERATOR}\b`).test(text.slice(0, 500));
/** Sitio de la esquina de la placa en la hoja, en mm (múltiplo de la rejilla). */
const ORIGIN_MM = 50.8;

const mm = (v: number): number => v * EXPORT_MM;
const FONT = (size: number): Out => ['effects', ['font', ['size', size, size], ['thickness', 0.15]]];

interface Hole {
  readonly number: string;
  /** Respecto al primer agujero, en mm. */
  readonly at: Point;
  readonly diameter: number;
  readonly drill: number;
}

/** Huella sin girar, con el origen en su primer agujero. */
interface Shape {
  readonly title: string;
  readonly holes: readonly Hole[];
  readonly silk: readonly SilkShape[];
}

export interface BoardFootprint {
  readonly name: string;
  readonly text: string;
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;
/** Giro de KiCad (grados, contra el reloj visto en pantalla). */
const turn = (p: Point, degrees: Rotation): Point => orient(p, ((360 - degrees) % 360) as Rotation, false);

const silkRelative = (shapes: readonly SilkShape[], from: Point): SilkShape[] => {
  const rel = (p: Point): Point => ({ x: round(mm(p.x - from.x)), y: round(mm(p.y - from.y)) });
  return shapes.map((s) => (s.t === 'poly' ? { ...s, pts: s.pts.map(rel) } : s.t === 'circle' ? { ...s, c: rel(s.c), r: mm(s.r) } : { ...s, at: rel(s.at) }));
};

function shapeOf(fp: PlacedFootprint, numbers: ReadonlyMap<string, string>): { shape: Shape; origin: Point } {
  const holes = [...[...fp.pads].map(([id, at]) => ({ number: numbers.get(id) ?? id, at })), ...fp.free.map((f) => ({ number: f.label, at: f.at }))];
  const origin = holes[0]?.at ?? fp.center;
  return {
    origin,
    shape: {
      title: fp.name,
      holes: holes.map((h) => ({ number: h.number, at: { x: round(mm(h.at.x - origin.x)), y: round(mm(h.at.y - origin.y)) }, diameter: fp.padMm, drill: fp.drillMm })),
      silk: silkRelative(footprintSilk(fp), origin),
    },
  };
}

const near = (a: Point, b: Point): boolean => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

/** Huella de una pieza sin girar, con el giro que la deja como está en la placa. */
function normalized(part: PcbPart, fp: PlacedFootprint): { shape: Shape; origin: Point; angle: Rotation } {
  const numbers = pinNumbers(part.def, part.inst.props);
  const real = shapeOf(fp, numbers);
  const base = placeFootprint({ ...part.inst, position: { x: 0, y: 0 }, rotation: 0, flipped: false }, part.def);
  const flat = shapeOf(base, numbers).shape;
  for (const angle of [0, 90, 180, 270] as const) {
    const pads = flat.holes.every((h, i) => near(turn(h.at, angle), real.shape.holes[i]?.at ?? { x: Infinity, y: Infinity }));
    const mark = !base.mark || !fp.mark || near(turn(base.mark, angle), fp.mark);
    if (pads && mark) return { shape: flat, origin: real.origin, angle };
  }
  // Reflejada en el esquema: es otra huella.
  return { shape: real.shape, origin: real.origin, angle: 0 };
}

const fileSafe = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('Ø', 'D')
    .replaceAll('"', 'in')
    .replaceAll('×', 'x')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^A-Za-z0-9.]+/g, '_')
    .replace(/^_|_$/g, '');

/** Hueco entre la serigrafía y el cobre de un pad, en mm. */
const SILK_GAP = 0.2;

/** Trozos del tramo a→b que no pisan ningún pad (la tinta sobre el pad estorba al soldar). */
function clipToPads(a: Point, b: Point, holes: readonly Hole[]): [Point, Point][] {
  const d = { x: b.x - a.x, y: b.y - a.y };
  const len2 = d.x * d.x + d.y * d.y;
  if (len2 === 0) return [];
  let free: [number, number][] = [[0, 1]];
  for (const h of holes) {
    const r = h.diameter / 2 + SILK_GAP;
    const m = ((h.at.x - a.x) * d.x + (h.at.y - a.y) * d.y) / len2;
    const off = Math.hypot(a.x + m * d.x - h.at.x, a.y + m * d.y - h.at.y);
    if (off >= r) continue;
    const half = Math.sqrt((r * r - off * off) / len2);
    free = free.flatMap(([from, to]): [number, number][] => [
      [from, Math.min(to, m - half)],
      [Math.max(from, m + half), to],
    ]);
    free = free.filter(([from, to]) => (to - from) * Math.sqrt(len2) > 0.05);
  }
  const at = (v: number): Point => ({ x: round(a.x + v * d.x), y: round(a.y + v * d.y) });
  return free.map(([from, to]) => [at(from), at(to)]);
}

function silkOut(s: SilkShape, layer: string, holes: readonly Hole[], tag: (id: string) => Out[], id: string): Out[] {
  const stroke: Out = ['stroke', ['width', 0.15], ['type', 'solid']];
  if (s.t === 'circle') return [['fp_circle', ['center', s.c.x, s.c.y], ['end', s.c.x + s.r, s.c.y], stroke, ['fill', 'none'], ['layer', q(layer)], ...tag(id)]];
  if (s.t === 'text') return [];
  const pts = s.close ? [...s.pts, s.pts[0] as Point] : s.pts;
  return pts
    .slice(1)
    .flatMap((b, i) => clipToPads(pts[i] as Point, b, holes))
    .map(([a, b], i): Out => ['fp_line', ['start', a.x, a.y], ['end', b.x, b.y], stroke, ['layer', q(layer)], ...tag(`${id}.${i}`)]);
}

interface Placement {
  readonly id: string;
  readonly name: string;
  readonly shape: Shape;
  readonly origin: Point;
  readonly angle: Rotation;
  readonly ref: string;
  readonly value: string;
  readonly refAt: Point;
  /** Red de cada agujero, en el orden de la huella. */
  readonly nets: readonly (string | undefined)[];
  readonly fields?: Readonly<Record<string, string>>;
  /** Pieza del esquema a la que pertenece; los puentes no tienen. */
  readonly componentId?: string;
}

function footprintOut(shape: Shape, name: string, placed?: { readonly p: Placement; readonly at: readonly [number, number]; readonly uuid: (id: string) => string; readonly net: (id: string) => Out[]; readonly path: string | null }): Out {
  const tag = (id: string): Out[] => (placed ? [['tstamp', placed.uuid(id)]] : [['tstamp', stableUuid(`${name}|${id}`)]]);
  const center = { x: shape.holes.reduce((s, h) => s + h.at.x, 0) / Math.max(1, shape.holes.length), y: shape.holes.reduce((s, h) => s + h.at.y, 0) / Math.max(1, shape.holes.length) };
  const refAt = placed ? placed.p.refAt : { x: center.x, y: Math.min(...shape.holes.map((h) => h.at.y)) - 3 };
  return [
    'footprint',
    q(placed ? `${LIB}:${name}` : name),
    ...(placed ? [] : [['version', PCB_VERSION], ['generator', GENERATOR]]),
    ['layer', q('F.Cu')],
    ...tag('huella'),
    ...(placed ? [['at', ...placed.at, placed.p.angle]] : []),
    ['descr', q(shape.title)],
    // Los campos ocultos del símbolo, también aquí: si no, KiCad avisa de que falta alguno.
    ...Object.entries(placed?.p.fields ?? {}).map(([k, v]): Out => ['property', q(k), q(v)]),
    ...(placed?.path ? [['path', q(placed.path)]] : []),
    ['attr', 'through_hole', ...(placed && !placed.path ? ['board_only', 'exclude_from_pos_files', 'exclude_from_bom'] : [])],
    ['fp_text', 'reference', q(placed?.p.ref ?? 'REF**'), ['at', refAt.x, refAt.y, 0], ['layer', q('F.SilkS')], FONT(1), ...tag('ref')],
    ['fp_text', 'value', q(placed?.p.value ?? name), ['at', center.x, center.y, 0], ['layer', q('F.Fab')], FONT(1), ...tag('valor')],
    ...shape.silk.flatMap((s, i) => [...silkOut(s, 'F.SilkS', shape.holes, tag, `s${i}`), ...silkOut(s, 'F.Fab', [], tag, `f${i}`)]),
    ...shape.holes.map((h, i): Out => [
      'pad',
      q(h.number),
      'thru_hole',
      'circle',
      ['at', h.at.x, h.at.y, ...(placed && placed.p.angle !== 0 ? [placed.p.angle] : [])],
      ['size', h.diameter, h.diameter],
      ['drill', h.drill],
      ['layers', q('*.Cu'), q('*.Mask')],
      ...(placed?.p.nets[i] === undefined ? [] : placed.net(placed.p.nets[i] as string)),
      ...tag(`pad${i}`),
    ]),
  ];
}

const LAYERS: Out = [
  'layers',
  ['0', q('F.Cu'), 'signal'],
  ['31', q('B.Cu'), 'signal'],
  ['32', q('B.Adhes'), 'user', q('B.Adhesive')],
  ['33', q('F.Adhes'), 'user', q('F.Adhesive')],
  ['34', q('B.Paste'), 'user'],
  ['35', q('F.Paste'), 'user'],
  ['36', q('B.SilkS'), 'user', q('B.Silkscreen')],
  ['37', q('F.SilkS'), 'user', q('F.Silkscreen')],
  ['38', q('B.Mask'), 'user'],
  ['39', q('F.Mask'), 'user'],
  ['40', q('Dwgs.User'), 'user', q('User.Drawings')],
  ['41', q('Cmts.User'), 'user', q('User.Comments')],
  ['44', q('Edge.Cuts'), 'user'],
  ['45', q('Margin'), 'user'],
  ['46', q('B.CrtYd'), 'user', q('B.Courtyard')],
  ['47', q('F.CrtYd'), 'user', q('F.Courtyard')],
  ['48', q('B.Fab'), 'user'],
  ['49', q('F.Fab'), 'user'],
];

/** Reparte nombres de huella: dos formas distintas nunca comparten nombre. */
class FootprintLibrary {
  private readonly byShape = new Map<string, string>();
  private readonly shapes = new Map<string, Shape>();

  add(shape: Shape): string {
    const id = JSON.stringify([shape.holes, shape.silk]);
    const known = this.byShape.get(id);
    if (known) return known;
    const base = fileSafe(shape.title) || 'Huella';
    let name = base;
    for (let n = 2; this.shapes.has(name); n++) name = `${base}_${n}`;
    this.byShape.set(id, name);
    this.shapes.set(name, shape);
    return name;
  }

  files(): BoardFootprint[] {
    return [...this.shapes].map(([name, shape]) => ({ name, text: `${writeSexpr(footprintOut(shape, name))}\n` }));
  }
}

export interface BoardPlan {
  readonly placements: readonly Placement[];
  readonly library: readonly BoardFootprint[];
  /** Huella de cada pieza, para el esquema. */
  readonly footprintOf: ReadonlyMap<string, string>;
}

/** Huellas de la placa con su sitio; se calcula antes que el esquema, que necesita sus nombres. */
export function planBoard(layout: PcbLayout, refs: ReadonlyMap<string, string>): BoardPlan {
  const library = new FootprintLibrary();
  const placements: Placement[] = [];
  const footprintOf = new Map<string, string>();
  const silk = new Map(layoutSilk(layout).map((s) => [s.ref, s]));
  const padAt = new Map(layout.pads.map((p) => [`${p.x},${p.y}`, p]));

  for (const part of layout.parts) {
    const { inst, def, footprint } = part;
    const ref = refs.get(inst.id) ?? inst.ref;
    const base = { id: inst.id, componentId: inst.id, ref, value: kicadValue(def, inst), fields: hiddenFields(inst) };
    if (footprint) {
      const { shape, origin, angle } = normalized(part, footprint);
      const name = library.add(shape);
      const text = silk.get(inst.ref)?.shapes.find((s) => s.t === 'text');
      const at = text?.t === 'text' ? { x: text.at.x + (text.anchor === 'start' ? (ref.length * 0.9 + 0.4) / EXPORT_MM / 2 : 0), y: text.at.y - (text.anchor === 'start' ? 0.25 : 0.1) } : footprint.center;
      const holes = [...footprint.pads.values(), ...footprint.free.map((f) => f.at)];
      placements.push({
        ...base,
        name,
        shape,
        origin,
        angle,
        // En la placa, el sitio del texto se guarda en el marco girado de la huella.
        refAt: turn({ x: mm(at.x - origin.x), y: mm(at.y - origin.y) }, ((360 - angle) % 360) as Rotation),
        nets: holes.map((h, i) => (i < footprint.pads.size ? padAt.get(`${h.x},${h.y}`)?.net : undefined)),
      });
      footprintOf.set(inst.id, name);
      continue;
    }
    // Piezas de fuera de la placa: un agujero para cada cable.
    const numbers = pinNumbers(def, inst.props);
    const wires = def.pins.flatMap((pin) => {
      const o = orient(pin.position, inst.rotation, inst.flipped);
      const at = { x: inst.position.x + o.x, y: inst.position.y + o.y };
      const pad = padAt.get(`${at.x},${at.y}`);
      return pad?.pins.includes(pinName(inst.ref, pin)) ? [{ number: numbers.get(pin.id) ?? pin.id, at, pad }] : [];
    });
    const origin = wires[0]?.at;
    if (!origin) continue;
    const shape: Shape = {
      title: `Cables ${def.name}`,
      holes: wires.map((w) => ({ number: w.number, at: { x: mm(w.at.x - origin.x), y: mm(w.at.y - origin.y) }, diameter: w.pad.diameter, drill: w.pad.drill })),
      silk: [],
    };
    const name = library.add(shape);
    placements.push({ ...base, name, shape, origin, angle: 0, refAt: { x: 0, y: -2 }, nets: wires.map((w) => w.pad.net) });
    footprintOf.set(inst.id, name);
  }

  layout.jumpers.forEach((j, i) => {
    const b = { x: mm(j.b.x - j.a.x), y: mm(j.b.y - j.a.y) };
    const hole = { diameter: 1.7, drill: 1 };
    const shape: Shape = {
      title: `Puente ${round(Math.hypot(b.x, b.y))} mm`,
      holes: [{ number: '1', at: { x: 0, y: 0 }, ...hole }, { number: '1', at: b, ...hole }],
      silk: [{ t: 'poly', pts: [{ x: 0, y: 0 }, b] }],
    };
    placements.push({ id: `puente${i}`, name: library.add(shape), shape, origin: j.a, angle: 0, ref: `JP${i + 1}`, value: 'Puente', refAt: { x: b.x / 2, y: b.y / 2 - 1.2 }, nets: [j.net, j.net] });
  });
  return { placements, library: library.files(), footprintOf };
}

export interface BoardInput {
  readonly layout: PcbLayout;
  readonly plan: BoardPlan;
  /** Nombre del archivo, el mismo que el del esquema. */
  readonly name: string;
  readonly title: string;
  readonly rules: PcbRules;
  readonly netNames: ReadonlyMap<string, string>;
}

export function buildBoard({ layout, plan, name, title, rules, netNames }: BoardInput): string {
  const { board } = layout;
  const at = (p: Point): [number, number] => [ORIGIN_MM + mm(p.x - board.x), ORIGIN_MM + mm(p.y - board.y)];
  const uuid = (id: string): string => stableUuid(`${name}|placa|${id}`);
  const tag = (id: string): Out => ['tstamp', uuid(id)];

  const ids = [...new Set([...plan.placements.flatMap((p) => p.nets), ...layout.traces.map((s) => s.net), ...layout.vias.map((v) => v.net)])].filter((n): n is string => n !== undefined && !n.startsWith('nc:'));
  const netName = (id: string): string => netNames.get(id) ?? id;
  const code = new Map(ids.map((id, i) => [id, i + 1]));
  const netRef = (id: string): Out[] => (code.has(id) ? [['net', code.get(id) as number, q(netName(id))]] : []);

  const outline = outlinePts(layout, at);
  const zone = (): Out[] => {
    if (!layout.plane) return [];
    const inset = Math.max(rules.minEdge, 0.5);
    const [x0, y0] = at(board);
    const [x1, y1] = at({ x: board.x + board.width, y: board.y + board.height });
    const c = 3 + inset * 0.42;
    const pts = [[x0 + c, y0 + inset], [x1 - inset, y0 + inset], [x1 - inset, y1 - inset], [x0 + inset, y1 - inset], [x0 + inset, y0 + c]] as const;
    return [
      [
        'zone',
        ['net', code.get('0') ?? 0],
        ['net_name', q(netName('0'))],
        ['layer', q('B.Cu')],
        tag('plano'),
        ['hatch', 'edge', 0.5],
        ['connect_pads', ['clearance', Math.max(rules.gap, 0.3)]],
        ['min_thickness', 0.25],
        ['filled_areas_thickness', 'no'],
        ['fill', 'yes', ['thermal_gap', 0.4], ['thermal_bridge_width', 0.4]],
        ['polygon', ['pts', ...pts.map(([x, y]): Out => ['xy', x, y])]],
      ],
    ];
  };

  return `${writeSexpr([
    'kicad_pcb',
    ['version', PCB_VERSION],
    ['generator', GENERATOR],
    ['general', ['thickness', 1.6]],
    ['paper', q('A4')],
    ['title_block', ['title', q(title)], ['comment', 1, q('Electronics Lab')]],
    LAYERS,
    ['setup', ['pad_to_mask_clearance', 0.05]],
    ['net', 0, q('')],
    ...ids.map((id): Out => ['net', code.get(id) as number, q(netName(id))]),
    ...plan.placements.map((p) =>
      footprintOut(p.shape, p.name, {
        p,
        at: at(p.origin),
        uuid: (id) => uuid(`${p.id}|${id}`),
        net: netRef,
        path: p.componentId === undefined ? null : `/${symbolUuid(name, p.componentId)}`,
      }),
    ),
    ...outline.slice(1).map((b, i): Out => ['gr_line', ['start', ...(outline[i] as [number, number])], ['end', ...b], ['stroke', ['width', 0.1], ['type', 'default']], ['layer', q('Edge.Cuts')], tag(`borde${i}`)]),
    ...layout.traces.map((s, i): Out => ['segment', ['start', ...at(s.a)], ['end', ...at(s.b)], ['width', s.width ?? TRACE_MM], ['layer', q(s.layer === 'top' ? 'F.Cu' : 'B.Cu')], ['net', code.get(s.net) ?? 0], tag(`pista${i}`)]),
    ...layout.vias.map((v, i): Out => ['via', ['at', ...at(v)], ['size', v.diameter], ['drill', v.drill], ['layers', q('F.Cu'), q('B.Cu')], ['net', code.get(v.net) ?? 0], tag(`via${i}`)]),
    ...zone(),
  ])}\n`;
}
