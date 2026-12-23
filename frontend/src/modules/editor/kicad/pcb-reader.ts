import { strokeText, strokeWidth } from '../pcb/stroke-font';
import { area, arcThrough, chainOutline, drawingOf, inside, mmAt, padShape, ptsOf, rotator, solidOf, capsule, type Drawing } from './pcb-geometry';
import { KicadError, unescape, type Mm } from './reader';
import { atom, child, children, isList, number, parseSexpr, type Sexpr } from './sexpr';

/**
 * Lectura de una placa (`.kicad_pcb`, de KiCad 5 en adelante) a datos sencillos en milímetros,
 * con cada pad, pista y dibujo ya en su sitio de la placa y vistos desde arriba.
 */

export type Side = 'top' | 'bottom';

export interface BoardPad {
  readonly number: string;
  /** Nombre y tipo de la patilla en el esquema (`pinfunction`, `pintype`), si los trae. */
  readonly name: string;
  readonly type: string;
  /** Vacía si no está conectado. */
  readonly net: string;
  readonly at: Mm;
  /** Cobre; vacío en los agujeros sin metalizar. */
  readonly shape: readonly (readonly Mm[])[];
  /** Capas de cobre; vacío si no tiene (solo pasta o solo máscara). */
  readonly layers: readonly string[];
  /** Caras con la máscara abierta. */
  readonly mask: readonly Side[];
  /** Lo que la máscara se separa del cobre, en mm. */
  readonly margin: number;
  /** Broca (0 en los de superficie) y, si el agujero es alargado, del centro a su extremo. */
  readonly drill: number;
  readonly slot?: Mm;
  /** Menor medida del cobre, en mm. */
  readonly size: number;
}

export interface BoardSilk {
  readonly side: Side;
  readonly pts: readonly Mm[];
  readonly close: boolean;
  readonly fill: boolean;
  readonly width: number;
}

export interface BoardPart {
  readonly ref: string;
  readonly value: string;
  /** Huella con su biblioteca: «Resistor_THT:R_Axial…». */
  readonly footprint: string;
  readonly description: string;
  readonly fields: Readonly<Record<string, string>>;
  readonly side: Side;
  readonly at: Mm;
  readonly angle: number;
  /** Contorno del cuerpo (capa Fab o, si falta, la serigrafía), en el marco de la huella. */
  readonly body: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number } | null;
  readonly pads: readonly BoardPad[];
  readonly silk: readonly BoardSilk[];
}

export interface BoardTrack {
  readonly net: string;
  readonly layer: string;
  readonly width: number;
  readonly a: Mm;
  readonly b: Mm;
}

export interface BoardVia {
  readonly net: string;
  readonly at: Mm;
  readonly size: number;
  readonly drill: number;
  readonly layers: readonly string[];
}

export interface BoardFill {
  readonly net: string;
  readonly layer: string;
  readonly pts: readonly Mm[];
}

export interface BoardFile {
  readonly version: number;
  /** Capas de cobre, de arriba abajo. */
  readonly copper: readonly string[];
  readonly parts: readonly BoardPart[];
  readonly tracks: readonly BoardTrack[];
  readonly vias: readonly BoardVia[];
  readonly fills: readonly BoardFill[];
  /** Ventanas de la máscara de soldadura que no son de un pad. */
  readonly openings: readonly { readonly side: Side; readonly pts: readonly Mm[] }[];
  /** Serigrafía que no es de ninguna pieza. */
  readonly silk: readonly BoardSilk[];
  /** Bordes exteriores (`hole` false) y recortes de la placa. */
  readonly outline: readonly { readonly pts: readonly Mm[]; readonly hole: boolean }[];
  /** El borde dibujado no cierra: se usa un rectángulo alrededor de todo. */
  readonly openOutline: boolean;
  /** Zonas de cobre que KiCad no ha rellenado todavía. */
  readonly unfilled: number;
}

