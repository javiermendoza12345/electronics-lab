import type { ComponentDefinition, SymbolShape } from '@elab/component-sdk';
import { buildNetlist, pinKey } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { boundsOf, componentBounds, endPosition, pinPosition, wirePath, type Point, type Rect, type Resolver } from '../../../stores/circuit/geometry';
import { EXPORT_MM, LIB, PINS_FIELD, hiddenFields, kicadValue, pinNumbers, stableUuid, withoutNumber } from './parts';
import { q, writeSexpr, type Out } from './sexpr';

/**
 * Esquema de KiCad (`.kicad_sch`) a partir del circuito.
 *
 * Aquí los cables unen lo que dicen sus extremos y el dibujo no cuenta; en KiCad manda el
 * dibujo: une todo lo que se toca. Por eso cada cable se copia solo si no toca cobre de otra
 * red; si lo toca, desaparece y sus extremos llevan la misma etiqueta de red. Lo que en el
 * circuito se une sin cable (protoboard, tierras de una placa) también se une con etiquetas.
 * Así la lista de redes de KiCad es siempre la del simulador.
 *
 * Se escribe el formato de KiCad 7 (2023), que abren esa versión y todas las posteriores.
 */

export const SCH_VERSION = '20230121';
const SYM_VERSION = '20220914';
const GENERATOR = 'electronics_lab';
/** Se quedan fuera del esquema: la protoboard es un soporte, no una pieza del circuito. */
const NOT_DRAWN = new Set(['board.breadboard']);
const GROUND_TYPE = 'power.ground';
const GROUND_NET = '0';
/** Márgenes de la hoja, en puntos de rejilla; abajo cabe el cajetín. */
const MARGIN = 10;
const MARGIN_BOTTOM = 18;
const PX_PER_POINT = 10;

export interface SchematicInput {
  readonly circuit: Circuit;
  /** Nombre del archivo: identifica el proyecto dentro del esquema. */
  readonly name: string;
  readonly title: string;
  readonly resolve: Resolver;
  /** Huella de cada pieza, con su biblioteca (id → «Biblioteca:Huella»); las que no están no van en la placa. */
  readonly footprints: ReadonlyMap<string, string>;
  /** Piezas que ya están en una placa de KiCad: conservan su referencia y sus números de patilla. */
  readonly fixed?: ReadonlyMap<string, FixedPart>;
}

export interface FixedPart {
  readonly ref: string;
  /** Número de patilla de cada pin. */
  readonly numbers: ReadonlyMap<string, string>;
  /** Valor escrito en la placa, si dice lo mismo que el del circuito («10uF» y «10µ»). */
  readonly value?: string;
}

export interface SchematicOutput {
  readonly schematic: string;
  /** Biblioteca de símbolos del proyecto (`.kicad_sym`). */
  readonly symbols: string;
  /** Nombre en KiCad de cada red del circuito, para que la placa use los mismos. */
  readonly netNames: ReadonlyMap<string, string>;
  /** Referencia y UUID de cada pieza, para enlazar la placa con el esquema. */
  readonly refs: ReadonlyMap<string, string>;
  readonly rootUuid: string;
  /** Referencias de las piezas que hubo que mover porque sus pines pisaban los de otra. */
  readonly moved: readonly string[];
}

interface Segment {
  readonly a: Point;
  readonly b: Point;
}

interface PlacedPin {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  readonly pinId: string;
  readonly at: Point;
  readonly net: string;
}

const key = (p: Point): string => `${p.x},${p.y}`;
const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;
const within = (v: number, a: number, b: number): boolean => v >= Math.min(a, b) && v <= Math.max(a, b);
const onSegment = (p: Point, s: Segment): boolean => (s.a.x === s.b.x ? p.x === s.a.x && within(p.y, s.a.y, s.b.y) : p.y === s.a.y && within(p.x, s.a.x, s.b.x));
const inside = (p: Point, s: Segment): boolean => onSegment(p, s) && !same(p, s.a) && !same(p, s.b);
/** KiCad uniría estos dos tramos (o los uniría al editarlos): solo se libra un cruce limpio. */
const touches = (s: Segment, t: Segment): boolean => onSegment(s.a, t) || onSegment(s.b, t) || onSegment(t.a, s) || onSegment(t.b, s);

/** Referencias como las admite KiCad: sin repetir y acabadas en número. */
export function kicadRefs(circuit: Circuit, fixed: ReadonlyMap<string, FixedPart> = new Map()): Map<string, string> {
  const used = new Set([...fixed.values()].map((f) => f.ref));
  const out = new Map<string, string>();
  for (const c of circuit.components) {
    const own = fixed.get(c.id);
    if (own) {
      out.set(c.id, own.ref);
      continue;
    }
    const clean = c.ref.replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^[^A-Za-z]+/, '') || 'U';
    let ref = /\d$/.test(clean) ? clean : `${clean}1`;
    const base = withoutNumber(ref);
    for (let n = 1; used.has(ref); n++) ref = `${base}${n}`;
    used.add(ref);
    out.set(c.id, ref);
  }
  return out;
}

