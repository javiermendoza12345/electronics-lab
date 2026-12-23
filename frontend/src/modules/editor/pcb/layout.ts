import type { ComponentDefinition } from '@elab/component-sdk';
import { buildNetlist, pinKey } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { boundsOf, pinPosition, wirePath, type Point, type Rect, type Resolver } from '../../../stores/circuit/geometry';
import { routeDouble } from './double';
import { DRILL_WIRE_MM, PAD_MM, placeFootprint, type PlacedFootprint } from './footprints';
import type { GroundPlane } from './plane';
import { PCB_RULES, type PcbRules } from './rules';
import type { PartSilk } from './silk';

/**
 * Diseño de placa de una cara (cobre abajo, piezas arriba) a partir del esquema.
 *
 * La placa conserva la disposición del esquema: cada unidad de rejilla mide 2,54 mm
 * (la separación de las patillas de los circuitos integrados) y cada cable es una pista.
 * Cada pieza deja los agujeros de su huella real (axial de 10,16 mm, TO-92, DIP-8…, ver
 * footprints.ts), centrada donde estaba el símbolo; el cobre une cada agujero con los
 * cables que llegaban al pin del esquema. Lo que en el esquema no es una pista se resuelve así:
 *  - dos cables de redes distintas que se cruzan: la pista se corta y el hueco se salva
 *    con un puente (un trozo de cable por el lado de las piezas);
 *  - una pista que tocaría otra red de cualquier otra forma (cables encimados, una patilla en
 *    medio): se quita y la vuelve a trazar el enrutador;
 *  - pines unidos sin cable (tierras, etiquetas de red, protoboard): un enrutador de
 *    laberinto busca la pista más corta y con menos codos que no toque otras redes;
 *    si no la hay, un puente.
 * Todo queda en unidades de rejilla; el dibujo pasa a milímetros.
 *
 * Con `sides: 2` solo se conserva la colocación de las piezas: las pistas las traza desde cero
 * el autoenrutador de dos caras (double.ts), con vías y, si se pide, plano de tierra (plane.ts).
 */

export const PITCH_MM = 2.54;

/** Piezas que no van en la placa ni dejan agujeros (instrumentos de medida, símbolos). */
const SKIPPED = new Set(['power.ground', 'board.breadboard', 'instrument.voltmeter', 'instrument.oscilloscope', 'logic.probe']);
/** Piezas que quedan fuera de la placa: solo dejan pads para soldar sus cables. */
const EXTERNAL_PREFIXES = ['power.dc-', 'power.ac-voltage', 'power.battery', 'power.solar-panel', 'power.am-antenna', 'power.fm-antenna', 'board.arduino', 'board.raspberry-pi', 'board.esp32', 'instrument.ammeter', 'logic.input', 'logic.clock', 'actuator.dc-motor', 'actuator.motor-driver', 'actuator.earphone', 'wiring.'];

export const isExternal = (typeId: string): boolean => EXTERNAL_PREFIXES.some((p) => typeId.startsWith(p));
/** Nombre corto de un pin en las hojas: «R1.1», «V1.+», «Q1.B» (el identificador, que es corto). */
export const pinName = (ref: string, pin: { readonly id: string; readonly label: string }): string => `${ref}.${pin.id.length <= 4 ? pin.id : pin.label}`;

export const isSkipped = (typeId: string): boolean => SKIPPED.has(typeId);

export type PadKind = 'part' | 'external' | 'jumper';

export interface PcbPad {
  readonly x: number;
  readonly y: number;
  readonly net: string;
  readonly kind: PadKind;
  /** Pines que caen en este pad, como «R1.1». */
  readonly pins: readonly string[];
  /** Diámetro del pad y del agujero, en mm. */
  readonly diameter: number;
  /** 0 en los pads de superficie, que no llevan agujero. */
  readonly drill: number;
  /** Solo en placas importadas. Cobre, si no es un círculo: uno o varios polígonos en la placa. */
  readonly shape?: readonly (readonly Point[])[];
  /** Caras con cobre (sin indicar, todas las de la placa). */
  readonly layers?: readonly ('top' | 'bottom')[];
  /** Caras con la máscara abierta (sin indicar, las dos). */
  readonly mask?: readonly ('top' | 'bottom')[];
  /** Lo que la máscara se separa del cobre, en mm (sin indicar, el de la aplicación). */
  readonly margin?: number;
  /** Agujero alargado: del centro a su extremo. */
  readonly slot?: Point;
}

export interface PcbSegment {
  readonly net: string;
  readonly a: Point;
  readonly b: Point;
  /** Cara de la pista; sin indicar, la de abajo (la única en las placas de una cara). */
  readonly layer?: 'top';
  /** Ancho en mm (por defecto, TRACE_MM). */
  readonly width?: number;
}

