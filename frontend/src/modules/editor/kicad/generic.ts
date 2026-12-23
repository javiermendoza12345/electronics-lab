import type { LibraryPart, SymbolShapeData } from '@elab/schema';
import { t } from '../../../app/i18n';
import { PORT_TYPE } from '../../../app/blocks';
import { boxSymbol } from '../../../app/user-parts';
import type { LibPin, LibSymbol, Mm } from './reader';
import { stableUuid } from './parts';
import { atom, child, children, number, type Sexpr } from './sexpr';

/**
 * Pieza propia para un símbolo de KiCad que el simulador no conoce: conserva su dibujo, sus
 * pines y sus conexiones, pero no tiene modelo. Por dentro es un bloque con un puerto suelto en
 * cada pin, así que en la simulación se comporta como si no estuviera.
 */

const LIMIT = 190;
const MAX_PINS = 64;
const MAX_SHAPES = 400;

export interface GenericPart {
  readonly part: LibraryPart;
  /** Pin de la pieza de cada pin del símbolo, en su orden (los que no caben, sin pin). */
  readonly pinIds: readonly (string | undefined)[];
}

const clamp = (v: number): number => Math.max(-LIMIT, Math.min(LIMIT, v));
const tidy = (v: number): number => Math.round(clamp(v) * 100) / 100 + 0;

/** Arco por tres puntos (o recta, si están alineados). */
function arcPoints(a: Mm, m: Mm, b: Mm): Mm[] {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-9) return [a, b];
  const sq = (p: Mm): number => p.x * p.x + p.y * p.y;
  const c = { x: (sq(a) * (m.y - b.y) + sq(m) * (b.y - a.y) + sq(b) * (a.y - m.y)) / d, y: (sq(a) * (b.x - m.x) + sq(m) * (a.x - b.x) + sq(b) * (m.x - a.x)) / d };
  const angle = (p: Mm): number => Math.atan2(p.y - c.y, p.x - c.x);
  const turn = 2 * Math.PI;
  const from = angle(a);
  const ccw = (p: Mm): number => (((angle(p) - from) % turn) + turn) % turn;
  const sweep = ccw(m) <= ccw(b) ? ccw(b) : ccw(b) - turn;
  const r = Math.hypot(a.x - c.x, a.y - c.y);
  return Array.from({ length: 13 }, (_, i) => ({ x: c.x + r * Math.cos(from + (sweep * i) / 12), y: c.y + r * Math.sin(from + (sweep * i) / 12) }));
}

function shapeData(node: Sexpr[], scale: number): SymbolShapeData[] {
  const point = (n: Sexpr[] | undefined): Mm => ({ x: tidy(number(n, 1) / scale), y: tidy(-number(n, 2) / scale) });
  const line = (pts: readonly Mm[]): SymbolShapeData[] => (pts.length < 2 ? [] : [{ type: 'line', points: pts.slice(0, 200).flatMap((p) => [tidy(p.x), tidy(p.y)]) }]);
  switch (node[0]) {
    case 'rectangle': {
      const a = point(child(node, 'start'));
      const b = point(child(node, 'end'));
      const [width, height] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
      return width > 0 && height > 0 ? [{ type: 'rect', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height }] : line([a, b]);
    }
    case 'circle': {
      const radius = tidy(number(child(node, 'radius')) / scale);
      return radius > 0 ? [{ type: 'circle', ...point(child(node, 'center')), radius }] : [];
    }
    case 'arc':
      return child(node, 'mid') ? line(arcPoints(point(child(node, 'start')), point(child(node, 'mid')), point(child(node, 'end')))) : [];
    case 'polyline':
      return line(children(child(node, 'pts'), 'xy').map(point));
    default: {
      const text = (atom(node) ?? '').slice(0, 40);
      return text ? [{ type: 'text', ...point(child(node, 'at')), text, size: 9 }] : [];
    }
  }
}

/** Trazo de la patilla y, si el símbolo lo enseña, su nombre por dentro. */
function pinShapes(p: LibPin, scale: number, showName: boolean): SymbolShapeData[] {
  const rad = (p.angle * Math.PI) / 180;
  const dir = { x: Math.round(Math.cos(rad)), y: -Math.round(Math.sin(rad)) };
  const from = { x: Math.round(p.at.x / scale), y: Math.round(-p.at.y / scale) };
  const to = { x: p.at.x / scale + (dir.x * p.length) / scale, y: -p.at.y / scale + (dir.y * p.length) / scale };
  const out: SymbolShapeData[] = p.length > 0 ? [{ type: 'line', points: [tidy(from.x), tidy(from.y), tidy(to.x), tidy(to.y)] }] : [];
  const name = p.name.replace(/~\{([^}]*)\}/g, '$1').slice(0, 14);
  if (showName && name && name !== '~') {
    const reach = 0.5 + name.length * 0.27;
    out.push({ type: 'text', x: tidy(to.x + dir.x * reach), y: tidy(to.y + dir.y * 0.8), text: name, size: 8 });
  }
  return out;
}