/** Red de cada extremo de cable, también la de las uniones. */
function endNets(circuit: Circuit, netOfPin: ReadonlyMap<string, string>): (e: WireEnd) => string | undefined {
  const ofJunction = new Map<string, string>();
  const net = (e: WireEnd): string | undefined => ('junctionId' in e ? ofJunction.get(e.junctionId) : netOfPin.get(pinKey(e.componentId, e.pinId)));
  // Se propaga por los cables hasta que no quede unión sin red.
  for (let changed = true; changed; ) {
    changed = false;
    for (const w of circuit.wires) {
      const known = net(w.from) ?? net(w.to);
      if (known === undefined) continue;
      for (const e of [w.from, w.to]) {
        if (!('junctionId' in e) || ofJunction.has(e.junctionId)) continue;
        ofJunction.set(e.junctionId, known);
        changed = true;
      }
    }
  }
  return net;
}

/** Une los tramos alineados de una red que se solapan o se continúan. */
function mergeSegments(segments: readonly Segment[]): Segment[] {
  const lines = new Map<string, [number, number][]>();
  for (const s of segments) {
    if (same(s.a, s.b)) continue;
    const vertical = s.a.x === s.b.x;
    const id = vertical ? `v${s.a.x}` : `h${s.a.y}`;
    const span: [number, number] = vertical ? [Math.min(s.a.y, s.b.y), Math.max(s.a.y, s.b.y)] : [Math.min(s.a.x, s.b.x), Math.max(s.a.x, s.b.x)];
    lines.set(id, [...(lines.get(id) ?? []), span]);
  }
  const out: Segment[] = [];
  for (const [id, spans] of lines) {
    const at = Number(id.slice(1));
    const point = (v: number): Point => (id.startsWith('v') ? { x: at, y: v } : { x: v, y: at });
    spans.sort((a, b) => a[0] - b[0]);
    let current: [number, number] | undefined;
    for (const [from, to] of spans) {
      if (current && from <= current[1]) {
        current[1] = Math.max(current[1], to);
        continue;
      }
      if (current) out.push({ a: point(current[0]), b: point(current[1]) });
      current = [from, to];
    }
    if (current) out.push({ a: point(current[0]), b: point(current[1]) });
  }
  return out;
}

/** Corta un tramo en los puntos de unión, como hace KiCad al dibujar (la versión 7 lo necesita). */
function splitAt(s: Segment, points: readonly Point[]): Segment[] {
  const along = (p: Point): number => Math.abs(p.x - s.a.x) + Math.abs(p.y - s.a.y);
  const stops = [s.a, ...points.filter((p) => inside(p, s)).sort((a, b) => along(a) - along(b)), s.b];
  return stops.slice(1).map((b, i) => ({ a: stops[i] as Point, b }));
}

/** Piezas colocadas; la que tiene un pin encima del de otra red se lleva a un lado. */
function placeParts(circuit: Circuit, resolve: Resolver, netOfPin: ReadonlyMap<string, string>) {
  const taken = new Map<string, string>();
  const parts: { inst: ComponentInstance; def: ComponentDefinition; moved: boolean }[] = [];
  const conflicting: { inst: ComponentInstance; def: ComponentDefinition }[] = [];
  const pinsOf = (inst: ComponentInstance, def: ComponentDefinition) => def.pins.map((p) => ({ at: pinPosition(inst, def, p.id) as Point, net: netOfPin.get(pinKey(inst.id, p.id)) ?? `?${inst.id}:${p.id}` }));
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (!def || NOT_DRAWN.has(inst.typeId)) continue;
    const pins = pinsOf(inst, def);
    const own = new Map<string, string>();
    const clash = pins.some(({ at, net }) => {
      const other = taken.get(key(at)) ?? own.get(key(at));
      own.set(key(at), net);
      return other !== undefined && other !== net;
    });
    if (clash) {
      conflicting.push({ inst, def });
      continue;
    }
    for (const p of pins) taken.set(key(p.at), p.net);
    parts.push({ inst, def, moved: false });
  }
  if (conflicting.length === 0) return parts;
  // En fila por debajo de todo lo demás (también de los cables), donde no hay nada que pisar.
  const boxes = [...parts.map((p) => componentBounds(p.inst, p.def)), ...circuit.wires.flatMap((w) => wirePath(circuit, w, resolve) ?? []).map((p) => ({ ...p, width: 0, height: 0 }))];
  let x = Math.min(0, ...boxes.map((b) => Math.floor(b.x)));
  const y = Math.max(0, ...boxes.map((b) => Math.ceil(b.y + b.height))) + 6;
  for (const { inst, def } of conflicting) {
    const b = componentBounds(inst, def);
    const position = { x: inst.position.x + Math.ceil(x - b.x), y: inst.position.y + Math.ceil(y - b.y) };
    parts.push({ inst: { ...inst, position }, def, moved: true });
    x += Math.ceil(b.width) + 8;
  }
  return parts;
}