/** Agujero metalizado que une las pistas de las dos caras. */
export interface PcbVia {
  readonly x: number;
  readonly y: number;
  readonly net: string;
  readonly diameter: number;
  readonly drill: number;
  /** Vía ciega o enterrada (placas importadas): caras a las que llega. */
  readonly layers?: readonly ('top' | 'bottom')[];
}

/** Relleno de cobre de una zona. */
export interface PcbFill {
  readonly net: string;
  readonly pts: readonly Point[];
}

export interface PcbInnerLayer {
  readonly name: string;
  readonly traces: readonly PcbSegment[];
  readonly fills: readonly PcbFill[];
  /** Vías que llegan a esta capa. */
  readonly vias: readonly PcbVia[];
}

/** Lo que una placa importada trae hecho y la aplicación no traza. */
export interface ImportedArt {
  readonly outline: readonly { readonly pts: readonly Point[]; readonly hole: boolean }[];
  readonly fills: readonly (PcbFill & { readonly layer: 'top' | 'bottom' })[];
  readonly inner: readonly PcbInnerLayer[];
  /** Ventanas de la máscara de soldadura que no son de un pad. */
  readonly openings: readonly { readonly side: 'top' | 'bottom'; readonly pts: readonly Point[] }[];
  readonly silk: readonly PartSilk[];
  /** Referencias de las piezas soldadas por la cara de abajo. */
  readonly under: ReadonlySet<string>;
}

export interface PcbJumper {
  readonly net: string;
  readonly a: Point;
  readonly b: Point;
}

export interface PcbPart {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  readonly external: boolean;
  /** Huella en la placa (las piezas externas no tienen: solo dejan pads para sus cables). */
  readonly footprint?: PlacedFootprint;
}

export interface PcbLayout {
  readonly pads: readonly PcbPad[];
  readonly traces: readonly PcbSegment[];
  readonly jumpers: readonly PcbJumper[];
  readonly parts: readonly PcbPart[];
  readonly warnings: readonly string[];
  /** Contorno de la placa, en unidades de rejilla (con margen). */
  readonly board: Rect;
  readonly sides: 1 | 2;
  /** Contorno, zonas y serigrafía de una placa hecha en KiCad. */
  readonly imported?: ImportedArt;
  readonly vias: readonly PcbVia[];
  /** Relleno de tierra de la cara de abajo. */
  readonly plane?: GroundPlane;
  /** Pads donde coinciden patillas de redes distintas (piezas encimadas en el esquema). */
  readonly clashes: readonly { readonly x: number; readonly y: number; readonly pins: readonly string[] }[];
}

export interface PcbOptions {
  readonly sides?: 1 | 2;
  /** Plano de tierra (solo a dos caras y si el circuito tiene tierra). */
  readonly plane?: boolean;
  readonly rules?: PcbRules;
}

const key = (p: Point): string => `${p.x},${p.y}`;
const same = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** Punto dentro de un segmento ortogonal (extremos incluidos). */
function onSegment(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x) return p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y);
  if (a.y === b.y) return p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x);
  return false;
}

/** Cruce de dos segmentos ortogonales perpendiculares en el interior de ambos. */
function crossing(s: PcbSegment, t: PcbSegment): Point | undefined {
  const sh = s.a.y === s.b.y;
  const th = t.a.y === t.b.y;
  if (sh === th) return undefined;
  const h = sh ? s : t;
  const v = sh ? t : s;
  const p = { x: v.a.x, y: h.a.y };
  const inside = (q: Point, a: Point, b: Point) => onSegment(q, a, b) && !same(q, a) && !same(q, b);
  return inside(p, h.a, h.b) && inside(p, v.a, v.b) ? p : undefined;
}

/** Los segmentos se tocan (cualquier punto común). */
function touches(s: PcbSegment, t: PcbSegment): boolean {
  if (onSegment(s.a, t.a, t.b) || onSegment(s.b, t.a, t.b) || onSegment(t.a, s.a, s.b) || onSegment(t.b, s.a, s.b)) return true;
  return crossing(s, t) !== undefined;
}

