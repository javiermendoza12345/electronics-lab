import { atom, child, children, isList, number, parseSexpr, type Sexpr } from './sexpr';

/**
 * Lectura de una hoja de esquema (`.kicad_sch`, KiCad 6 en adelante) a datos sencillos, con las
 * posiciones en milímetros y los pines ya en su sitio de la hoja.
 */

export interface Mm {
  readonly x: number;
  readonly y: number;
}

export interface SheetPin {
  readonly number: string;
  readonly name: string;
  readonly type: string;
  readonly hidden: boolean;
  readonly at: Mm;
}

export interface LibPin {
  readonly number: string;
  readonly name: string;
  readonly type: string;
  readonly hidden: boolean;
  /** En la biblioteca: y hacia arriba. */
  readonly at: Mm;
  readonly angle: number;
  readonly length: number;
}

export interface LibSymbol {
  readonly id: string;
  readonly power: boolean;
  readonly description: string;
  readonly hidePinNames: boolean;
  readonly units: number;
  /** Pines y dibujo de una unidad (con lo común a todas). */
  readonly unit: (n: number, style: number) => { readonly pins: readonly LibPin[]; readonly shapes: readonly Sexpr[][] };
}

export interface SheetSymbol {
  readonly lib: LibSymbol;
  readonly uuid: string;
  readonly at: Mm;
  readonly angle: number;
  readonly mirror: 'x' | 'y' | null;
  readonly unit: number;
  readonly style: number;
  readonly fields: Readonly<Record<string, string>>;
  /** Referencia según la ruta de la hoja. */
  readonly refs: ReadonlyMap<string, string>;
  readonly pins: readonly SheetPin[];
}

export type LabelKind = 'local' | 'global' | 'hierarchical';

export interface Sheet {
  readonly uuid: string;
  readonly version: number;
  readonly title: string;
  readonly symbols: readonly SheetSymbol[];
  readonly wires: readonly (readonly [Mm, Mm])[];
  readonly junctions: readonly Mm[];
  readonly labels: readonly { readonly kind: LabelKind; readonly name: string; readonly at: Mm }[];
  readonly sheets: readonly { readonly uuid: string; readonly name: string; readonly file: string; readonly pins: readonly { readonly name: string; readonly at: Mm }[] }[];
  readonly buses: number;
  /** Símbolos sin definición en el archivo: no se pueden leer. */
  readonly lost: number;
  /** Referencias al estilo de KiCad 6 (ruta completa del símbolo → referencia). */
  readonly rootRefs: ReadonlyMap<string, string>;
}

export class KicadError extends Error {
  override readonly name = 'KicadError';
}

const at = (n: Sexpr[] | undefined): Mm => ({ x: number(n, 1), y: number(n, 2) });
/** Caracteres que KiCad escribe con su nombre entre llaves. */
const ESCAPES: readonly (readonly [string, string])[] = [
  ['{slash}', '/'],
  ['{quote}', "'"],
  ['{dblquote}', '"'],
  ['{space}', ' '],
  ['{return}', ' '],
  ['{backslash}', '\\'],
  ['{colon}', ':'],
  ['{lt}', '<'],
  ['{gt}', '>'],
  ['{brace}', '{'],
];
export const unescape = (s: string): string => ESCAPES.reduce((text, [code, char]) => text.replaceAll(code, char), s);
/** `hide` suelto (hasta KiCad 7) o `(hide yes)` (desde la 8). */
const hidden = (n: Sexpr[] | undefined): boolean => n !== undefined && (n.includes('hide') || atom(child(n, 'hide')) === 'yes');

function readLibSymbol(node: Sexpr[]): LibSymbol {
  const id = atom(node) ?? '';
  const bodies = children(node, 'symbol').map((s) => {
    const m = /_(\d+)_(\d+)$/.exec(atom(s) ?? '');
    return { unit: Number(m?.[1] ?? 0), style: Number(m?.[2] ?? 0), node: s };
  });
  const pin = (p: Sexpr[]): LibPin => ({
    type: atom(p) ?? '',
    hidden: hidden(p),
    at: at(child(p, 'at')),
    angle: number(child(p, 'at'), 3),
    length: number(child(p, 'length')),
    name: unescape(atom(child(p, 'name')) ?? ''),
    number: atom(child(p, 'number')) ?? '',
  });
  return {
    id,
    power: child(node, 'power') !== undefined,
    description: children(node, 'property').find((p) => p[1] === 'ki_description' || p[1] === 'Description')?.[2]?.toString() ?? '',
    hidePinNames: hidden(child(node, 'pin_names')),
    units: Math.max(1, ...bodies.map((b) => b.unit)),
    unit: (n, style) => {
      const own = bodies.filter((b) => (b.unit === 0 || b.unit === n) && (b.style === 0 || b.style === style));
      return {
        pins: own.flatMap((b) => children(b.node, 'pin').map(pin)),
        shapes: own.flatMap((b) => b.node.filter((s): s is Sexpr[] => isList(s) && ['rectangle', 'circle', 'polyline', 'arc', 'text'].includes(String(s[0])))),
      };
    },
  };
}

