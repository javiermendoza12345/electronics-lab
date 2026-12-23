import type { ComponentDefinition } from '@elab/component-sdk';
import { partDefinition } from '@elab/catalog';
import type { Circuit, ComponentInstance, LibraryPart, WireEnd } from '@elab/schema';
import { t } from '../../../app/i18n';
import { pinPosition, type Point, type Resolver } from '../../../stores/circuit/geometry';
import { genericPart } from './generic';
import { matchPart, supplyOf, supplyPin, type KicadPart } from './mapping';
import { TYPE_FIELD, withoutNumber } from './parts';
import { KicadError, readSheet, type Mm, type Sheet, type SheetSymbol } from './reader';
import { SexprError } from './sexpr';

/**
 * Importa el esquema de un proyecto de KiCad (6 o posterior), con sus hojas jerárquicas.
 *
 * Las redes salen de las reglas de KiCad (extremos que coinciden, puntos de unión y nombres), y
 * el circuito se rehace con esas mismas uniones: si el pin de nuestra pieza no cae donde el de
 * KiCad, un cable corto lo lleva hasta allí. Un punto de rejilla son 1,27 mm, la rejilla de los
 * esquemas de KiCad, en la que una resistencia mide lo mismo que aquí; lo que salió de esta
 * aplicación vuelve a su escala, 2,54 mm.
 */

export interface KicadImport {
  readonly name: string;
  /** Nombre de los archivos del proyecto, sin extensión. */
  readonly root: string;
  readonly circuit: Circuit;
  readonly library: readonly LibraryPart[];
  readonly warnings: readonly string[];
  /** Patilla de KiCad («U1.8») de cada pin importado (`idPieza:pin`), para comprobar las redes. */
  readonly origins: ReadonlyMap<string, string>;
}

const KICAD_MM = 1.27;
const OWN_MM = 2.54;
/** Separación entre hojas, en puntos de rejilla. */
const SHEET_GAP = 12;
const MAX_DEPTH = 12;
const MAX_SHEETS = 200;
const GROUND = 'power.ground';
/** Nombres de tierra, del más claro al menos. */
const GROUND_NAMES = ['GND', '0', 'GNDREF', 'GNDD', 'GNDA', 'Earth', 'GNDPWR', 'VSS'];

const nodeKey = (p: Mm): string => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

interface SheetInstance {
  readonly sheet: Sheet;
  /** Ruta de UUID, como la escribe KiCad en las referencias. */
  readonly path: string;
  /** Ruta sin la hoja raíz (KiCad 6). */
  readonly oldPath: string;
  /** Prefijo de los nombres de red locales de la hoja. */
  readonly prefix: string;
}

/** Hojas del proyecto desplegadas: una hoja usada dos veces son dos copias. */
function expandSheets(files: ReadonlyMap<string, string>, rootName: string, warnings: string[]): SheetInstance[] {
  const parsed = new Map<string, Sheet>();
  const read = (file: string): Sheet | undefined => {
    const known = parsed.get(file);
    if (known) return known;
    const text = files.get(file);
    if (text === undefined) return undefined;
    const sheet = readSheet(text);
    parsed.set(file, sheet);
    return sheet;
  };
  const out: SheetInstance[] = [];
  const missing = new Set<string>();
  const visit = (file: string, path: string, oldPath: string, prefix: string, depth: number): void => {
    const sheet = read(file);
    if (!sheet) {
      missing.add(file);
      return;
    }
    if (depth > MAX_DEPTH || out.length >= MAX_SHEETS) throw new KicadError('TOO_MANY_SHEETS');
    const here = path === '' ? `/${sheet.uuid}` : path;
    out.push({ sheet, path: here, oldPath, prefix });
    for (const s of sheet.sheets) visit(baseName(s.file), `${here}/${s.uuid}`, `${oldPath}/${s.uuid}`, `${prefix}${s.name || s.uuid.slice(0, 4)}/`, depth + 1);
  };
  visit(rootName, '', '', '', 0);
  if (missing.size > 0) warnings.push(t('Faltan hojas del esquema: {0}. Importa a la vez todos los .kicad_sch o un ZIP con la carpeta.', { 0: [...missing].join(', ') }));
  return out;
}