class UnionFind {
  private readonly parent = new Map<string, string>();
  find(k: string): string {
    let p = this.parent.get(k);
    if (p === undefined) {
      this.parent.set(k, k);
      return k;
    }
    while (p !== k) {
      const next: string = this.parent.get(p) ?? p;
      this.parent.set(k, next);
      k = p;
      p = next;
    }
    return k;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function pcbLayout(circuit: Circuit, resolve: Resolver, options: PcbOptions = {}): PcbLayout {
  const sides = options.sides ?? 1;
  const netlist = buildNetlist(circuit, { resolve });
  const warnings: string[] = [];
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const parts: PcbPart[] = [];
  const pads = new Map<string, { x: number; y: number; net: string; kind: PadKind; pins: string[]; diameter: number; drill: number }>();
  const clashes = new Map<string, { x: number; y: number; pins: string[] }>();
  /** Puntos donde estaban los pines del esquema: los cables llegan ahí hasta unirlos con la huella. */
  const pinSpots: Point[] = [];

  const addPad = (pos: Point, net: string, kind: PadKind, name: string, diameter: number, drill: number) => {
    const k = key(pos);
    const pad = pads.get(k);
    if (pad) {
      pad.pins.push(name);
      if (pad.net !== net) {
        warnings.push(`${pad.pins.join(' y ')} están en el mismo punto pero en redes distintas: sepáralos en el esquema.`);
        clashes.set(k, { x: pos.x, y: pos.y, pins: pad.pins });
      }
      if (kind === 'part') {
        pad.kind = 'part';
        pad.diameter = Math.min(pad.diameter, diameter);
        pad.drill = Math.min(pad.drill, drill);
      }
    } else pads.set(k, { x: pos.x, y: pos.y, net, kind, pins: [name], diameter, drill });
  };

  // 2. Red de cada extremo de cable: los pines la traen de la netlist; las uniones, de sus cables.
  const endKey = (e: WireEnd): string => ('junctionId' in e ? `j|${e.junctionId}` : `p|${e.componentId}|${e.pinId}`);
  const measuring = (e: WireEnd): boolean => {
    if ('junctionId' in e) return false;
    const t = byId.get(e.componentId)?.typeId;
    return t !== undefined && isSkipped(t) && t !== 'power.ground' && t !== 'board.breadboard';
  };
  const ends = new UnionFind();
  for (const w of circuit.wires) ends.union(endKey(w.from), endKey(w.to));
  const netOfGroup = new Map<string, string>();
  for (const w of circuit.wires) {
    for (const e of [w.from, w.to]) {
      if ('junctionId' in e) continue;
      const net = netlist.netOfPin.get(pinKey(e.componentId, e.pinId));
      if (net !== undefined && !netOfGroup.has(ends.find(endKey(e)))) netOfGroup.set(ends.find(endKey(e)), net);
    }
  }

  // 3. Pistas de los cables; un cruce con otra red ya trazada se salva con un puente.
  const traces: PcbSegment[] = [];
  const jumpers: PcbJumper[] = [];
  const jumperPads: Point[] = [];
  for (const w of sides === 1 ? circuit.wires : []) {
    if (measuring(w.from) || measuring(w.to)) continue;
    const net = netOfGroup.get(ends.find(endKey(w.from)));
    const path = wirePath(circuit, w, resolve);
    if (net === undefined || !path) continue;
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      if (a && b) addWireSegment({ net, a, b }, traces, jumpers, jumperPads);
    }
  }

  // 4. Pads: los agujeros de la huella de cada pieza (los de piezas externas, solo si están conectados).
  const pinsPerNet = new Map<string, number>();
  for (const net of netlist.nets) pinsPerNet.set(net.id, net.pins.length);
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (!def || isSkipped(inst.typeId)) continue;
    const external = isExternal(inst.typeId);
    const pinNet = (id: string) => netlist.netOfPin.get(pinKey(inst.id, id));
    const footprint = external ? undefined : clearSpot(placeFootprint(inst, def), pinNet, traces, jumperPads, pads);
    let used = 0;
    for (const pin of def.pins) {
      const net = netlist.netOfPin.get(pinKey(inst.id, pin.id));
      const schematic = pinPosition(inst, def, pin.id);
      if (!schematic || net === undefined) continue;
      if (external && (pinsPerNet.get(net) ?? 0) < 2) continue;
      const pos = footprint?.pads.get(pin.id) ?? schematic;
      if (!same(pos, schematic)) pinSpots.push(schematic);
      const name = pinName(inst.ref, pin);
      if (footprint) addPad(pos, net, 'part', name, footprint.padMm, footprint.drillMm);
      else addPad(pos, net, 'external', name, PAD_MM, DRILL_WIRE_MM);
      used++;
    }
    if (used > 0 && footprint) for (const f of footprint.free) addPad(f.at, `nc:${inst.id}:${f.label}`, 'part', `${inst.ref}.nc${f.label}`, footprint.padMm, footprint.drillMm);
    if (used > 0) parts.push({ inst, def, external, ...(footprint ? { footprint } : {}) });
  }

  if (sides === 2) {
    const list = [...pads.values()];
    const b = list.length > 0 ? boundsOf(list) : { x: 0, y: 0, width: 0, height: 0 };
    const board = { x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 };
    const routed = routeDouble(list, board, options.rules ?? PCB_RULES.fab, options.plane ?? false);
    return { pads: list, parts, warnings: [...new Set(warnings)], board, sides, clashes: [...clashes.values()], ...routed };
  }

  // 5. Islas de cobre de cada red y unión de las islas por la pista más corta.
  removeShorts([...pads.values()], traces, jumpers, jumperPads);
  pruneStubs(traces, new Set([...pads.keys(), ...jumperPads.map(key), ...pinSpots.map(key)]));
  bridgeIslands([...pads.values()], traces, jumpers, jumperPads, netlist.nets.map((n) => n.id));