export const TOP = 'F.Cu';
export const BOTTOM = 'B.Cu';
const SILK_LAYERS: Readonly<Record<string, Side>> = { 'F.SilkS': 'top', 'F.Silkscreen': 'top', 'B.SilkS': 'bottom', 'B.Silkscreen': 'bottom' };
const MASK_LAYERS: Readonly<Record<string, Side>> = { 'F.Mask': 'top', 'B.Mask': 'bottom' };
const FAB_LAYERS = new Set(['F.Fab', 'B.Fab']);
/** Desde KiCad 7 los rellenos llegan siempre con su borde ya sumado. */
const SOLID_FILLS = 20221018;

/** Formato de KiCad 9, el último con el nombre de la patilla a secas. */
const NAMED_PINS = 20241229;

/** Red de los dibujos de cobre de una huella: tocan sus propios pads a propósito. */
export const FREE_ART = 'nc:dibujo';
/** Rótulos hechos en cobre. La letra no es la misma de KiCad: se ven, pero no se comprueban. */
export const COPPER_TEXT = 'nc:rotulo';
/** La letra de KiCad es más estrecha que la de la aplicación. */
const NARROW = 0.77;

type Place = (p: Mm) => Mm;
const same: Place = (p) => p;

const layerOf = (n: Sexpr[]): string => atom(child(n, 'layer')) ?? '';
const hidden = (n: Sexpr[]): boolean => n.includes('hide') || atom(child(n, 'hide')) === 'yes' || atom(child(child(n, 'effects'), 'hide')) === 'yes' || (child(n, 'effects')?.includes('hide') ?? false);

class Reader {
  readonly copper: string[];
  readonly version: number;
  readonly edges: Drawing[] = [];
  /** Rótulos y dibujos hechos en cobre. */
  readonly art: BoardFill[] = [];
  readonly openings: { side: Side; pts: readonly Mm[] }[] = [];
  /** Margen de la máscara de toda la placa. */
  private readonly margin: number;
  private readonly nets: Map<string, string>;

  constructor(private readonly root: Sexpr[]) {
    this.version = number(child(root, 'version'));
    this.margin = number(child(child(root, 'setup'), 'pad_to_mask_clearance'));
    this.copper = (child(root, 'layers') ?? []).flatMap((l) => (isList(l) && /\.Cu$/.test(atom(l) ?? '') ? [atom(l) as string] : []));
    if (!this.copper.includes(TOP) || !this.copper.includes(BOTTOM)) this.copper = [TOP, BOTTOM];
    // KiCad 9 numera B.Cu antes que las internas: se ordenan de arriba abajo.
    const depth = (l: string): number => (l === TOP ? 0 : l === BOTTOM ? 1000 : Number(/\d+/.exec(l)?.[0] ?? 999));
    this.copper.sort((a, b) => depth(a) - depth(b));
    this.nets = new Map(children(root, 'net').map((n) => [atom(n) ?? '', atom(n, 2) ?? '']));
  }

  /** Red de un elemento: por número hasta KiCad 9 y por su nombre desde la 10. */
  net(n: Sexpr[]): string {
    const ref = child(n, 'net');
    const key = atom(ref) ?? '';
    return unescape(atom(ref, 2) ?? (this.nets.size > 0 ? (this.nets.get(key) ?? '') : key));
  }

  expand(layers: readonly Sexpr[]): string[] {
    const names = layers.filter((l): l is string => typeof l === 'string');
    return this.copper.filter((c) => names.includes(c) || names.includes('*.Cu') || (names.includes('F&B.Cu') && (c === TOP || c === BOTTOM)));
  }

  /** Reparte un dibujo entre el borde de la placa, la serigrafía y el cobre (`net`, su red). */
  drawing(n: Sexpr[], place: Place, silk: BoardSilk[], net: string): void {
    const layer = layerOf(n);
    const side = SILK_LAYERS[layer];
    const mask = MASK_LAYERS[layer];
    const copper = this.expand([layer]);
    if (side === undefined && mask === undefined && layer !== 'Edge.Cuts' && copper.length === 0) return;
    const d = drawingOf(n);
    if (!d) return;
    const pts = d.pts.map(place);
    if (mask !== undefined) for (const poly of solidOf({ ...d, pts })) this.openings.push({ side: mask, pts: poly });
    else if (copper.length > 0) for (const poly of solidOf({ ...d, pts })) for (const l of copper) this.art.push({ net: this.net(n) || net, layer: l, pts: poly });
    else if (side === undefined) this.edges.push({ ...d, pts });
    else silk.push({ side, pts, close: d.close, fill: d.fill, width: d.width });
  }