/** Hoja raíz: la que se llama como el proyecto o, si no, la que ninguna otra usa. */
function findRoot(files: ReadonlyMap<string, string>): string {
  const sheets = [...files.keys()].filter((f) => f.endsWith('.kicad_sch'));
  const project = [...files.keys()].find((f) => f.endsWith('.kicad_pro'))?.replace(/\.kicad_pro$/, '.kicad_sch');
  if (project && files.has(project)) return project;
  if (sheets.length > 1) {
    const used = new Set(sheets.flatMap((f) => readSheet(files.get(f) as string).sheets.map((s) => baseName(s.file))));
    const free = sheets.find((f) => !used.has(f));
    if (free) return free;
  }
  if (!sheets[0]) throw new KicadError('NO_SCH');
  return sheets[0];
}

/** Postura (giro, espejo y sitio) que deja los pines lo más cerca posible de los de KiCad. */
function fit(def: ComponentDefinition, targets: readonly { readonly pinId: string; readonly at: Point }[], symbol: SheetSymbol): Pick<ComponentInstance, 'position' | 'rotation' | 'flipped'> {
  const preferred = (360 - symbol.angle) % 360;
  let best = { cost: Infinity, pose: { position: { x: 0, y: 0 }, rotation: 0 as ComponentInstance['rotation'], flipped: false } };
  for (const flipped of [false, true])
    for (const rotation of [0, 90, 180, 270] as const) {
      const spots = targets.flatMap(({ pinId, at }) => {
        const p = pinPosition({ position: { x: 0, y: 0 }, rotation, flipped } as ComponentInstance, def, pinId);
        return p ? [{ p, at }] : [];
      });
      for (const anchor of spots) {
        const position = { x: Math.round(anchor.at.x - anchor.p.x) + 0, y: Math.round(anchor.at.y - anchor.p.y) + 0 };
        const distance = spots.reduce((s, { p, at }) => s + Math.abs(position.x + p.x - at.x) + Math.abs(position.y + p.y - at.y), 0);
        const cost = distance + (flipped ? 0.02 : 0) + (rotation === preferred ? 0 : 0.01);
        if (cost < best.cost) best = { cost, pose: { position, rotation, flipped } };
      }
    }
  return best.pose;
}

interface Terminal {
  readonly end: WireEnd;
  readonly at: Point;
}

/** Nodo del dibujo de KiCad con lo que se conecta en él. */
interface Node {
  readonly key: string;
  readonly at: Point;
  readonly terminals: Terminal[];
  readonly labels: string[];
  readonly links: Set<string>;
}

class Builder {
  readonly components: ComponentInstance[] = [];
  readonly wires: Circuit['wires'][number][] = [];
  readonly junctions: Circuit['junctions'][number][] = [];
  readonly labels: Circuit['labels'][number][] = [];
  readonly library = new Map<string, LibraryPart>();
  private readonly defs = new Map<string, ComponentDefinition>();
  private readonly refs = new Set<string>();
  private counter = 0;

  constructor(private readonly resolve: Resolver) {}

  id(prefix: string): string {
    return `${prefix}${++this.counter}`;
  }

  def(typeId: string): ComponentDefinition | undefined {
    return this.defs.get(typeId) ?? this.resolve(typeId);
  }

  register(part: LibraryPart): void {
    if (this.library.has(part.typeId)) return;
    this.library.set(part.typeId, part);
    this.defs.set(part.typeId, partDefinition(part));
  }

  add(def: ComponentDefinition, ref: string, props: ComponentInstance['props'], pose: Pick<ComponentInstance, 'position' | 'rotation' | 'flipped'>): ComponentInstance {
    let unique = ref.slice(0, 28) || def.refPrefix;
    const base = withoutNumber(unique) || def.refPrefix;
    if (this.refs.has(unique) || unique.endsWith('?')) for (let n = 1; this.refs.has(unique) || unique.endsWith('?'); n++) unique = `${base}${n}`;
    this.refs.add(unique);
    const inst: ComponentInstance = { id: this.id('c'), typeId: def.typeId, typeVersion: def.version, ref: unique, ...pose, props };
    this.components.push(inst);
    return inst;
  }