  // Un tramo que pasa por un pad y sigue hasta el antiguo pin del esquema se corta en el pad,
  // para quitar solo lo que sobra.
  splitAt(traces, [...pads.values(), ...jumperPads, ...traces.flatMap((t) => [t.a, t.b])]);
  pruneStubs(traces, new Set([...pads.keys(), ...jumperPads.map(key)]));
  mergeCollinear(traces);
  // Dos cables del esquema superpuestos que cruzan la misma pista dejan el mismo puente dos veces.
  for (let i = jumpers.length - 1; i >= 0; i--) {
    const j = jumpers[i] as PcbJumper;
    if (jumpers.some((k, n) => n < i && k.net === j.net && ((same(k.a, j.a) && same(k.b, j.b)) || (same(k.a, j.b) && same(k.b, j.a))))) jumpers.splice(i, 1);
  }

  for (const p of jumperPads) {
    if (pads.has(key(p))) continue;
    const net = jumpers.find((j) => same(j.a, p) || same(j.b, p))?.net ?? '';
    pads.set(key(p), { x: p.x, y: p.y, net, kind: 'jumper', pins: [], diameter: PAD_MM, drill: DRILL_WIRE_MM });
  }

  // 5. Comprobación final: nada de cobre de una red puede tocar el de otra.
  const padList = [...pads.values()];
  checkShorts(padList, traces, warnings);

  const pts: Point[] = [...padList, ...traces.flatMap((t) => [t.a, t.b])];
  const b = pts.length > 0 ? boundsOf(pts) : { x: 0, y: 0, width: 0, height: 0 };
  const board = { x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 };
  return { pads: padList, traces, jumpers, parts, warnings: [...new Set(warnings)], board, sides, vias: [], clashes: [...clashes.values()] };
}

/** La huella movida (dx, dy) puntos de rejilla. */
function shifted(fp: PlacedFootprint, dx: number, dy: number): PlacedFootprint {
  if (dx === 0 && dy === 0) return fp;
  const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...fp,
    center: mv(fp.center),
    pads: new Map([...fp.pads].map(([id, p]) => [id, mv(p)] as const)),
    free: fp.free.map((f) => ({ label: f.label, at: mv(f.at) })),
    ...(fp.plus ? { plus: mv(fp.plus) } : {}),
  };
}

/**
 * Si algún agujero de la huella cae sobre una pista o un pad de otra red (un cable del
 * esquema que pasa por donde ahora va la patilla), prueba a correr la pieza un punto
 * a lo largo de su eje o de lado; si no hay sitio, la deja donde estaba.
 */
function clearSpot(
  fp: PlacedFootprint,
  netOf: (pin: string) => string | undefined,
  traces: readonly PcbSegment[],
  jumperPads: readonly Point[],
  pads: ReadonlyMap<string, { readonly net: string }>,
): PlacedFootprint {
  if (fp.generic) return fp;
  const clash = (f: PlacedFootprint): boolean => {
    const holes: { p: Point; net: string | undefined }[] = [...[...f.pads].map(([id, p]) => ({ p, net: netOf(id) })), ...f.free.map((x) => ({ p: x.at, net: undefined }))];
    return holes.some(
      ({ p, net }) =>
        traces.some((t) => t.net !== net && onSegment(p, t.a, t.b)) ||
        jumperPads.some((j) => same(j, p)) ||
        (pads.get(key(p)) !== undefined && pads.get(key(p))?.net !== net),
    );
  };
  const ax = Math.round(fp.axis.x);
  const ay = Math.round(fp.axis.y);
  const moves: [number, number][] = [
    [0, 0],
    [ax, ay],
    [-ax, -ay],
    [ay, ax],
    [-ay, -ax],
    [2 * ax, 2 * ay],
    [-2 * ax, -2 * ay],
  ];
  for (const [dx, dy] of moves) {
    const f = shifted(fp, dx, dy);
    if (!clash(f)) return f;
  }
  return fp;
}

/** Punto a distancia `s` de `a` sobre un segmento ortogonal, sin dividir: los puntos se comparan exactos. */
const along = (a: Point, b: Point, s: number): Point => ({ x: a.x + Math.sign(b.x - a.x) * s, y: a.y + Math.sign(b.y - a.y) * s });