  text(n: Sexpr[], text: string, at: Mm, angle: number, silk: BoardSilk[]): void {
    const layer = layerOf(n);
    const side = SILK_LAYERS[layer];
    const copper = this.copper.includes(layer);
    if ((side === undefined && !copper) || hidden(n) || text.trim() === '') return;
    const effects = child(n, 'effects');
    const font = child(effects, 'font');
    const size = number(child(font, 'size'), 1) || 1;
    const width = number(child(font, 'thickness')) || size * 0.15;
    const justify = child(effects, 'justify') ?? [];
    const mirror = justify.includes('mirror') ? -1 : 1;
    const turn = rotator(angle);
    const lines = text.split('\n');
    const step = size * 1.62;
    const top = justify.includes('top') ? size : justify.includes('bottom') ? -(lines.length - 1) * step : size / 2 - ((lines.length - 1) * step) / 2;
    lines.forEach((line, i) => {
      const w = strokeWidth(line, size) * NARROW;
      const x0 = justify.includes('left') ? 0 : justify.includes('right') ? -w : -w / 2;
      for (const stroke of strokeText(line, 0, 0, size)) {
        const pts = stroke.map(([px, py]) => {
          const p = turn({ x: (x0 + px * NARROW) * mirror, y: top + i * step - py });
          return { x: at.x + p.x, y: at.y + p.y };
        });
        if (side !== undefined) silk.push({ side, close: false, fill: false, width, pts });
        else for (const poly of solidOf({ pts, close: false, fill: false, width })) this.art.push({ net: COPPER_TEXT, layer, pts: poly });
      }
    });
  }

  /** Desde KiCad 10 el nombre de la patilla lleva detrás su número: «GND_7». */
  pinName(name: string, pad: string): string {
    return this.version > NAMED_PINS && name.endsWith(`_${pad}`) ? name.slice(0, -pad.length - 1) : name;
  }

  pad(n: Sexpr[], place: Place, margin: number): BoardPad {
    const where = child(n, 'at');
    const at = place(mmAt(where));
    // El giro del pad ya incluye el de su huella.
    const turn = rotator(number(where, 3));
    const kind = atom(n, 2);
    const hole = child(n, 'drill');
    const oval = hole?.[1] === 'oval';
    const [dw, dh] = oval ? [number(hole, 2), number(hole, 3) || number(hole, 2)] : [number(hole, 1), number(hole, 1)];
    const names = child(n, 'layers') ?? [];
    const layers = kind === 'np_thru_hole' ? [] : this.expand(names);
    const drill = Math.min(dw, dh);
    const half = (Math.max(dw, dh) - drill) / 2;
    const slot = half > 0.001 ? turn(dw > dh ? { x: half, y: 0 } : { x: 0, y: half }) : undefined;
    const size = child(n, 'size');
    return {
      number: atom(n) ?? '',
      name: this.pinName(unescape(atom(child(n, 'pinfunction')) ?? ''), atom(n) ?? ''),
      type: atom(child(n, 'pintype')) ?? '',
      net: this.net(n),
      at,
      shape: layers.length === 0 ? [] : padShape(n).map((poly) => poly.map(turn).map((p) => ({ x: at.x + p.x, y: at.y + p.y }))),
      layers,
      mask: (['top', 'bottom'] as const).filter((s) => names.includes('*.Mask') || names.includes(s === 'top' ? 'F.Mask' : 'B.Mask')),
      margin: number(child(n, 'solder_mask_margin')) || margin,
      drill,
      ...(slot ? { slot } : {}),
      size: Math.min(number(size, 1), number(size, 2) || number(size, 1)),
    };
  }