const slug = (s: string): string =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '') || 'pieza';

export function genericPart(lib: LibSymbol, unit: number, style: number, scale: number, reference: string): GenericPart {
  const { pins, shapes } = lib.unit(unit, style);
  const symbolName = lib.id.split(':').pop() ?? lib.id;
  const used = new Set<string>();
  // Primero los pines a la vista: si no caben todos, sobran los ocultos.
  const order = pins.map((p, i) => ({ p, i })).sort((a, b) => Number(a.p.hidden) - Number(b.p.hidden));
  const kept = new Set(order.slice(0, MAX_PINS).map(({ i }) => i));
  const pinIds = pins.map((p, i) => {
    if (!kept.has(i)) return undefined;
    const base = p.number.replace(/[^A-Za-z0-9_+-]/g, '').slice(0, 12) || `P${i + 1}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    return id;
  });
  const shown = pins.flatMap((p, i) => (pinIds[i] === undefined ? [] : [{ p, id: pinIds[i] as string }]));
  const drawn = [...shapes.flatMap((s) => shapeData(s, scale)), ...pins.filter((p) => !p.hidden).flatMap((p) => pinShapes(p, scale, !lib.hidePinNames))].slice(0, MAX_SHAPES);
  const position = (p: LibPin) => ({ x: Math.round(clamp(p.at.x / scale)) + 0, y: Math.round(clamp(-p.at.y / scale)) + 0 });
  const xs = shown.map(({ p }) => position(p).x);
  const ys = shown.map(({ p }) => position(p).y);
  const span = (v: readonly number[]): number => Math.min(400, Math.max(2, Math.max(...v) - Math.min(...v)));
  const base: Omit<LibraryPart, 'typeId'> = {
    ...common(`${symbolName}${lib.units > 1 ? ` (${String.fromCodePoint(64 + unit)})` : ''}`, lib.description, reference, shown.map(({ id }) => id)),
    pins: shown.map(({ p, id }) => ({ id, label: (p.name === '~' || p.name === '' ? p.number : p.name).slice(0, 32), position: position(p) })),
    symbol: { width: span(xs), height: span(ys), shapes: drawn },
  };
  return { part: typed(symbolName, base), pinIds };
}

/** Lo que no depende del dibujo: nombre, descripción y el bloque vacío que hace de modelo. */
const common = (name: string, description: string, reference: string, ids: readonly string[]): Omit<LibraryPart, 'typeId' | 'pins' | 'symbol'> => ({
  version: 1,
  name: name.slice(0, 64) || 'KiCad',
  refPrefix: /^[A-Z]{1,4}/.exec(reference.toUpperCase())?.[0] ?? 'U',
  description: `${description ? `${description}. ` : ''}${t('Importada de KiCad, sin modelo de simulación.')}`.slice(0, 2000),
  params: [],
  model: {
    kind: 'block',
    circuit: {
      components: ids.map((id, i) => ({ id: `p${i + 1}`, typeId: PORT_TYPE, typeVersion: 1, ref: `P${i + 1}`, position: { x: 0, y: i * 2 }, rotation: 0, flipped: false, props: { name: id } })),
      wires: [],
      junctions: [],
      labels: [],
    },
  },
});

/** El mismo símbolo da siempre el mismo tipo: importar dos veces no llena «Mis piezas». */
const typed = (name: string, base: Omit<LibraryPart, 'typeId'>): LibraryPart => ({ typeId: `user.kicad-${slug(name)}-${stableUuid(JSON.stringify(base)).slice(0, 8)}`, ...base });

/** Pieza propia para una huella sin símbolo: una caja con sus patillas a los dos lados. */
export function genericBox(name: string, pins: readonly { readonly number: string; readonly name: string }[], description: string, reference: string): GenericPart {
  const kept = pins.slice(0, MAX_PINS);
  const box = boxSymbol(name, kept.map((p) => (p.name === '' || p.name === '~' || p.name === p.number ? p.number : `${p.number} ${p.name}`).slice(0, 32)));
  const ids = box.pins.map((p) => p.id);
  return { part: typed(name, { ...common(name, description, reference, ids), ...box }), pinIds: pins.map((_, i) => ids[i]) };
}