/** De la biblioteca (y hacia arriba) a la hoja: primero el giro y después el espejo. */
export function symbolPoint(p: Mm, place: { readonly at: Mm; readonly angle: number; readonly mirror: 'x' | 'y' | null }): Mm {
  let x = p.x;
  let y = -p.y;
  for (let a = ((place.angle % 360) + 360) % 360; a >= 90; a -= 90) [x, y] = [y, -x];
  if (place.mirror === 'y') x = -x;
  if (place.mirror === 'x') y = -y;
  return { x: place.at.x + x, y: place.at.y + y };
}

export function readSheet(text: string): Sheet {
  const root = parseSexpr(text);
  if (root[0] === 'kicad_pcb') throw new KicadError('PCB');
  if (root[0] !== 'kicad_sch') throw new KicadError('NOT_SCH');
  const libs = new Map(children(child(root, 'lib_symbols'), 'symbol').map((s) => [atom(s) ?? '', readLibSymbol(s)] as const));

  const symbols = children(root, 'symbol').flatMap((s): SheetSymbol[] => {
    const lib = libs.get(atom(child(s, 'lib_name')) ?? '') ?? libs.get(atom(child(s, 'lib_id')) ?? '');
    if (!lib) return [];
    const mirror = atom(child(s, 'mirror'));
    const place = { at: at(child(s, 'at')), angle: number(child(s, 'at'), 3), mirror: mirror === 'x' || mirror === 'y' ? mirror : null } as const;
    const unit = number(child(s, 'unit')) || 1;
    const style = number(child(s, 'convert') ?? child(s, 'body_style')) || 1;
    const refs = new Map(children(child(s, 'instances'), 'project').flatMap((p) => children(p, 'path').map((path) => [atom(path) ?? '', atom(child(path, 'reference')) ?? ''] as const)));
    return [
      {
        lib,
        uuid: atom(child(s, 'uuid')) ?? '',
        ...place,
        unit,
        style,
        fields: Object.fromEntries(children(s, 'property').map((p) => [atom(p) ?? '', atom(p, 2) ?? ''])),
        refs,
        pins: lib.unit(unit, style).pins.map((p) => ({ number: p.number, name: p.name, type: p.type, hidden: p.hidden, at: symbolPoint(p.at, place) })),
      },
    ];
  });

  const wires = children(root, 'wire').flatMap((w) => {
    const pts = children(child(w, 'pts'), 'xy').map(at);
    return pts.slice(1).map((b, i) => [pts[i] as Mm, b] as const);
  });
  const labels = (['label', 'global_label', 'hierarchical_label'] as const).flatMap((tag) =>
    children(root, tag).map((l) => ({ kind: ({ label: 'local', global_label: 'global', hierarchical_label: 'hierarchical' } as const)[tag], name: unescape(atom(l) ?? ''), at: at(child(l, 'at')) })),
  );
  const sheets = children(root, 'sheet').map((s) => {
    const field = (re: RegExp): string => atom(children(s, 'property').find((p) => re.test(atom(p) ?? '')), 2) ?? '';
    return { uuid: atom(child(s, 'uuid')) ?? '', name: field(/^Sheet ?name$/), file: field(/^Sheet ?file$/), pins: children(s, 'pin').map((p) => ({ name: unescape(atom(p) ?? ''), at: at(child(p, 'at')) })) };
  });
  return {
    uuid: atom(child(root, 'uuid')) ?? '',
    version: number(child(root, 'version')),
    title: atom(child(child(root, 'title_block'), 'title')) ?? '',
    symbols,
    wires,
    junctions: children(root, 'junction').map((j) => at(child(j, 'at'))),
    labels,
    sheets,
    buses: children(root, 'bus').length,
    lost: children(root, 'symbol').length - symbols.length,
    rootRefs: new Map(children(child(root, 'symbol_instances'), 'path').map((p) => [atom(p) ?? '', atom(child(p, 'reference')) ?? ''])),
  };
}