/** Dibujo del esquema con las reglas de KiCad: tramos, puntos de unión, etiquetas y tierras. */
interface Drawing {
  readonly segments: readonly Segment[];
  readonly dots: readonly Point[];
  readonly labels: readonly { readonly name: string; readonly at: Point }[];
  /** Tierras que hay que añadir donde la red 0 llega sin símbolo. */
  readonly grounds: readonly Point[];
  readonly unconnected: readonly Point[];
  /** Redes que llevan etiqueta (con el nombre que verá KiCad). */
  readonly named: ReadonlyMap<string, string>;
}

function islandsOf(pins: readonly Point[], segments: readonly Segment[], dots: ReadonlySet<string>): Point[][] {
  const nodes = [...new Map([...pins, ...segments.flatMap((s) => [s.a, s.b])].map((p) => [key(p), p])).values()];
  const group = nodes.map((_, i) => i);
  const find = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i] as number] as number;
    return i;
  };
  for (const s of segments) {
    const on = nodes.map((p, i) => ({ p, i })).filter(({ p }) => same(p, s.a) || same(p, s.b) || (dots.has(key(p)) && onSegment(p, s)));
    for (const n of on) group[find(n.i)] = find((on[0] as { i: number }).i);
  }
  const out = new Map<number, Point[]>();
  nodes.forEach((p, i) => out.set(find(i), [...(out.get(find(i)) ?? []), p]));
  return [...out.values()];
}

function draw(circuit: Circuit, resolve: Resolver, pins: readonly PlacedPin[], movedIds: ReadonlySet<string>, netOf: (e: WireEnd) => string | undefined): Drawing {
  const byId = new Map(circuit.components.map((c) => [c.id, c.typeId]));
  const drawable = (e: WireEnd): boolean => 'junctionId' in e || (!movedIds.has(e.componentId) && !NOT_DRAWN.has(byId.get(e.componentId) ?? '') && resolve(byId.get(e.componentId) ?? '') !== undefined);

  // 1. Cables que se pueden copiar tal cual.
  const accepted = new Map<string, Segment[]>();
  const vertices = new Map<string, Point[]>();
  const pinAt = new Map(pins.map((p) => [key(p.at), p.net]));
  for (const w of circuit.wires) {
    const net = netOf(w.from);
    const path = wirePath(circuit, w, resolve);
    if (net === undefined || !path || !drawable(w.from) || !drawable(w.to)) continue;
    const segs = path.slice(1).map((b, i): Segment => ({ a: path[i] as Point, b }));
    const foreignPin = pins.some((p) => p.net !== net && segs.some((s) => onSegment(p.at, s)));
    const foreignWire = [...accepted].some(([other, list]) => other !== net && list.some((t) => segs.some((s) => touches(s, t))));
    if (foreignPin || foreignWire) continue;
    accepted.set(net, [...(accepted.get(net) ?? []), ...segs]);
    vertices.set(net, [...(vertices.get(net) ?? []), ...path]);
  }

  const segments: Segment[] = [];
  const dots: Point[] = [];
  const labels = new Map<string, { name: string; at: Point }>();
  const grounds: Point[] = [];
  const unconnected: Point[] = [];
  const named = new Map<string, string>();
  const addLabel = (name: string, at: Point) => labels.set(`${name}|${key(at)}`, { name, at });

  const pinsByNet = new Map<string, PlacedPin[]>();
  for (const p of pins) pinsByNet.set(p.net, [...(pinsByNet.get(p.net) ?? []), p]);
  const userLabels = circuit.labels.flatMap((l) => {
    const net = netOf(l.attachedTo);
    const at = drawable(l.attachedTo) ? endPosition(circuit, l.attachedTo, resolve) : undefined;
    return net === undefined || net === GROUND_NET ? [] : [{ name: l.name, net, at }];
  });

  for (const [net, own] of pinsByNet) {
    const merged = mergeSegments(accepted.get(net) ?? []);
    // 2. Puntos de unión: donde algo toca un tramo por el medio o se juntan tres o más.
    const spots = [...new Map([...(vertices.get(net) ?? []), ...own.map((p) => p.at)].map((p) => [key(p), p])).values()];
    const here = spots.filter((p) => {
      const through = merged.filter((s) => inside(p, s)).length;
      const ends = merged.filter((s) => same(p, s.a) || same(p, s.b)).length + own.filter((o) => same(o.at, p)).length;
      return (through > 0 && through + ends > 1) || 2 * through + ends > 2;
    });
    dots.push(...here);
    segments.push(...merged.flatMap((s) => splitAt(s, here)));
    // 3. Lo que queda suelto se une por nombre.
    const islands = islandsOf(own.map((p) => p.at), merged, new Set(here.map(key)));
    const wanted = userLabels.filter((l) => l.net === net);
    if (net === GROUND_NET) {
      for (const island of islands) {
        const symbol = own.some((p) => p.inst.typeId === GROUND_TYPE && island.some((q2) => same(p.at, q2)));
        if (!symbol) grounds.push((own.find((p) => island.some((q2) => same(p.at, q2)))?.at ?? island[0]) as Point);
      }
      continue;
    }
    if (own.length === 1 && merged.length === 0 && wanted.length === 0) {
      unconnected.push((own[0] as PlacedPin).at);
      continue;
    }
    for (const l of wanted) if (l.at && islands.some((i) => i.some((p) => same(p, l.at as Point)))) addLabel(l.name, l.at);
    if (islands.length > 1 || wanted.length > 0) {
      named.set(net, net);
      for (const island of islands) {
        const at = (own.find((p) => island.some((q2) => same(p.at, q2)))?.at ?? island[0]) as Point;
        if (![...labels.values()].some((l) => l.name === net && island.some((p) => same(p, l.at)))) addLabel(net, at);
      }
    }
  }
  // Uniones con el pin de otra red encima no pueden darse: esos cables ya se han descartado.
  return { segments, dots: dots.filter((d) => pinAt.get(key(d)) !== undefined || segments.some((s) => onSegment(d, s))), labels: [...labels.values()], grounds, unconnected, named };
}