function addWireSegment(seg: PcbSegment, traces: PcbSegment[], jumpers: PcbJumper[], jumperPads: Point[]): void {
  const len = Math.abs(seg.b.x - seg.a.x) + Math.abs(seg.b.y - seg.a.y);
  if (len === 0) return;
  const cuts = traces
    .filter((t) => t.net !== seg.net)
    .map((t) => crossing(seg, t))
    .filter((p): p is Point => p !== undefined)
    .map((p) => Math.abs(p.x - seg.a.x) + Math.abs(p.y - seg.a.y))
    .sort((x, y) => x - y);
  if (cuts.length === 0) {
    traces.push(seg);
    return;
  }
  // Cruces cercanos comparten puente; cada puente empieza y acaba una unidad antes y después.
  const spans: [number, number][] = [];
  for (const c of cuts) {
    const last = spans[spans.length - 1];
    if (last && c - last[1] <= 2) last[1] = c;
    else spans.push([c, c]);
  }
  let start = 0;
  for (const [c0, c1] of spans) {
    const j0 = Math.max(0, c0 - 1);
    const j1 = Math.min(len, c1 + 1);
    if (j0 > start) traces.push({ net: seg.net, a: along(seg.a, seg.b, start), b: along(seg.a, seg.b, j0) });
    const a = along(seg.a, seg.b, j0);
    const b = along(seg.a, seg.b, j1);
    jumpers.push({ net: seg.net, a, b });
    jumperPads.push(a, b);
    start = j1;
  }
  if (start < len) traces.push({ net: seg.net, a: along(seg.a, seg.b, start), b: seg.b });
}

/**
 * Quita las pistas que tocan cobre de otra red: dos cables que en el esquema van uno sobre otro o
 * se rozan en un codo, o que pasan por donde ha quedado la patilla de otra pieza. Lo que
 * unían queda como islas sueltas, que después se unen por otro camino.
 */
function removeShorts(pads: readonly PcbPad[], traces: PcbSegment[], jumpers: PcbJumper[], jumperPads: Point[]): void {
  const box = (t: PcbSegment) => ({ x0: Math.min(t.a.x, t.b.x), x1: Math.max(t.a.x, t.b.x), y0: Math.min(t.a.y, t.b.y), y1: Math.max(t.a.y, t.b.y) });
  const netAt = new Map(pads.map((p) => [key(p), p.net]));
  const before = traces.length + jumpers.length;
  // Un puente no puede acabar en el agujero de otra red ni en el de otro puente.
  for (let i = jumpers.length - 1; i >= 0; i--) {
    const { net, a, b } = jumpers[i] as PcbJumper;
    const taken = (p: Point): boolean => (netAt.get(key(p)) ?? net) !== net || jumpers.some((k, n) => n < i && k.net !== net && (same(k.a, p) || same(k.b, p)));
    if (taken(a) || taken(b)) jumpers.splice(i, 1);
  }
  const holes = [...pads, ...jumpers.flatMap((j) => [{ ...j.a, net: j.net }, { ...j.b, net: j.net }])];
  for (let i = traces.length - 1; i >= 0; i--) {
    const t = traces[i] as PcbSegment;
    if (holes.some((h) => h.net !== t.net && onSegment(h, t.a, t.b))) traces.splice(i, 1);
  }
  // Entre dos pistas sobra la que choca con más redes; a igualdad, la más corta.
  for (;;) {
    const boxes = traces.map(box);
    let worst = -1;
    let score = 0;
    traces.forEach((t, i) => {
      const { x0, x1, y0, y1 } = boxes[i] as ReturnType<typeof box>;
      const hits = traces.filter((o, n) => {
        const q = boxes[n] as ReturnType<typeof box>;
        return o.net !== t.net && q.x0 <= x1 && q.x1 >= x0 && q.y0 <= y1 && q.y1 >= y0;
      }).length;
      const value = hits === 0 ? 0 : hits + 1 / (2 + x1 - x0 + y1 - y0);
      if (value > score) [worst, score] = [i, value];
    });
    if (worst < 0) break;
    traces.splice(worst, 1);
  }
  if (traces.length + jumpers.length === before) return;
  // Los puentes que se han quedado sin pista en una punta ya no llevan a ningún sitio.
  for (let i = jumpers.length - 1; i >= 0; i--) {
    const j = jumpers[i] as PcbJumper;
    const reached = (p: Point): boolean =>
      netAt.get(key(p)) === j.net || traces.some((t) => t.net === j.net && onSegment(p, t.a, t.b)) || jumpers.some((k) => k !== j && k.net === j.net && (same(k.a, p) || same(k.b, p)));
    if (reached(j.a) && reached(j.b)) continue;
    jumpers.splice(i, 1);
    i = jumpers.length;
  }
  jumperPads.splice(0, jumperPads.length, ...jumpers.flatMap((j) => [j.a, j.b]));
}

interface Island {
  readonly net: string;
  readonly points: Point[];
}