  part(n: Sexpr[]): BoardPart {
    const where = child(n, 'at');
    const at = mmAt(where);
    const angle = number(where, 3);
    const turn = rotator(angle);
    const place: Place = (p) => {
      const q = turn(p);
      return { x: at.x + q.x, y: at.y + q.y };
    };
    const texts = children(n, 'fp_text');
    const properties = children(n, 'property');
    const fields = Object.fromEntries(properties.map((p) => [atom(p) ?? '', atom(p, 2) ?? '']));
    // Hasta KiCad 7 la referencia y el valor son textos; desde la 8, propiedades.
    const field = (kind: string, name: string): string => atom(texts.find((x) => x[1] === kind), 2) ?? fields[name] ?? '';
    const ref = field('reference', 'Reference');
    const value = field('value', 'Value');
    const silk: BoardSilk[] = [];
    const bodies: Mm[] = [];
    for (const item of n) {
      if (!isList(item)) continue;
      const kind = String(item[0]);
      if (kind === 'fp_text' || (kind === 'property' && child(item, 'at'))) {
        const spot = child(item, 'at');
        const text = (atom(item, 2) ?? '').replaceAll('${REFERENCE}', ref).replaceAll('${VALUE}', value).replaceAll('%R', ref).replaceAll('%V', value);
        this.text(item, text, place(mmAt(spot)), number(spot, 3), silk);
      } else if (kind.startsWith('fp_')) {
        this.drawing(item, place, silk, FREE_ART);
        if (FAB_LAYERS.has(layerOf(item))) bodies.push(...(drawingOf(item)?.pts ?? []));
      }
    }
    const pads = children(n, 'pad').map((p) => this.pad(p, place, number(child(n, 'solder_mask_margin')) || this.margin));
    if (bodies.length === 0) {
      const back = rotator(-angle);
      bodies.push(...[...silk.filter((s) => s.pts.length > 0).flatMap((s) => s.pts), ...pads.map((p) => p.at)].map((p) => back({ x: p.x - at.x, y: p.y - at.y })));
    }
    const xs = bodies.map((p) => p.x);
    const ys = bodies.map((p) => p.y);
    return {
      ref,
      value,
      footprint: atom(n) ?? '',
      description: atom(child(n, 'descr')) ?? '',
      fields,
      side: layerOf(n) === BOTTOM ? 'bottom' : 'top',
      at,
      angle,
      body: bodies.length === 0 ? null : { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
      pads,
      silk,
    };
  }

  tracks(): BoardTrack[] {
    return this.root.flatMap((n): BoardTrack[] => {
      if (!isList(n) || (n[0] !== 'segment' && n[0] !== 'arc')) return [];
      const base = { net: this.net(n), layer: layerOf(n), width: number(child(n, 'width')) };
      const [start, end] = [mmAt(child(n, 'start')), mmAt(child(n, 'end'))];
      const pts = n[0] === 'arc' ? arcThrough(start, mmAt(child(n, 'mid')), end) : [start, end];
      return pts.slice(1).map((b, i) => ({ ...base, a: pts[i] as Mm, b }));
    });
  }

  vias(): BoardVia[] {
    return children(this.root, 'via').map((n) => {
      const ends = (child(n, 'layers') ?? []).slice(1).map((l) => this.copper.indexOf(String(l)));
      const [from, to] = [Math.min(...ends), Math.max(...ends)];
      const size = number(child(n, 'size'));
      return { net: this.net(n), at: mmAt(child(n, 'at')), size, drill: number(child(n, 'drill')) || size / 2, layers: ends.length === 2 && from >= 0 ? this.copper.slice(from, to + 1) : this.copper };
    });
  }

  fills(): { fills: BoardFill[]; unfilled: number } {
    const fills: BoardFill[] = [];
    let unfilled = 0;
    for (const z of children(this.root, 'zone')) {
      if (child(z, 'keepout')) continue;
      const net = this.net(z) || unescape(atom(child(z, 'net_name')) ?? '');
      const parts = children(z, 'filled_polygon');
      if (parts.length === 0) unfilled++;
      // Los rellenos antiguos hay que repasarlos con un trazo del grosor mínimo de la zona.
      const thick = this.version < SOLID_FILLS && atom(child(z, 'filled_areas_thickness')) !== 'no' ? number(child(z, 'min_thickness')) : 0;
      for (const p of parts) {
        const pts = ptsOf(child(p, 'pts'));
        const layer = layerOf(p) || layerOf(z);
        if (pts.length < 3) continue;
        const mask = MASK_LAYERS[layer];
        if (mask !== undefined) {
          this.openings.push({ side: mask, pts });
          continue;
        }
        fills.push({ net, layer, pts });
        if (thick > 0) pts.forEach((b, i) => fills.push({ net, layer, pts: capsule(pts.at(i - 1) as Mm, b, thick / 2) }));
      }
    }
    return { fills: [...fills, ...this.art], unfilled };
  }

  read(): BoardFile {
    const parts = [...children(this.root, 'footprint'), ...children(this.root, 'module')].map((n) => this.part(n));
    const silk: BoardSilk[] = [];
    for (const n of this.root) {
      if (!isList(n)) continue;
      if (n[0] === 'gr_text') {
        const spot = child(n, 'at');
        this.text(n, unescape(atom(n) ?? ''), mmAt(spot), number(spot, 3), silk);
      } else if (String(n[0]).startsWith('gr_')) this.drawing(n, same, silk, '');
    }
    const tracks = this.tracks();
    const vias = this.vias();
    const { fills, unfilled } = this.fills();
    if (parts.length === 0 && tracks.length === 0) throw new KicadError('EMPTY_PCB');
    const { loops, open } = chainOutline(this.edges);
    const outline = loops
      .sort((a, b) => area(b) - area(a))
      // Un contorno dentro de un número impar de otros es un recorte.
      .map((pts, i, all) => ({ pts, hole: all.slice(0, i).filter((o) => inside(pts[0] as Mm, o)).length % 2 === 1 }));
    return { version: this.version, copper: this.copper, parts, tracks, vias, fills, openings: this.openings, silk, outline: outline.length > 0 ? outline : [{ pts: around(parts, tracks), hole: false }], openOutline: open || outline.length === 0, unfilled };
  }
}

/** Rectángulo con 3 mm de margen alrededor de todo, para una placa sin borde. */
function around(parts: readonly BoardPart[], tracks: readonly BoardTrack[]): Mm[] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (p: Mm): void => {
    [x0, y0, x1, y1] = [Math.min(x0, p.x), Math.min(y0, p.y), Math.max(x1, p.x), Math.max(y1, p.y)];
  };
  for (const p of parts) {
    add(p.at);
    for (const pad of p.pads) for (const poly of pad.shape) poly.forEach(add);
  }
  for (const s of tracks) [s.a, s.b].forEach(add);
  const m = 3;
  return [{ x: x0 - m, y: y0 - m }, { x: x1 + m, y: y0 - m }, { x: x1 + m, y: y1 + m }, { x: x0 - m, y: y1 + m }];
}