// ───────────────────────── Símbolos ─────────────────────────

const mm = (v: number): number => v * EXPORT_MM;
const FONT: Out = ['font', ['size', 1.27, 1.27]];
const effects = (...extra: Out[]): Out => ['effects', FONT, ...extra];
const STROKE: Out = ['stroke', ['width', 0.2032], ['type', 'default']];
const fill = (type: string): Out => ['fill', ['type', type]];

/** Trazo del símbolo; en las bibliotecas de KiCad la y crece hacia arriba. */
function shapeOut(s: SymbolShape): Out {
  const pts = (list: readonly number[], close: boolean): Out => {
    const out: Out[] = [];
    for (let i = 0; i + 1 < list.length; i += 2) out.push(['xy', mm(list[i] ?? 0), mm(-(list[i + 1] ?? 0))]);
    return ['pts', ...out, ...(close && out[0] ? [out[0]] : [])];
  };
  switch (s.type) {
    case 'line':
      return ['polyline', pts(s.points, false), STROKE, fill('none')];
    case 'polygon':
      return ['polyline', pts(s.points, true), STROKE, fill(s.filled ? 'outline' : 'none')];
    case 'rect':
      return ['rectangle', ['start', mm(s.x), mm(-s.y)], ['end', mm(s.x + s.width), mm(-s.y - s.height)], STROKE, fill('none')];
    case 'circle':
      return ['circle', ['center', mm(s.x), mm(-s.y)], ['radius', mm(s.radius)], STROKE, fill('none')];
    case 'text': {
      // El tamaño de letra de KiCad es la altura de las mayúsculas.
      const size = Math.max(0.6, mm(((s.size ?? 13) / PX_PER_POINT) * 0.62));
      return ['text', q(s.text.replace(/(.)\u0305/gu, '~{$1}')), ['at', mm(s.x), mm(-s.y), 0], ['effects', ['font', ['size', size, size]]]];
    }
  }
}

interface SymbolUnit {
  readonly def: ComponentDefinition;
  /** Número de patilla de cada pin. */
  readonly numbers: ReadonlyMap<string, string>;
}

interface LibSymbol {
  readonly name: string;
  readonly pinType: string;
  /** Más de una en los integrados con varias puertas u operacionales. */
  readonly units: readonly SymbolUnit[];
  readonly onBoard: boolean;
}

const slug = (typeId: string): string => typeId.split('.').slice(1).join('_').replace(/[^A-Za-z0-9_-]/g, '_');

/** El dibujo ya trae el trazo hasta el pin. */
const isDrawn = (def: ComponentDefinition, pin: Point): boolean =>
  def.symbol.shapes.some((s) => s.type === 'line' && s.points.some((x, i) => i % 2 === 0 && x === pin.x && s.points[i + 1] === pin.y));

/** Patilla que el dibujo no trae: del pin al borde de la caja, con su ángulo y su largo en KiCad. */
function lead(def: ComponentDefinition, pin: Point): readonly [angle: number, length: number] {
  const box = def.symbol.shapes.find((s) => s.type === 'rect');
  if (!box || isDrawn(def, pin)) return [0, 0];
  if (pin.x < box.x) return [0, box.x - pin.x];
  if (pin.x > box.x + box.width) return [180, pin.x - box.x - box.width];
  if (pin.y < box.y) return [270, box.y - pin.y];
  if (pin.y > box.y + box.height) return [90, pin.y - box.y - box.height];
  return [0, 0];
}