  wire(from: WireEnd, to: WireEnd, points: readonly Point[] = []): void {
    this.wires.push({ id: this.id('w'), from, to, points: points.slice(0, 1000).map((p) => ({ x: p.x, y: p.y })) });
  }

  label(name: string, attachedTo: WireEnd, position: Point): void {
    this.labels.push({ id: this.id('l'), name, attachedTo, position });
  }
}

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** Pasa las líneas de una hoja a cables con sus codos y a uniones solo donde hacen falta. */
function buildWires(nodes: ReadonlyMap<string, Node>, out: Builder): void {
  const link = (n: Node): Node[] => [...n.links].flatMap((k) => nodes.get(k) ?? []);
  const plain = (n: Node): boolean => n.terminals.length === 0 && n.labels.length === 0;
  // Fuera los cabos sueltos: no conectan nada.
  const loose = [...nodes].filter(([, n]) => plain(n) && n.links.size < 2);
  for (let item = loose.pop(); item; item = loose.pop()) {
    const [k, n] = item;
    for (const other of n.links) {
      const o = nodes.get(other);
      if (!o?.links.delete(k)) continue;
      if (plain(o) && o.links.size === 1) loose.push([other, o]);
    }
    n.links.clear();
  }

  const isAnchor = (n: Node): boolean => !plain(n) || n.links.size > 2;
  const ends = new Map<Node, { end: WireEnd; bend: Point[] }>();
  const endOf = (n: Node): { end: WireEnd; bend: Point[] } => {
    const known = ends.get(n);
    if (known) return known;
    const exact = n.terminals.find((x) => samePoint(x.at, n.at));
    const [only] = n.terminals;
    let result: { end: WireEnd; bend: Point[] };
    if (exact) result = { end: exact.end, bend: [] };
    else if (only && n.terminals.length === 1 && n.labels.length === 0 && n.links.size === 1) result = { end: only.end, bend: [n.at] };
    else {
      const id = out.id('j');
      out.junctions.push({ id, position: n.at });
      result = { end: { junctionId: id }, bend: [] };
    }
    ends.set(n, result);
    // El resto de pines del punto llega con su propio cable.
    if (!('junctionId' in result.end) && result.bend.length > 0) return result;
    for (const x of n.terminals) if (x.end !== result.end) out.wire(result.end, x.end);
    return result;
  };

  const done = new Set<string>();
  for (const [k, start] of nodes) {
    if (!isAnchor(start)) continue;
    if (start.links.size === 0 && start.terminals.length < 2 && start.labels.length === 0) continue;
    const from = endOf(start);
    for (const name of new Set(start.labels)) out.label(name, from.end, start.at);
    for (const first of link(start)) {
      let previous = start;
      let current = first;
      const bends: Point[] = [];
      while (!isAnchor(current)) {
        bends.push(current.at);
        const next = link(current).find((n) => n !== previous);
        if (!next) break;
        previous = current;
        current = next;
      }
      if (!isAnchor(current)) continue;
      // Cada cable se recorre desde sus dos puntas: solo se guarda una vez.
      const forward = `${k}~${first.key}`;
      if (done.has(forward)) continue;
      done.add(forward).add(`${current.key}~${previous.key}`);
      const to = endOf(current);
      if (current !== start) out.wire(from.end, to.end, [...from.bend, ...bends, ...to.bend]);
    }
  }
}

