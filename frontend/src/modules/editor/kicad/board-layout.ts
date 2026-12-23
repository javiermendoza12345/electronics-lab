import type { ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { boundsOf, type Point, type Resolver } from '../../../stores/circuit/geometry';
import type { BodyStyle, PlacedFootprint } from '../pcb/footprints';
import { PITCH_MM, pinName, type PcbLayout, type PcbPad, type PcbPart, type PcbSegment, type PcbVia } from '../pcb/layout';
import type { PartSilk, SilkShape } from '../pcb/silk';
import type { OpenBoard } from './board-file';
import { rotator } from './pcb-geometry';
import { BOTTOM, TOP, type BoardFile, type BoardPart, type BoardSilk, type Side } from './pcb-reader';
import type { Mm } from './reader';

/**
 * La placa de KiCad con la forma que usan las demás salidas (vista previa, reglas, 3D, PDF y
 * Gerber). Nada se vuelve a trazar: son sus mismas pistas, en unidades de rejilla.
 */

const units = (p: Mm): Point => ({ x: p.x / PITCH_MM, y: p.y / PITCH_MM });
const faces = (layers: readonly string[]): Side[] => [...(layers.includes(TOP) ? (['top'] as const) : []), ...(layers.includes(BOTTOM) ? (['bottom'] as const) : [])];

/** Cuerpo que corresponde a una huella de las bibliotecas de KiCad: estilo, alto (mm) y color. */
const BODIES: readonly (readonly [RegExp, BodyStyle, number, string])[] = [
  [/^R_Axial/, 'resistor', 2.4, '#e7d3a8'],
  [/^L_Axial/, 'inductor', 3.4, '#4d7c0f'],
  [/^D_(DO-35|DO-34)/, 'glass-diode', 1.8, '#f97316'],
  [/^D_(DO|A-405|5W|T-1|P600)/, 'diode', 2.7, '#111827'],
  [/^C_(Disc|Rect)/, 'disc', 6, '#c2410c'],
  [/^(CP_Radial|C_Radial)/, 'electrolytic', 11, '#1e3a8a'],
  [/^LED_D/, 'led', 8.6, '#ef4444'],
  [/^(TO-92|TO-18)/, 'to92', 4.8, '#1f2937'],
  [/^TO-220[^_]*_.*Vertical/, 'to220', 15, '#111827'],
  [/^C?E?R?DIP-/, 'dip', 3.6, '#111827'],
  [/^PinHeader|^PinSocket/, 'header', 8.5, '#111827'],
  [/^SW_PUSH_6mm/, 'button', 5, '#111827'],
];

const bareName = (footprint: string): string => footprint.split(':').pop() ?? footprint;

/** Pieza que está en la placa pero no en el circuito: solo tiene cuerpo y nombre. */
function strayPart(p: BoardPart): Pick<PcbPart, 'inst' | 'def'> {
  const def: ComponentDefinition = { typeId: 'kicad.footprint', version: 1, name: p.value || bareName(p.footprint), category: 'custom', refPrefix: 'U', pins: [], properties: [], symbol: { width: 1, height: 1, shapes: [] }, models: {}, docs: { description: '' } };
  const inst: ComponentInstance = { id: `kicad:${p.ref}`, typeId: def.typeId, typeVersion: 1, ref: p.ref, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: {} };
  return { def, inst };
}

function bodyOf(p: BoardPart, pinOf: ReadonlyMap<string, string>): PlacedFootprint | undefined {
  if (!p.body || p.pads.length === 0) return undefined;
  const name = bareName(p.footprint);
  const through = p.pads.filter((x) => x.drill > 0 && x.shape.length > 0);
  const [, known, height, color] = BODIES.find(([re]) => re.test(name)) ?? [null, 'box' as const, 3, '#334155'];
  const style = through.length > 0 ? known : 'box';
  const turn = rotator(p.angle);
  const { x0, y0, x1, y1 } = p.body;
  const c = turn({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  const center = units({ x: p.at.x + c.x, y: p.at.y + c.y });
  const [w, h] = [x1 - x0, y1 - y0];
  const tall = style === 'dip' || (style !== 'to92' && h > w);
  const axis = turn(tall ? { x: 0, y: 1 } : { x: 1, y: 0 });
  const first = p.pads.find((x) => x.number === '1') ?? p.pads[0];
  const at1 = first && units(first.at);
  const side = at1 && (at1.x - center.x) * axis.x + (at1.y - center.y) * axis.y < 0 ? { x: -axis.x, y: -axis.y } : axis;
  const away = { x: -side.x, y: -side.y };
  const third = through.find((x) => x.number === '3');
  const front = first && third ? { x: -(third.at.y - first.at.y), y: third.at.x - first.at.x } : undefined;
  const size = front ? Math.hypot(front.x, front.y) : 0;
  const mark = style === 'electrolytic' ? away : (style === 'to92' || style === 'to220') && front && size > 0 ? { x: front.x / size, y: front.y / size } : side;
  const long = Math.max(tall ? h : w, 0.4);
  const reach = through.length === 2 ? Math.hypot((through[1]?.at.x ?? 0) - (through[0]?.at.x ?? 0), (through[1]?.at.y ?? 0) - (through[0]?.at.y ?? 0)) : Infinity;
  const lead = style === 'resistor' || style === 'inductor' || style === 'diode' || style === 'glass-diode';
  const smd = through.length === 0;
  return {
    name,
    style,
    center,
    axis,
    // La capa Fab de las axiales dibuja también las patillas.
    length: lead ? Math.min(long, Math.max(reach - 2, 2)) : long,
    width: Math.max(tall ? w : h, 0.3),
    height: smd ? Math.min(height, Math.max(0.35, Math.min(w, h) * 0.55)) : height,
    color,
    pads: new Map(through.map((x, i) => [pinOf.get(x.number) ?? `${x.number}#${i}`, units(x.at)] as const)),
    free: [],
    padMm: first?.size ?? 1.6,
    drillMm: first?.drill ?? 0.8,
    mark,
    ...(style === 'electrolytic' && at1 ? { plus: at1 } : {}),
    generic: false,
  };
}

const silkShape = (s: BoardSilk): SilkShape => ({ t: 'poly', pts: s.pts.map(units), width: s.width, ...(s.close ? { close: true } : {}), ...(s.fill ? { fill: true } : {}), ...(s.side === 'bottom' ? { side: 'bottom' as const } : {}) });

function partSilk(p: BoardPart): PartSilk {
  const shapes = p.silk.map(silkShape);
  // La caja se mide en el cuerpo, no en los rótulos: es la que dice si dos piezas se pisan.
  const turn = rotator(p.angle);
  const corners = p.body ? [[p.body.x0, p.body.y0], [p.body.x1, p.body.y0], [p.body.x1, p.body.y1], [p.body.x0, p.body.y1]].map(([x = 0, y = 0]) => turn({ x, y })).map((q) => units({ x: p.at.x + q.x, y: p.at.y + q.y })) : [units(p.at)];
  const b = boundsOf(corners);
  return { ref: p.ref, shapes, box: { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height } };
}

/** Pines del circuito que van a cada patilla de la placa («U1.8»). */
function pinsByPad({ board }: OpenBoard, circuit: Circuit): Map<string, { componentId: string; pinId: string }[]> {
  const alive = new Set(circuit.components.map((c) => c.id));
  const out = new Map<string, { componentId: string; pinId: string }[]>();
  for (const l of board.links) if (alive.has(l.componentId)) out.set(l.pad, [...(out.get(l.pad) ?? []), l]);
  return out;
}

export function boardLayout(open: OpenBoard, circuit: Circuit, resolve: Resolver): PcbLayout {
  const { file } = open;
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const linked = pinsByPad(open, circuit);
  let loose = 0;
  // Dos cobres sin red no están unidos entre sí: cada uno es la suya.
  const net = (name: string): string => name || `nc:kicad:${++loose}`;

  const pads: PcbPad[] = [];
  const parts: PcbPart[] = [];
  for (const p of file.parts) {
    const pinOf = new Map<string, string>();
    let owner: ComponentInstance | undefined;
    const own = new Map<string, string>();
    for (const pad of p.pads) {
      const hits = linked.get(`${p.ref}.${pad.number}`) ?? [];
      for (const h of hits) {
        owner ??= byId.get(h.componentId);
        if (h.componentId === owner?.id) pinOf.set(pad.number, h.pinId);
      }
      if (pad.layers.length === 0 && pad.drill === 0) continue;
      const names = hits.flatMap((h) => {
        const inst = byId.get(h.componentId);
        const pin = inst && resolve(inst.typeId)?.pins.find((x) => x.id === h.pinId);
        return inst && pin ? [pinName(inst.ref, pin)] : [];
      });
      // Los pads sin red que se llaman igual son la misma patilla.
      const id = pad.net || (own.get(pad.number) ?? net(''));
      own.set(pad.number, id);
      pads.push({
        ...units(pad.at),
        net: id,
        kind: 'part',
        pins: names.length > 0 ? names : [pad.number ? `${p.ref}.${pad.number}` : p.ref],
        diameter: pad.shape.length === 0 ? 0 : pad.size,
        drill: pad.drill,
        shape: pad.shape.map((poly) => poly.map(units)),
        layers: faces(pad.layers),
        mask: pad.mask,
        margin: pad.margin,
        ...(pad.slot ? { slot: units(pad.slot) } : {}),
      });
    }
    const def = owner && resolve(owner.typeId);
    const footprint = bodyOf(p, pinOf);
    if (p.pads.some((x) => x.layers.length > 0)) parts.push({ ...(owner && def ? { inst: { ...owner, ref: p.ref }, def } : strayPart(p)), external: false, ...(footprint ? { footprint } : {}) });
  }

  const segment = (s: BoardFile['tracks'][number]): PcbSegment => ({ net: s.net || 'nc:kicad', a: units(s.a), b: units(s.b), width: s.width, ...(s.layer === TOP ? { layer: 'top' as const } : {}) });
  const vias = file.vias.map((v): PcbVia & { readonly all: readonly string[] } => ({ ...units(v.at), net: net(v.net), diameter: v.size, drill: v.drill, layers: faces(v.layers), all: v.layers }));
  const outer = (l: string): boolean => l === TOP || l === BOTTOM;
  const outline = file.outline.map((o) => ({ pts: o.pts.map(units), hole: o.hole }));
  const board = boundsOf(outline.flatMap((o) => (o.hole ? [] : o.pts)));
  const loneSilk = file.silk.map(silkShape);
  return {
    pads,
    traces: file.tracks.filter((s) => outer(s.layer)).map(segment),
    jumpers: [],
    parts,
    warnings: [],
    board,
    sides: 2,
    vias,
    clashes: [],
    imported: {
      outline,
      openings: file.openings.map((o) => ({ side: o.side, pts: o.pts.map(units) })),
      fills: file.fills.filter((f) => outer(f.layer)).map((f) => ({ net: net(f.net), layer: f.layer === TOP ? 'top' : 'bottom', pts: f.pts.map(units) })),
      inner: file.copper
        .filter((l) => !outer(l))
        .map((name) => ({
          name,
          traces: file.tracks.filter((s) => s.layer === name).map(segment),
          fills: file.fills.filter((f) => f.layer === name).map((f) => ({ net: net(f.net), pts: f.pts.map(units) })),
          vias: vias.filter((v) => v.all.includes(name)),
        })),
      silk: [...file.parts.map(partSilk), ...(loneSilk.length > 0 ? [{ ref: '', shapes: loneSilk, box: { x0: 0, y0: 0, x1: 0, y1: 0 } }] : [])],
      under: new Set(file.parts.filter((p) => p.side === 'bottom').map((p) => p.ref)),
    },
  };
}