function libSymbol(s: LibSymbol, prefix: string): Out {
  const { name, units } = s;
  const { def } = units[0] as SymbolUnit;
  // El nombre de los pines solo se enseña si el dibujo no lo lleva ya escrito.
  const showNames = units.some((u) => u.def.pins.some((p) => lead(u.def, p.position)[1] > 0));
  const ground = def.typeId === GROUND_TYPE;
  const field = (k: string, v: string, at: readonly [number, number], hide: boolean): Out => ['property', q(k), q(v), ['at', at[0], at[1], 0], hide ? effects('hide') : effects()];
  const pinsOut = (u: SymbolUnit): Out[] =>
    u.def.pins.map((p): Out => {
      const [angle, length] = lead(u.def, p.position);
      return [
        'pin',
        ground ? 'power_in' : s.pinType,
        'line',
        ['at', mm(p.position.x), mm(-p.position.y), angle],
        ['length', mm(length)],
        ['name', q(ground ? 'GND' : pinLabel(p)), effects()],
        ['number', q(u.numbers.get(p.id) ?? p.id), effects()],
      ];
    });
  const [only] = units.length === 1 ? units : [];
  return [
    'symbol',
    q(`${prefix}${name}`),
    ...(ground ? [['power']] : []),
    ['pin_numbers', 'hide'],
    showNames ? ['pin_names', ['offset', 0.508]] : ['pin_names', ['offset', 0], 'hide'],
    ['in_bom', ground ? 'no' : 'yes'],
    ['on_board', s.onBoard || ground ? 'yes' : 'no'],
    field('Reference', ground ? '#PWR' : def.refPrefix, [0, 2.54], ground),
    field('Value', ground ? 'GND' : def.name, [0, ground ? -mm(2.6) : -2.54], false),
    field('Footprint', '', [0, 0], true),
    field('Datasheet', '~', [0, 0], true),
    field('ki_description', def.name, [0, 0], true),
    ...(only
      ? [
          ['symbol', q(`${name}_0_1`), ...only.def.symbol.shapes.map(shapeOut)],
          ['symbol', q(`${name}_1_1`), ...pinsOut(only)],
        ]
      : units.map((u, i): Out => ['symbol', q(`${name}_${i + 1}_1`), ...u.def.symbol.shapes.map(shapeOut), ...pinsOut(u)])),
  ];
}

/** Nombre corto del pin; si su identificador es solo un número, el nombre está en la etiqueta. */
const pinLabel = (p: { readonly id: string; readonly label: string }): string => (p.id.length <= 4 && !/^\d+$/.test(p.id) ? p.id : p.label).replaceAll('−', '-');

/** Aviso a la revisión eléctrica de KiCad de que la tierra está alimentada. */
const POWER_FLAG: Out = [
  'symbol',
  q('PWR_FLAG'),
  ['power'],
  ['pin_numbers', 'hide'],
  ['pin_names', ['offset', 0], 'hide'],
  ['in_bom', 'no'],
  ['on_board', 'yes'],
  ['property', q('Reference'), q('#FLG'), ['at', 0, 1.9, 0], effects('hide')],
  ['property', q('Value'), q('PWR_FLAG'), ['at', 0, 3.81, 0], effects()],
  ['property', q('Footprint'), q(''), ['at', 0, 0, 0], effects('hide')],
  ['property', q('Datasheet'), q('~'), ['at', 0, 0, 0], effects('hide')],
  ['symbol', q('PWR_FLAG_0_0'), ['pin', 'power_out', 'line', ['at', 0, 0, 90], ['length', 0], ['name', q('pwr'), effects()], ['number', q('1'), effects()]]],
  ['symbol', q('PWR_FLAG_0_1'), ['polyline', ['pts', ['xy', 0, 0], ['xy', 0, 1.27], ['xy', -1.016, 1.905], ['xy', 0, 2.54], ['xy', 1.016, 1.905], ['xy', 0, 1.27]], STROKE, fill('none')]],
];

/** Cambia el nombre de un símbolo de la biblioteca (en el esquema lleva delante el de la biblioteca). */
const renamed = (symbol: Out, name: string): Out => (symbol as readonly Out[]).map((v, i) => (i === 1 ? q(name) : v));

// ───────────────────────── Hoja ─────────────────────────

const PAPERS: readonly (readonly [string, number, number])[] = [
  ['A4', 297, 210],
  ['A3', 420, 297],
  ['A2', 594, 420],
  ['A1', 841, 594],
  ['A0', 1189, 841],
];