export function importKicad(files: ReadonlyMap<string, string>, resolve: Resolver): KicadImport {
  const warnings: string[] = [];
  const root = findRoot(files);
  const instances = expandSheets(files, root, warnings);
  const bySheet = new Map(instances.map((i) => [i.path, i]));
  const all = instances.flatMap((i) => i.sheet.symbols);
  const scale = all.some((s) => s.fields[TYPE_FIELD]) ? OWN_MM : KICAD_MM;

  // Nombres globales: símbolos de alimentación, etiquetas globales y pines ocultos de alimentación.
  const isFlag = (s: SheetSymbol): boolean => /PWR_FLAG$/.test(s.lib.id) || s.pins.length === 0;
  const powerName = (s: SheetSymbol): string => s.fields['Value'] || (s.pins[0]?.name ?? '');
  const powerNames = new Set(all.filter((s) => s.lib.power && !isFlag(s)).map(powerName));
  const globals = new Set([...powerNames, ...instances.flatMap((i) => i.sheet.labels.filter((l) => l.kind === 'global').map((l) => l.name))]);
  const groundName = GROUND_NAMES.find((n) => globals.has(n));
  const netName = (name: string): string => (name === groundName ? 'GND' : name === 'GND' || name === '0' ? `${name}_` : name).slice(0, 64) || '?';
  const localName = (prefix: string, name: string, here?: ReadonlySet<string>): string => {
    // Una etiqueta local se une al símbolo de alimentación o etiqueta global de su misma hoja.
    if (here?.has(name)) return netName(name);
    const full = `${prefix}${name}`;
    if (prefix === '' && globals.has(name)) return `${name.slice(0, 58)} (loc)`;
    if (full === 'GND' || full === '0') return groundName ? `${full}_` : 'GND';
    // Muy largo: se conserva el final, que es lo que distingue a las señales de una hoja.
    return full.length <= 64 ? full : `…${full.slice(-63)}`;
  };

  const out = new Builder(resolve);
  const unknown = new Map<string, string[]>();
  const notes = new Map<string, string[]>();
  let buses = 0;
  let lost = 0;
  let bottom = 0;
  let grounds = 0;
  const origins = new Map<string, string>();

  for (const { sheet, path, oldPath, prefix } of instances) {
    buses += sheet.buses;
    lost += sheet.lost;
    const everything: Mm[] = [...sheet.symbols.flatMap((s) => [s.at, ...s.pins.map((p) => p.at)]), ...sheet.wires.flat(), ...sheet.labels.map((l) => l.at)];
    if (everything.length === 0) continue;
    const top = Math.min(...everything.map((p) => p.y));
    const left = Math.min(...everything.map((p) => p.x));
    const shift = { x: -Math.floor(left / scale), y: bottom - Math.floor(top / scale) };
    const place = (p: Mm): Point => ({ x: Math.round(p.x / scale) + shift.x + 0, y: Math.round(p.y / scale) + shift.y + 0 });
    bottom += Math.ceil((Math.max(...everything.map((p) => p.y)) - top) / scale) + SHEET_GAP;

    const nodes = new Map<string, Node>();
    const node = (p: Mm): Node => {
      const k = nodeKey(p);
      let n = nodes.get(k);
      if (!n) {
        n = { key: k, at: place(p), terminals: [], labels: [], links: new Set() };
        nodes.set(k, n);
      }
      return n;
    };

    // 1. Nombres de red.
    const sheetGlobals = new Set([...sheet.symbols.filter((s) => s.lib.power && !isFlag(s)).map(powerName), ...sheet.labels.filter((l) => l.kind === 'global').map((l) => l.name)]);
    const named: { at: Mm; name: string }[] = [
      ...sheet.labels.map((l) => ({ at: l.at, name: l.kind === 'global' ? netName(l.name) : localName(prefix, l.name, l.kind === 'local' ? sheetGlobals : undefined) })),
      ...sheet.sheets.flatMap((s) => {
        // El pin de una hoja solo se une con su etiqueta jerárquica de dentro, no con una local.
        const inner = bySheet.get(`${path}/${s.uuid}`)?.sheet.labels.filter((l) => l.kind === 'hierarchical').map((l) => l.name) ?? [];
        return s.pins.filter((p) => inner.includes(p.name)).map((p) => ({ at: p.at, name: localName(`${prefix}${s.name || s.uuid.slice(0, 4)}/`, p.name) }));
      }),
    ];

    // 2. Piezas.
    for (const s of sheet.symbols) {
      if (isFlag(s)) continue;
      const [first] = s.pins;
      if (s.lib.power && first) {
        const name = powerName(s);
        const ground = name === groundName ? resolve(GROUND) : undefined;
        if (!ground) {
          named.push({ at: first.at, name: netName(name) });
          continue;
        }
        const rotation = ((360 - s.angle) % 360) as ComponentInstance['rotation'];
        const at = place(first.at);
        const inst = out.add(ground, `GND${++grounds}`, {}, { position: at, rotation, flipped: false });
        node(first.at).terminals.push({ end: { componentId: inst.id, pinId: 'G' }, at });
        continue;
      }
      const reference = s.refs.get(path) ?? instances[0]?.sheet.rootRefs.get(`${oldPath}/${s.uuid}`) ?? s.fields['Reference'] ?? 'U1';
      const unitRef = s.lib.units > 1 ? `${reference}${String.fromCodePoint(64 + s.unit)}` : reference;
      const [library = '', symbol = s.lib.id] = s.lib.id.includes(':') ? [s.lib.id.slice(0, s.lib.id.indexOf(':')), s.lib.id.slice(s.lib.id.indexOf(':') + 1)] : [];
      const part: KicadPart = { symbol, library, value: s.fields['Value'] ?? '', description: s.lib.description, pins: s.pins, fields: s.fields };
      const match = matchPart(part, resolve);
      const def = match ? resolve(match.typeId) : undefined;

      if (match && def) {
        // Patillas dibujadas en el mismo punto son una sola: manda la primera, aunque las demás se llamen de otro modo.
        const taken = new Set<string>();
        const targets = s.pins.flatMap((p) => {
          const pinId = match.pins.get(p.number);
          if (pinId === undefined || taken.has(nodeKey(p.at))) return [];
          taken.add(nodeKey(p.at));
          return [{ pinId, at: place(p.at), node: p.at, number: p.number }];
        });
        const inst = out.add(def, unitRef, match.props, fit(def, targets, s));
        for (const target of targets) {
          node(target.node).terminals.push({ end: { componentId: inst.id, pinId: target.pinId }, at: pinPosition(inst, def, target.pinId) as Point });
          origins.set(`${inst.id}:${target.pinId}`, `${reference}.${target.number}`);
        }
        if (def.typeId === 'analog.opamp') {
          // En los dobles y cuádruples la alimentación está en otra unidad: se une por nombre.
          const has = new Set(targets.map((x) => x.pinId));
          for (const pinId of ['V+', 'V-']) if (!has.has(pinId)) out.label(`${reference}.${pinId}`, { componentId: inst.id, pinId }, pinPosition(inst, def, pinId) as Point);
        }
        if (match.note) notes.set(match.note, [...(notes.get(match.note) ?? []), inst.ref]);
        continue;
      }
      // Unidad de alimentación de un integrado: no es una pieza, solo dice a qué red va.
      const supply = s.lib.units > 1 ? supplyOf(part, s.lib.unit(1, s.style).pins) : null;
      if (supply) {
        if (supply === 'opamp') for (const p of s.pins) named.push({ at: p.at, name: `${reference}.${supplyPin(p.name)}` });
        continue;
      }
      // Símbolo virtual (#PWR…) de una biblioteca antigua: su pin de alimentación da nombre a la red.
      if (reference.startsWith('#')) {
        for (const p of s.pins) if (p.type === 'power_in') named.push({ at: p.at, name: netName(p.name) });
        continue;
      }
      const generic = genericPart(s.lib, s.unit, s.style, scale, reference);
      out.register(generic.part);
      const own = out.def(generic.part.typeId) as ComponentDefinition;
      const targets = s.pins.flatMap((p, i) => (generic.pinIds[i] === undefined ? [] : [{ pinId: generic.pinIds[i] as string, at: place(p.at), node: p }]));
      const inst = out.add(own, unitRef, {}, fit(own, targets, s));
      for (const target of targets) {
        node(target.node.at).terminals.push({ end: { componentId: inst.id, pinId: target.pinId }, at: pinPosition(inst, own, target.pinId) as Point });
        origins.set(`${inst.id}:${target.pinId}`, `${reference}.${target.node.number}`);
        // Un pin de alimentación oculto se une por su nombre, sin cable.
        if (target.node.hidden && target.node.type === 'power_in') named.push({ at: target.node.at, name: netName(target.node.name) });
      }
      unknown.set(symbol, [...(unknown.get(symbol) ?? []), inst.ref]);
    }
    for (const n of named) node(n.at).labels.push(n.name);

    // 3. Cables: se cortan donde hay un punto de unión o una etiqueta.
    const cuts = [...sheet.junctions, ...named.map((n) => n.at)];
    for (const [a, b] of sheet.wires) {
      const d = { x: b.x - a.x, y: b.y - a.y };
      const len2 = d.x * d.x + d.y * d.y;
      if (len2 === 0) continue;
      const stops = cuts
        .map((p) => ({ p, v: ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / len2 }))
        .filter(({ p, v }) => v > 0 && v < 1 && Math.hypot(a.x + v * d.x - p.x, a.y + v * d.y - p.y) < 0.001)
        .sort((x, y) => x.v - y.v)
        .map(({ p }) => p);
      let previous = a;
      for (const p of [...stops, b]) {
        const [k0, k1] = [nodeKey(previous), nodeKey(p)];
        if (k0 === k1) continue;
        node(previous).links.add(k1);
        node(p).links.add(k0);
        previous = p;
      }
    }
    buildWires(nodes, out);
  }

  if (out.components.length === 0) throw new KicadError('EMPTY');
  return { name: instances[0]?.sheet.title || root.replace(/\.kicad_sch$/, ''), root: root.replace(/\.kicad_sch$/, ''), circuit: { components: out.components, wires: out.wires, junctions: out.junctions, labels: out.labels }, library: [...out.library.values()], warnings: [...warnings, ...summary()], origins };

  function summary(): string[] {
    const lines: string[] = [];
    const some = (refs: readonly string[]): string => `${refs.slice(0, 4).join(', ')}${refs.length > 4 ? '…' : ''}`;
    if (unknown.size > 0) {
      const names = [...unknown].map(([symbol, refs]) => `${symbol} (${some(refs)})`);
      lines.push(t('{0} piezas no están en el simulador: se ven y conservan sus conexiones, pero no se simulan. {1}', { 0: [...unknown.values()].flat().length, 1: short(names) }));
    }
    if (notes.size > 0) lines.push(t('Revisa estos valores: {0}', { 0: short([...notes].map(([note, refs]) => `${some(refs)}: ${note}`)) }));
    if (lost > 0) lines.push(t('{0} símbolos no traen su dibujo en el archivo y se han omitido.', { 0: lost }));
    if (buses > 0) lines.push(t('Los buses no se importan: dentro de una hoja las señales se unen por su etiqueta, pero las que pasan de una hoja a otra por un bus quedan sin unir.'));
    const rails = [...powerNames].filter((n) => n !== groundName && !/^(GND|VSS)/.test(n));
    if (rails.length > 0) lines.push(t('Para simular, conecta una fuente a cada alimentación: {0}.', { 0: short(rails) }));
    if (!groundName) lines.push(t('El esquema no tiene tierra: añade una para poder simularlo.'));
    return lines;
  }
}