/** Puente de cable: varios agujeros de la misma red y con el mismo número. */
function isBridge(p: BoardPart): boolean {
  const [first] = p.pads;
  return p.pads.length > 1 && first !== undefined && first.net !== '' && p.pads.every((x) => x.net === first.net && x.number === first.number);
}

/** Huellas que son piezas del circuito: ni agujeros de montaje, ni logotipos, ni puentes de cable. */
export function circuitParts(file: BoardFile): BoardPart[] {
  const users = new Map<string, Set<BoardPart>>();
  for (const p of file.parts) for (const { net } of p.pads) if (net !== '') users.set(net, (users.get(net) ?? new Set()).add(p));
  const joined = (p: BoardPart): boolean => p.pads.some((x) => (users.get(x.net)?.size ?? 0) > 1);
  const pins = (p: BoardPart): number => new Set(p.pads.filter((x) => x.net !== '').map((x) => x.number)).size;
  // En una placa que no guarda sus redes no se puede saber: valen todas.
  return file.parts.filter((p) => !isBridge(p) && (users.size === 0 || joined(p) || pins(p) > 1));
}

export function readBoard(text: string): BoardFile {
  const root = parseSexpr(text);
  if (root[0] !== 'kicad_pcb') throw new KicadError('NOT_PCB');
  return new Reader(root).read();
}