function sheetFor(bounds: Rect): { paper: Out; offset: Point } {
  const width = mm(bounds.width + 2 * MARGIN);
  const height = mm(bounds.height + MARGIN + MARGIN_BOTTOM);
  const fit = PAPERS.find(([, w, h]) => width <= w && height <= h);
  return {
    paper: fit ? ['paper', q(fit[0])] : ['paper', q('User'), Math.ceil(width), Math.ceil(height)],
    offset: { x: MARGIN - Math.floor(bounds.x), y: MARGIN - Math.floor(bounds.y) },
  };
}

/** Nombre de red tal como lo da KiCad a las que no llevan etiqueta: antes los pines con nombre propio. */
function autoNetName(pins: readonly { readonly ref: string; readonly name: string; readonly number: string }[]): string {
  const own = pins.filter((p) => p.name !== p.number);
  const names = own.length > 0 ? own.map((p) => `Net-(${p.ref}-${p.name})`) : pins.map((p) => `Net-(${p.ref}-Pad${p.number})`);
  return names.sort((a, b) => (a < b ? -1 : 1))[0] ?? '';
}

/** Texto de una etiqueta: KiCad reserva la barra (hojas) y las llaves. */
const labelText = (s: string): string => s.replace(/(^|[^~])\{/g, '$1{brace}').replaceAll('/', '{slash}').replace(/\s+/g, '_');

export function buildSchematic({ circuit, name, title, resolve, footprints, fixed = new Map() }: SchematicInput): SchematicOutput {
  const netlist = buildNetlist(circuit, { resolve });
  const parts = placeParts(circuit, resolve, netlist.netOfPin);
  const movedIds = new Set(parts.filter((p) => p.moved).map((p) => p.inst.id));
  const pins = parts.flatMap(({ inst, def }) =>
    def.pins.map((p): PlacedPin => ({ inst, def, pinId: p.id, at: pinPosition(inst, def, p.id) as Point, net: netlist.netOfPin.get(pinKey(inst.id, p.id)) ?? `?${inst.id}:${p.id}` })),
  );
  const netOfEnd = endNets(circuit, netlist.netOfPin);
  const drawing = draw(circuit, resolve, pins, movedIds, netOfEnd);

  const boxes = parts.map((p) => componentBounds(p.inst, p.def));
  const { paper, offset } = sheetFor(boundsOf([...boxes.flatMap((b) => [b, { x: b.x + b.width, y: b.y + b.height }]), ...drawing.segments.flatMap((s) => [s.a, s.b])]));
  const at = (p: Point): [number, number] => [mm(p.x + offset.x), mm(p.y + offset.y)];
  const root = stableUuid(`${name}|hoja`);
  const uuid = (id: string): Out => ['uuid', stableUuid(`${name}|${id}`)];
  const refs = kicadRefs(circuit, fixed);
  // Varias piezas con la misma referencia son las unidades de un integrado (U1A, U1B…).
  const unitsOf = new Map<string, string[]>();
  for (const { inst } of parts) {
    const own = fixed.get(inst.id);
    if (own) unitsOf.set(own.ref, [...(unitsOf.get(own.ref) ?? []), inst.id]);
  }
  const unitOf = (id: string): { readonly ids: readonly string[]; readonly number: number } => {
    const ids = unitsOf.get(fixed.get(id)?.ref ?? '') ?? [id];
    return { ids, number: ids.indexOf(id) + 1 };
  };
  const partOf = new Map(parts.map((p) => [p.inst.id, p]));
  const numbersOf = (inst: ComponentInstance, def: ComponentDefinition): ReadonlyMap<string, string> => {
    const own = fixed.get(inst.id)?.numbers;
    if (!own) return pinNumbers(def, inst.props);
    const taken = new Set(own.values());
    return new Map([...pinNumbers(def, inst.props)].map(([id, number]) => [id, own.get(id) ?? (taken.has(number) ? `${id}_` : number)]));
  };

  // Biblioteca: un símbolo por tipo (y otro si el encapsulado cambia el orden de las patillas).
  const library = new Map<string, LibSymbol>();
  const symbolOf = (inst: ComponentInstance, def: ComponentDefinition): LibSymbol => {
    const units = unitOf(inst.id).ids.map((id) => {
      const p = partOf.get(id) ?? { inst, def };
      return { def: p.def, numbers: numbersOf(p.inst, p.def) };
    });
    const id = units.map((u) => `${u.def.typeId}|${[...u.numbers.values()].join(',')}`).join('&');
    let s = library.get(id);
    if (!s) {
      const base = slug(def.typeId);
      const names = new Set([...library.values()].map((l) => l.name));
      let unique = base;
      for (let n = 2; names.has(unique); n++) unique = `${base}_${n}`;
      s = { name: unique, pinType: 'passive', units, onBoard: footprints.has(inst.id) };
      library.set(id, s);
    }
    return s;
  };

  const instances = (ref: string, unit = 1): Out => ['instances', ['project', q(name), ['path', q(`/${root}`), ['reference', q(ref)], ['unit', unit]]]];
  const placed: Out[] = [];
  let power = 0;
  const powerSymbol = (lib: string, value: string, prefix: string, p: Point, id: string, hideValue = false): Out => {
    const [x, y] = at(p);
    const ref = `${prefix}${String(++power).padStart(2, '0')}`;
    return [
      'symbol',
      ['lib_id', q(`${LIB}:${lib}`)],
      ['at', x, y, 0],
      ['unit', 1],
      ['in_bom', 'no'],
      ['on_board', 'yes'],
      ['dnp', 'no'],
      uuid(id),
      ['property', q('Reference'), q(ref), ['at', x, y + mm(3.4), 0], effects('hide')],
      ['property', q('Value'), q(value), ['at', x, y + (lib === 'PWR_FLAG' ? -3.81 : mm(2.6)), 0], hideValue ? effects('hide') : effects()],
      ['property', q('Footprint'), q(''), ['at', x, y, 0], effects('hide')],
      ['property', q('Datasheet'), q('~'), ['at', x, y, 0], effects('hide')],
      ['pin', q('1'), uuid(`${id}|1`)],
      instances(ref),
    ];
  };

  for (const { inst, def } of parts) {
    const lib = symbolOf(inst, def);
    const unit = unitOf(inst.id);
    const numbers = lib.units[unit.number - 1]?.numbers;
    const main = partOf.get(unit.ids[0] ?? inst.id) ?? { inst, def };
    const [x, y] = at(inst.position);
    // El giro de la aplicación va con el reloj y el de KiCad al revés; el espejo invierte el sentido.
    const angle = inst.flipped ? inst.rotation : (360 - inst.rotation) % 360;
    const box = componentBounds(inst, def);
    const upright = inst.rotation === 90 || inst.rotation === 270;
    const ground = def.typeId === GROUND_TYPE;
    const ref = ground ? `#PWR${String(++power).padStart(2, '0')}` : (refs.get(inst.id) ?? inst.ref);
    const value = ground ? 'GND' : (fixed.get(main.inst.id)?.value ?? kicadValue(main.def, main.inst));
    // El texto gira con el símbolo: con 90° en una pieza girada se lee en horizontal.
    const textAngle = upright ? 90 : 0;
    const side = (text: string): number => box.x + box.width + 0.6 + (text.length * 0.55) / 2;
    const tall = box.height > box.width && !ground;
    const refAt = tall ? { x: side(ref), y: box.y + box.height / 2 - 0.5 } : { x: box.x + box.width / 2, y: box.y - 0.7 };
    const valueAt = tall ? { x: side(value), y: box.y + box.height / 2 + 0.5 } : { x: box.x + box.width / 2, y: box.y + box.height + 0.7 };
    const field = (k: string, v: string, p: Point, hide: boolean): Out => ['property', q(k), q(v), ['at', ...at(p), textAngle], hide ? effects('hide') : effects()];
    const footprint = footprints.get(inst.id);
    placed.push([
      'symbol',
      ['lib_id', q(`${LIB}:${lib.name}`)],
      ['at', x, y, angle],
      ...(inst.flipped ? [['mirror', 'y']] : []),
      ['unit', unit.number],
      ['in_bom', footprint ? 'yes' : 'no'],
      ['on_board', footprint || ground ? 'yes' : 'no'],
      ['dnp', 'no'],
      ['uuid', symbolUuid(name, inst.id)],
      field('Reference', ref, refAt, ground),
      field('Value', value, valueAt, false),
      field('Footprint', footprint ?? '', inst.position, true),
      field('Datasheet', '~', inst.position, true),
      ...(ground ? [] : Object.entries(hiddenFields(inst)).map(([k, v]) => field(k, v, inst.position, true))),
      ...(fixed.has(inst.id) ? [field(PINS_FIELD, JSON.stringify(Object.fromEntries(numbers ?? [])), inst.position, true)] : []),
      ...def.pins.map((p): Out => ['pin', q(numbers?.get(p.id) ?? p.id), uuid(`${inst.id}|${p.id}`)]),
      instances(ref, unit.number),
    ]);
  }

  // Tierras que faltan y la marca de alimentación, sobre una cualquiera.
  let ground = [...library.values()].find((l) => l.units[0]?.def.typeId === GROUND_TYPE);
  const groundDef = resolve(GROUND_TYPE);
  if (!ground && drawing.grounds.length > 0 && groundDef) {
    ground = { name: slug(GROUND_TYPE), pinType: 'passive', units: [{ def: groundDef, numbers: new Map([['G', '1']]) }], onBoard: true };
    library.set(GROUND_TYPE, ground);
  }
  for (const p of drawing.grounds) placed.push(powerSymbol(ground?.name ?? '', 'GND', '#PWR', p, `tierra|${key(p)}`));
  const flagAt = drawing.grounds[0] ?? pins.find((p) => p.inst.typeId === GROUND_TYPE)?.at;
  if (flagAt) placed.push(powerSymbol('PWR_FLAG', 'PWR_FLAG', '#FLG', flagAt, 'marca', true));

  const symbols = [...library.values()].map((l) => libSymbol(l, ''));
  const names = [...library.values()].map((l) => l.name);
  if (flagAt) {
    symbols.push(POWER_FLAG);
    names.push('PWR_FLAG');
  }

  const boxOfPin = new Map(parts.map((p, i) => [p.inst.id, boxes[i] as Rect]));
  const label = (l: { readonly name: string; readonly at: Point }): Out => {
    // La etiqueta se escribe hacia fuera de la pieza.
    const pin = pins.find((p) => same(p.at, l.at));
    const box = pin && boxOfPin.get(pin.inst.id);
    const left = box !== undefined && l.at.x < box.x + box.width / 2 - 0.1;
    return ['label', q(labelText(l.name)), ['at', ...at(l.at), left ? 180 : 0], effects(['justify', left ? 'right' : 'left', 'bottom']), uuid(`etiqueta|${l.name}|${key(l.at)}`)];
  };

  const schematic: Out = [
    'kicad_sch',
    ['version', SCH_VERSION],
    ['generator', GENERATOR],
    ['uuid', root],
    paper,
    ['title_block', ['title', q(title)], ['comment', 1, q('Electronics Lab')]],
    ['lib_symbols', ...symbols.map((s, i) => renamed(s, `${LIB}:${names[i]}`))],
    ...drawing.dots.map((p): Out => ['junction', ['at', ...at(p)], ['diameter', 0], ['color', 0, 0, 0, 0], uuid(`union|${key(p)}`)]),
    ...drawing.unconnected.map((p): Out => ['no_connect', ['at', ...at(p)], uuid(`libre|${key(p)}`)]),
    ...drawing.segments.map((s): Out => ['wire', ['pts', ['xy', ...at(s.a)], ['xy', ...at(s.b)]], ['stroke', ['width', 0], ['type', 'default']], uuid(`cable|${key(s.a)}|${key(s.b)}`)]),
    ...drawing.labels.map(label),
    ...placed,
    ['sheet_instances', ['path', q('/'), ['page', q('1')]]],
  ];

  // Nombres de red de KiCad, para la placa.
  const labelsOf = new Map<string, string[]>();
  for (const l of circuit.labels) {
    const net = netOfEnd(l.attachedTo);
    if (net !== undefined) labelsOf.set(net, [...(labelsOf.get(net) ?? []), labelText(l.name)]);
  }
  const netNames = new Map<string, string>([[GROUND_NET, 'GND']]);
  for (const net of netlist.nets) {
    if (net.id === GROUND_NET) continue;
    const own = pins.filter((p) => p.net === net.id);
    const free = own.length === 1 && drawing.unconnected.some((u) => same(u, (own[0] as PlacedPin).at));
    // Los instrumentos no van en la placa y KiCad no los tiene en cuenta para el nombre.
    const onBoard = own.filter((p) => footprints.has(p.inst.id));
    const info = (onBoard.length > 0 ? onBoard : own).map((p) => {
      const pin = p.def.pins.find((d) => d.id === p.pinId);
      const unit = unitOf(p.inst.id);
      // En un integrado de varias unidades KiCad nombra la unidad: «Net-(U4A-Y)».
      const letter = unit.ids.length > 1 ? String.fromCodePoint(64 + unit.number) : '';
      return { ref: `${refs.get(p.inst.id) ?? ''}${letter}`, name: (pin ? pinLabel(pin) : p.pinId).replaceAll('/', '{slash}').replaceAll(' ', '_'), number: numbersOf(p.inst, p.def).get(p.pinId) ?? p.pinId };
    });
    const [first] = info;
    // Con varias etiquetas en la misma red, KiCad se queda con la primera por orden de letra.
    const [label = labelText(net.id)] = (labelsOf.get(net.id) ?? []).sort((a, b) => (a < b ? -1 : 1));
    if (drawing.named.has(net.id)) netNames.set(net.id, `/${label}`);
    else if (free && first) netNames.set(net.id, `unconnected-(${first.ref}-${first.name === first.number ? '' : `${first.name}-`}Pad${first.number})`);
    else netNames.set(net.id, autoNetName(info));
  }

  return {
    schematic: out(schematic),
    symbols: out(['kicad_symbol_lib', ['version', SYM_VERSION], ['generator', GENERATOR], ...symbols]),
    netNames,
    refs,
    rootUuid: root,
    moved: [...movedIds].map((id) => refs.get(id) ?? id),
  };
}

export const symbolUuid = (name: string, componentId: string): string => stableUuid(`${name}|pieza|${componentId}`);

const out = (node: Out): string => `${writeSexpr(node)}\n`;