function bridgeIslands(pads: readonly PcbPad[], traces: PcbSegment[], jumpers: PcbJumper[], jumperPads: Point[], nets: readonly string[]): void {
  const all = [...pads, ...traces.flatMap((t) => [t.a, t.b])];
  if (all.length === 0) return;
  const b = boundsOf(all);
  // Se puede rodear por fuera de lo dibujado, hasta dos puntos de rejilla más allá.
  const area = { x: b.x - 2, y: b.y - 2, width: b.width + 4, height: b.height + 4 };
  for (const net of nets) {
    const islands = copperIslands(net, pads, traces, jumpers);
    if (islands.length < 2) continue;
    // Prim: se une la isla más cercana a las ya conectadas, una a una.
    const joined: Point[] = [...(islands[0]?.points ?? [])];
    const rest = islands.slice(1);
    while (rest.length > 0) {
      let best: { i: number; a: Point; b: Point; d: number } | undefined;
      rest.forEach((isl, i) => {
        for (const a of joined)
          for (const q of isl.points) {
            const d = Math.abs(a.x - q.x) + Math.abs(a.y - q.y);
            if (!best || d < best.d) best = { i, a, b: q, d };
          }
      });
      if (!best) break;
      const [isl] = rest.splice(best.i, 1);
      if (!isl) break;
      const route = mazeRoute(net, joined, isl.points, area, pads, traces, jumpers, jumperPads);
      if (route) {
        for (const run of route.copper) for (let i = 0; i + 1 < run.length; i++) traces.push({ net, a: run[i] as Point, b: run[i + 1] as Point });
        for (const j of route.jumpers) {
          if (jumpers.some((k) => k.net === net && ((same(k.a, j.a) && same(k.b, j.b)) || (same(k.a, j.b) && same(k.b, j.a))))) continue;
          jumpers.push({ net, a: j.a, b: j.b });
          jumperPads.push(j.a, j.b);
        }
        joined.push(...route.copper.flat(), ...route.jumpers.flatMap((j) => [j.a, j.b]));
      } else {
        jumpers.push({ net, a: best.a, b: best.b });
        jumperPads.push(best.a, best.b);
      }
      joined.push(...isl.points);
    }
  }
}

function copperIslands(net: string, pads: readonly PcbPad[], traces: readonly PcbSegment[], jumpers: readonly PcbJumper[]): Island[] {
  const uf = new UnionFind();
  const points = new Map<string, Point>();
  const add = (p: Point) => {
    points.set(key(p), p);
    uf.find(key(p));
  };
  for (const p of pads) if (p.net === net) add(p);
  for (const j of jumpers)
    if (j.net === net) {
      add(j.a);
      add(j.b);
      uf.union(key(j.a), key(j.b));
    }
  // Cada punto de rejilla de una pista sirve de salida o de llegada para unir islas.
  for (const s of traces)
    if (s.net === net)
      for (const p of gridPoints(s.a, s.b)) {
        add(p);
        uf.union(key(p), key(s.a));
      }
  const groups = new Map<string, Island>();
  for (const [k, p] of points) {
    const root = uf.find(k);
    const g = groups.get(root) ?? { net, points: [] };
    g.points.push(p);
    groups.set(root, g);
  }
  return [...groups.values()];
}

/** Todos los puntos de rejilla de un segmento ortogonal. */
function gridPoints(a: Point, b: Point): Point[] {
  const n = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) out.push(along(a, b, i));
  return out;
}

const DIRS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];
/** Coste extra de cada codo: prefiere pistas rectas, más fáciles de calcar. */
const TURN_COST = 3;
/** Coste de saltar una pista de otra red con un puente: solo compensa si el rodeo es largo. */
const JUMP_COST = 14;
const SHARED_HOLE_COST = 40;

interface Route {
  /** Tramos de cobre (vértices de cada uno). */
  readonly copper: readonly Point[][];
  /** Puentes que saltan pistas de otras redes. */
  readonly jumpers: readonly { readonly a: Point; readonly b: Point }[];
}

/**
 * Enrutador de laberinto (Lee/Dijkstra) sobre la rejilla de 2,54 mm: busca el camino
 * más corto, con pocos codos, desde el cobre ya unido hasta la isla nueva sin pisar
 * cobre de otras redes. Si el rodeo es muy largo (o no lo hay), salta en línea recta las
 * pistas de otras redes con un puente. Devuelve el cobre y los puentes, o undefined.
 */