const short = (list: readonly string[]): string => `${list.slice(0, 8).join('; ')}${list.length > 8 ? '…' : ''}`;

/** Mensaje para la persona de por qué no se puede leer el archivo. */
export function kicadErrorText(e: unknown): string {
  if (e instanceof SexprError) return t('El archivo de KiCad está dañado: {0}', { 0: e.message });
  const code = e instanceof KicadError ? e.message : '';
  const known: Readonly<Record<string, string>> = {
    PCB: t('El archivo .kicad_sch contiene una placa, no un esquema.'),
    NOT_PCB: t('No es una placa de KiCad (.kicad_pcb).'),
    EMPTY_PCB: t('La placa está vacía.'),
    BIG_PCB: t('La placa es demasiado grande para guardarla en el proyecto.'),
    NOT_SCH: t('No es un esquema de KiCad 6 o posterior. Si es de KiCad 5 (.sch), ábrelo con una versión actual y guárdalo.'),
    NO_SCH: t('No hay ningún esquema ni placa de KiCad (.kicad_sch o .kicad_pcb).'),
    EMPTY: t('El esquema está vacío.'),
    TOO_MANY_SHEETS: t('El esquema tiene demasiadas hojas.'),
  };
  return known[code] ?? (e instanceof Error ? e.message : String(e));
}