function mazeRoute(
  net: string,
  from: readonly Point[],
  to: readonly Point[],
  area: Rect,
  pads: readonly PcbPad[],
  traces: readonly PcbSegment[],
  jumpers: readonly PcbJumper[],
  jumperPads: readonly Point[],
): Route | undefined {
  const w = area.width + 1;
  const h = area.height + 1;
  const idx = (p: Point) => (p.y - area.y) * w + (p.x - area.x);
  const inside = (p: Point) => p.x >= area.x && p.y >= area.y && p.x <= area.x + area.width && p.y <= area.y + area.height;
  const blocked = new Uint8Array(w * h);
  const block = (p: Point) => inside(p) && (blocked[idx(p)] = 1);
  // Las pistas de otras redes se pueden saltar con un puente; los pads, no.
  const crossable = new Uint8Array(w * h);
  for (const t of traces) if (t.net !== net) for (const q of gridPoints(t.a, t.b)) if (inside(q)) crossable[idx(q)] = 1;
  // Un puente lleva sus propios agujeros; compartir el de una pieza se penaliza mucho.
  const holes = new Uint8Array(w * h);
  for (const p of pads) if (inside(p)) holes[idx(p)] = 1;
  for (const p of pads) if (p.net !== net) block(p);
  for (const p of jumperPads) if (!jumpers.some((j) => j.net === net && (same(j.a, p) || same(j.b, p)))) block(p);
  const target = new Uint8Array(w * h);
  for (const p of to) if (inside(p)) target[idx(p)] = 1;
  // También cuenta llegar a cualquier punto de una pista de la isla de destino.
  for (const t of traces) if (t.net === net && to.some((p) => onSegment(p, t.a, t.b))) for (const q of gridPoints(t.a, t.b)) if (inside(q)) target[idx(q)] = 1;

  const size = w * h * 4;
  const cost = new Float64Array(size).fill(Infinity);
  const prev = new Int32Array(size).fill(-1);
  const heap: number[] = [];
  const push = (state: number) => {
    heap.push(state);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if ((cost[heap[parent] as number] as number) <= (cost[state] as number)) break;
      heap[i] = heap[parent] as number;
      i = parent;
    }
    heap[i] = state;
  };
  const pop = (): number | undefined => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last !== undefined) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= heap.length) break;
        const r = l + 1;
        const c = r < heap.length && (cost[heap[r] as number] as number) < (cost[heap[l] as number] as number) ? r : l;
        if ((cost[heap[c] as number] as number) >= (cost[last] as number)) break;
        heap[i] = heap[c] as number;
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  for (const p of from) {
    // Un punto propio que pisa cobre de otra red (un corto del esquema) no sirve de salida.
    if (!inside(p) || crossable[idx(p)]) continue;
    for (let d = 0; d < 4; d++) {
      const s = idx(p) * 4 + d;
      cost[s] = 0;
      push(s);
    }
  }
  const done = new Uint8Array(size);
  for (let s = pop(); s !== undefined; s = pop()) {
    if (done[s]) continue;
    done[s] = 1;
    const cell = s >> 2;
    const dir = s & 3;
    if (target[cell] && !crossable[cell] && (cost[s] as number) > 0) return tracePath(s, prev, w, area, crossable);
    const p = { x: (cell % w) + area.x, y: Math.floor(cell / w) + area.y };
    const jumping = crossable[cell] === 1;
    for (let d = 0; d < 4; d++) {
      // Sobre un puente no se gira: el cable va recto hasta el otro lado.
      if (jumping && d !== dir) continue;
      const step = DIRS[d] as Point;
      const q = { x: p.x + step.x, y: p.y + step.y };
      if (!inside(q) || blocked[idx(q)]) continue;
      const qi = idx(q);
      // Un puente que sale o llega al agujero de una pieza solo si no queda otra (dos cables en un agujero).
      const shared = (crossable[qi] && !jumping && holes[cell]) || (jumping && !crossable[qi] && holes[qi]) ? SHARED_HOLE_COST : 0;
      const ns = qi * 4 + d;
      const c = (cost[s] as number) + 1 + shared + (d === dir || jumping ? 0 : TURN_COST) + (crossable[qi] && !jumping ? JUMP_COST : 0);
      if (c < (cost[ns] as number)) {
        cost[ns] = c;
        prev[ns] = s;
        push(ns);
      }
    }
  }
  return undefined;
}

function tracePath(end: number, prev: Int32Array, w: number, area: Rect, crossable: Uint8Array): Route {
  const cells: { p: Point; over: boolean }[] = [];
  for (let s = end; s >= 0; s = prev[s] as number) {
    const cell = s >> 2;
    const p = { x: (cell % w) + area.x, y: Math.floor(cell / w) + area.y };
    const last = cells[cells.length - 1];
    if (!last || !same(last.p, p)) cells.push({ p, over: crossable[cell] === 1 });
  }
  // Tramos de cobre separados por los puentes (de la celda libre de antes a la de después).
  const copper: Point[][] = [];
  const jumps: { a: Point; b: Point }[] = [];
  let run: Point[] = [];
  let i = 0;
  while (i < cells.length) {
    const c = cells[i] as { p: Point; over: boolean };
    if (!c.over) {
      run.push(c.p);
      i++;
      continue;
    }
    let j = i;
    while (j < cells.length && (cells[j] as { over: boolean }).over) j++;
    const before = run[run.length - 1];
    const after = cells[j]?.p;
    if (before && after) jumps.push({ a: before, b: after });
    if (run.length > 1) copper.push(run);
    run = [];
    i = j;
  }
  if (run.length > 1) copper.push(run);
  // Solo los vértices: los puntos alineados con sus vecinos sobran.
  const corners = (pts: Point[]) =>
    pts.filter((p, i) => {
      const a = pts[i - 1];
      const b = pts[i + 1];
      return !a || !b || !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
    });
  return { copper: copper.map(corners), jumpers: jumps };
}

/** Corta cada tramo en los puntos dados que caen en su interior (de cualquier red: el corte no cambia el cobre). */
function splitAt(traces: PcbSegment[], points: readonly Point[]): void {
  const seen = new Set<string>();
  const pts = points.filter((p) => !seen.has(key(p)) && seen.add(key(p)));
  for (let i = 0; i < traces.length; i++) {
    const t = traces[i] as PcbSegment;
    const cut = pts.find((p) => onSegment(p, t.a, t.b) && !same(p, t.a) && !same(p, t.b));
    if (!cut) continue;
    traces.splice(i, 1, { net: t.net, a: t.a, b: cut }, { net: t.net, a: cut, b: t.b });
    i--;
  }
}

/** Vuelve a unir los tramos alineados de la misma red que se tocan en un punto de paso (sin T ni pad). */
function mergeCollinear(traces: PcbSegment[]): void {
  // Fuera los tramos de longitud cero y los repetidos (cables superpuestos en el esquema).
  const seen = new Set<string>();
  for (let i = traces.length - 1; i >= 0; i--) {
    const t = traces[i] as PcbSegment;
    const id = [key(t.a), key(t.b)].sort((x, y) => x.localeCompare(y)).join('|') + t.net;
    if (same(t.a, t.b) || seen.has(id)) traces.splice(i, 1);
    else seen.add(id);
  }
  for (;;) {
    const degree = new Map<string, number>();
    for (const t of traces) for (const p of [t.a, t.b]) degree.set(key(p), (degree.get(key(p)) ?? 0) + 1);
    let merged = false;
    outer: for (let i = 0; i < traces.length; i++)
      for (let j = i + 1; j < traces.length; j++) {
        const s = traces[i] as PcbSegment;
        const t = traces[j] as PcbSegment;
        if (s.net !== t.net) continue;
        const shared = [s.a, s.b].find((p) => same(p, t.a) || same(p, t.b));
        if (!shared || degree.get(key(shared)) !== 2) continue;
        const far1 = same(s.a, shared) ? s.b : s.a;
        const far2 = same(t.a, shared) ? t.b : t.a;
        // Alineados y a lados opuestos del punto común.
        const opposite = (far1.x - shared.x) * (far2.x - shared.x) + (far1.y - shared.y) * (far2.y - shared.y) < 0;
        const straight = opposite && ((far1.x === shared.x && shared.x === far2.x) || (far1.y === shared.y && shared.y === far2.y));
        if (!straight) continue;
        traces.splice(j, 1);
        traces.splice(i, 1, { net: s.net, a: far1, b: far2 });
        merged = true;
        break outer;
      }
    if (!merged) return;
  }
}

/**
 * Quita los tramos que acaban en el aire (por ejemplo, el cable hasta un símbolo de
 * tierra que no deja pad): de un extremo libre hacia dentro hasta llegar a un pad o a una T.
 */
function pruneStubs(traces: PcbSegment[], anchors: ReadonlySet<string>): void {
  for (;;) {
    const degree = new Map<string, number>();
    for (const t of traces) for (const p of [t.a, t.b]) degree.set(key(p), (degree.get(key(p)) ?? 0) + 1);
    const loose = (p: Point, self: PcbSegment) =>
      !anchors.has(key(p)) && degree.get(key(p)) === 1 && !traces.some((t) => t !== self && t.net === self.net && onSegment(p, t.a, t.b));
    const i = traces.findIndex((t) => loose(t.a, t) || loose(t.b, t));
    if (i < 0) return;
    traces.splice(i, 1);
  }
}

function checkShorts(pads: readonly PcbPad[], traces: readonly PcbSegment[], warnings: string[]): void {
  const name = (net: string) => (net === '0' ? 'tierra (GND)' : `la red ${net}`);
  for (const p of pads) {
    const t = traces.find((s) => s.net !== p.net && onSegment(p, s.a, s.b));
    if (t) warnings.push(`${p.pins.length > 0 ? `El pad de ${p.pins.join('/')}` : 'Un puente'} queda encima de una pista de ${name(t.net)}: mueve el cable o la pieza en el esquema.`);
  }
  for (let i = 0; i < traces.length; i++)
    for (let j = i + 1; j < traces.length; j++) {
      const s = traces[i];
      const t = traces[j];
      if (s && t && s.net !== t.net && touches(s, t) && !warnings.some((w) => w.includes(`${name(s.net)} y ${name(t.net)} se tocan`))) warnings.push(`Las pistas de ${name(s.net)} y ${name(t.net)} se tocan cerca de (${s.a.x}, ${s.a.y}): separa los cables en el esquema.`);
    }
}
