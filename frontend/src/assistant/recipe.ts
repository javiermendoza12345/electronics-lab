import { checkPropertyValue, defaultProps, parseEngineering, type ComponentDefinition, type PropertyDef, type PropertyValue } from '@elab/component-sdk';
import { GROUND_NET } from '@elab/netlist';
import { t } from '../app/i18n';
import type { Resolver } from '../stores/circuit/geometry';

/**
 * Receta: la descripción de un circuito que escribe un modelo de lenguaje. Solo dice qué piezas
 * hay y qué terminales están unidos; las posiciones y los cables los calcula la aplicación.
 *
 * Lo que llega es texto ajeno y puede traer cualquier cosa, así que aquí se comprueba todo
 * contra el catálogo antes de tocar el proyecto. Cada problema se explica con lo que hace falta
 * para corregirlo, porque el mismo texto sirve para la persona y para volver a preguntar.
 */

export type RecipeAnalysis = 'op' | 'tran' | 'ac' | 'interactive' | 'digital';
const ANALYSES: readonly RecipeAnalysis[] = ['op', 'tran', 'ac', 'interactive', 'digital'];

export interface RecipePart {
  readonly ref: string;
  readonly def: ComponentDefinition;
  readonly props: Readonly<Record<string, PropertyValue>>;
}

export interface RecipePin {
  readonly ref: string;
  readonly pinId: string;
}

export interface RecipeNet {
  /** Nombre válido como etiqueta de red; '0' es tierra. */
  readonly name: string;
  readonly pins: readonly RecipePin[];
}

export interface RecipeProgram {
  readonly ref: string;
  readonly source: string;
}

/** Receta ya comprobada: todas las piezas, terminales y valores existen. */
export interface Recipe {
  readonly title: string;
  readonly explanation: string;
  readonly analysis: RecipeAnalysis;
  /** Duración del transitorio o de la simulación digital, en segundos. */
  readonly stop?: number;
  readonly parts: readonly RecipePart[];
  readonly nets: readonly RecipeNet[];
  readonly programs: readonly RecipeProgram[];
}

export type RecipeResult =
  | { readonly ok: true; readonly recipe: Recipe }
  /** El modelo dice que no puede hacerlo con las piezas que hay. */
  | { readonly ok: false; readonly refusal: string }
  | { readonly ok: false; readonly problems: readonly string[] };

export const MAX_PARTS = 80;
const MAX_REPLY = 400_000;
const MAX_SOURCE = 100_000;
const REF = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const GROUND_TYPE = 'power.ground';
const GROUND_NAMES = new Set(['0', 'GND', 'GROUND', 'TIERRA', 'MASA']);

type Json = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const shown = (v: unknown): string => (typeof v === 'string' ? v : (JSON.stringify(v) ?? String(v))).slice(0, 60);

/** Tipos que no tienen sentido en una receta: los coloca la persona. */
const NOT_BUILDABLE = new Set(['board.breadboard', 'custom.block-port']);
export const isBuildable = (def: ComponentDefinition): boolean => !NOT_BUILDABLE.has(def.typeId);

/**
 * Primer objeto JSON de la respuesta. Los modelos suelen rodearlo de una frase o de un bloque
 * de código, así que se busca la llave que abre y la que la cierra, sin contar las de dentro
 * de los textos (un sketch está lleno de llaves).
 */
export function extractJson(reply: string): unknown {
  for (let from = reply.indexOf('{'); from !== -1; from = reply.indexOf('{', from + 1)) {
    const end = closingBrace(reply, from);
    if (end === -1) return undefined;
    try {
      return JSON.parse(reply.slice(from, end + 1)) as unknown;
    } catch {
      // No era el JSON: puede ser una llave suelta del texto que lo acompaña.
    }
  }
  return undefined;
}

function closingBrace(s: string, from: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

/** Lee y comprueba la respuesta de un modelo. Junta todos los problemas, no solo el primero. */
export function readRecipe(reply: string, resolve: Resolver, known: readonly ComponentDefinition[]): RecipeResult {
  const problems: string[] = [];
  const raw = reply.length > MAX_REPLY ? undefined : extractJson(reply);
  if (!isObject(raw)) return { ok: false, problems: [t('La respuesta no contiene un objeto JSON completo.')] };
  const refusal = text(raw['cannot'], 1000);
  if (refusal !== '') return { ok: false, refusal };

  const { parts, grounds, rejected } = readParts(raw['parts'], resolve, known, problems);
  const nets = readNets(raw['nets'], { parts, grounds, rejected }, problems);
  const programs = readPrograms(raw['programs'], parts, problems);
  if (problems.length === 0) problems.push(...checkWiring(parts, nets));
  if (problems.length > 0) return { ok: false, problems };

  const stop = quantity(raw['stop'], 's');
  return {
    ok: true,
    recipe: {
      title: text(raw['title'], 200),
      explanation: text(raw['explanation'], 4000),
      analysis: chooseAnalysis(raw['analysis'], parts, programs),
      ...(stop !== null && stop > 0 ? { stop } : {}),
      parts: [...parts.values()],
      nets,
      programs,
    },
  };
}

// ───────────────────────── Piezas ─────────────────────────

type Parts = Map<string, RecipePart>;

interface ReadParts {
  readonly parts: Parts;
  /** Tierras de la lista: no son piezas, se dibuja una junto a cada terminal que la necesita. */
  readonly grounds: Set<string>;
  /** Piezas descartadas con su propio aviso: sus conexiones no se comprueban. */
  readonly rejected: Set<string>;
}

function readParts(raw: unknown, resolve: Resolver, known: readonly ComponentDefinition[], problems: string[]): ReadParts {
  const parts: Parts = new Map();
  const grounds = new Set<string>();
  const rejected = new Set<string>();
  const list = Array.isArray(raw) ? (raw as unknown[]) : [];
  if (list.length === 0) problems.push(t('Falta la lista de piezas «parts».'));
  if (list.length > MAX_PARTS) {
    problems.push(t('Hay {0} piezas y el máximo es {1}.', { 0: list.length, 1: MAX_PARTS }));
    return { parts, grounds, rejected };
  }
  const seen = new Set<string>();
  for (const item of list) {
    const ref = isObject(item) ? text(item['ref'], 40) : '';
    if (!isObject(item) || !REF.test(ref)) {
      problems.push(t('La referencia «{0}» no es válida: empieza por una letra y usa solo letras, números y guion bajo.', { 0: isObject(item) ? shown(item['ref']) : shown(item) }));
      continue;
    }
    if (seen.has(ref.toUpperCase())) {
      problems.push(t('La referencia {0} está repetida.', { 0: ref }));
      continue;
    }
    seen.add(ref.toUpperCase());
    const typeId = text(item['type'], 100);
    if (typeId === GROUND_TYPE) {
      grounds.add(ref);
      continue;
    }
    const def = resolve(typeId);
    if (!def || !isBuildable(def)) {
      rejected.add(ref);
      problems.push(unknownType(ref, typeId, known));
      continue;
    }
    parts.set(ref, { ref, def, props: readProps(ref, def, item['props'], problems) });
  }
  return { parts, grounds, rejected };
}

function unknownType(ref: string, typeId: string, known: readonly ComponentDefinition[]): string {
  const near = nearestTypes(typeId, known);
  return near.length === 0
    ? t('{0}: el tipo «{1}» no existe en el catálogo.', { 0: ref, 1: typeId })
    : t('{0}: el tipo «{1}» no existe en el catálogo. Los más parecidos son {2}.', { 0: ref, 1: typeId, 2: near.join(', ') });
}

const words = (s: string): string[] =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1);

/** Hasta tres tipos que comparten palabras con el que no existe. */
function nearestTypes(typeId: string, known: readonly ComponentDefinition[]): string[] {
  const wanted = words(typeId);
  const like = (a: string, b: string): boolean => a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
  return known
    .filter(isBuildable)
    .map((def) => {
      const own = words(`${def.typeId.slice(def.typeId.indexOf('.') + 1)} ${def.name}`);
      return { id: def.typeId, score: wanted.filter((w) => own.some((o) => like(o, w))).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.id);
}

function readProps(ref: string, def: ComponentDefinition, raw: unknown, problems: string[]): Record<string, PropertyValue> {
  const props = defaultProps(def);
  if (raw === undefined || raw === null) return props;
  if (!isObject(raw)) {
    problems.push(t('{0}: «props» debe ser un objeto con los valores de la pieza.', { 0: ref }));
    return props;
  }
  for (const [key, value] of Object.entries(raw)) {
    const prop = def.properties.find((p) => p.key === key);
    if (!prop) {
      const valid = def.properties.map((p) => p.key).join(', ');
      problems.push(
        valid === ''
          ? t('{0}: la pieza {1} no tiene propiedades, sobra «{2}».', { 0: ref, 1: def.typeId, 2: key })
          : t('{0}: la pieza {1} no tiene la propiedad «{2}». Tiene {3}.', { 0: ref, 1: def.typeId, 2: key, 3: valid }),
      );
      continue;
    }
    const read = readValue(prop, value);
    const error = read === null ? t('valor no válido') : checkPropertyValue(prop, read);
    if (read === null || error !== null) problems.push(t('{0}: «{1}» = {2}: {3}.', { 0: ref, 1: key, 2: shown(value), 3: error ?? '' }));
    else props[key] = read;
  }
  return props;
}

/** Acepta «4k7» o «100 nF» donde va un número, y un número donde va una opción («0» o «1»). */
function readValue(prop: PropertyDef, value: unknown): PropertyValue | null {
  switch (prop.type) {
    case 'number':
      return quantity(value, prop.unit);
    case 'enum': {
      const s = String(value).trim();
      return prop.options.find((o) => o.toLowerCase() === s.toLowerCase()) ?? s;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      return value === 'true' ? true : value === 'false' ? false : null;
    case 'string':
      return typeof value === 'string' ? value : null;
  }
}

function quantity(value: unknown, unit?: string): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const s = value.trim().replace(/\u2126/g, 'Ω').replace(/(ohms?|ohmios?)$/i, 'Ω');
  return parseEngineering(s, unit === undefined || unit === '' ? undefined : unit);
}

// ───────────────────────── Conexiones ─────────────────────────

function readNets(raw: unknown, { parts, grounds, rejected }: ReadParts, problems: string[]): RecipeNet[] {
  const list = Array.isArray(raw) ? (raw as unknown[]) : [];
  if (list.length === 0) problems.push(t('Falta la lista de conexiones «nets».'));
  const nets: { name: string; pins: RecipePin[] }[] = [];
  const ground: RecipePin[] = [];
  const owner = new Map<string, string>();
  const names = new Set<string>();
  list.forEach((item, i) => {
    const given = isObject(item) ? text(item['name'], 64) : '';
    const title = given === '' ? `#${i + 1}` : given;
    const rawPins = isObject(item) && Array.isArray(item['pins']) ? (item['pins'] as unknown[]) : [];
    const pins: RecipePin[] = [];
    let grounded = GROUND_NAMES.has(given.toUpperCase());
    for (const p of rawPins) {
      const s = text(p, 80);
      const ref = s.split('.')[0] ?? '';
      if (grounds.has(ref)) {
        grounded = true;
        continue;
      }
      if (rejected.has(ref)) continue;
      const pin = readPin(s, title, parts, problems);
      if (!pin) continue;
      if (parts.get(ref)?.def.pins.some((d) => d.id === pin.pinId && d.ground === true)) grounded = true;
      const id = `${pin.ref}.${pin.pinId}`;
      const before = owner.get(id);
      if (before === undefined) {
        owner.set(id, title);
        pins.push(pin);
      } else if (before !== title) {
        problems.push(t('El terminal {0} está en dos conexiones, «{1}» y «{2}». Si están unidas, haz una sola.', { 0: id, 1: before, 2: title }));
      }
    }
    if (grounded) ground.push(...pins);
    else if (pins.length === 1 && rawPins.length === 1) problems.push(t('La conexión «{0}» solo tiene el terminal {1}: une al menos dos.', { 0: title, 1: `${pins[0]?.ref ?? ''}.${pins[0]?.pinId ?? ''}` }));
    else if (pins.length > 1) nets.push({ name: netName(given, i, names), pins });
  });
  return ground.length > 0 ? [...nets, { name: GROUND_NET, pins: ground }] : nets;
}

/** Nombre único que también sirve como etiqueta de red. */
function netName(given: string, index: number, used: Set<string>): string {
  const base = given.replace(/\+/g, 'P').replace(/[^A-Za-z0-9_]+/g, '_').slice(0, 24) || `NET${index + 1}`;
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
  used.add(name);
  return name;
}

function readPin(s: string, net: string, parts: Parts, problems: string[]): RecipePin | null {
  const dot = s.indexOf('.');
  const ref = dot === -1 ? s : s.slice(0, dot);
  const wanted = dot === -1 ? '' : s.slice(dot + 1).trim();
  const part = parts.get(ref);
  if (!part) {
    problems.push(t('Conexión «{0}»: «{1}» no es un terminal de ninguna pieza de la lista.', { 0: net, 1: s }));
    return null;
  }
  const pin = findPin(part.def, wanted);
  if (pin === undefined) {
    problems.push(t('Conexión «{0}»: {1} ({2}) no tiene el terminal «{3}». Tiene {4}.', { 0: net, 1: ref, 2: part.def.typeId, 3: wanted, 4: part.def.pins.map((p) => p.id).join(', ') }));
    return null;
  }
  return { ref, pinId: pin };
}

/** El terminal por su identificador o, si no hay duda, por su nombre («Ánodo»). */
function findPin(def: ComponentDefinition, wanted: string): string | undefined {
  const exact = def.pins.find((p) => p.id === wanted);
  if (exact) return exact.id;
  const w = wanted.toLowerCase().replace(/[−–]/g, '-');
  const same = def.pins.filter((p) => p.id.toLowerCase() === w || p.label.toLowerCase().replace('−', '-') === w);
  return same.length === 1 ? same[0]?.id : undefined;
}

// ───────────────────────── Programas ─────────────────────────

const isBoard = (def: ComponentDefinition): boolean => def.models.avr?.kind === 'mcu';

function readPrograms(raw: unknown, parts: Parts, problems: string[]): RecipeProgram[] {
  if (raw === undefined || raw === null) return [];
  const programs: RecipeProgram[] = [];
  for (const item of Array.isArray(raw) ? (raw as unknown[]) : [raw]) {
    const ref = isObject(item) ? text(item['board'], 40) : '';
    const source = isObject(item) && typeof item['source'] === 'string' ? item['source'] : '';
    const part = parts.get(ref);
    if (!part || !isBoard(part.def)) problems.push(t('Hay un programa para «{0}», que no es una placa de la lista.', { 0: ref }));
    else if (source.trim() === '' || source.length > MAX_SOURCE) problems.push(t('El programa de {0} está vacío o es demasiado largo.', { 0: ref }));
    else if (programs.some((p) => p.ref === ref)) problems.push(t('{0} tiene más de un programa.', { 0: ref }));
    else programs.push({ ref, source });
  }
  return programs;
}

// ───────────────────────── Comprobación eléctrica básica ─────────────────────────

const isLogic = (def: ComponentDefinition): boolean => def.models.digital !== undefined && def.models.ngspice === undefined && def.models.mna === undefined;

/** Errores que impedirían simular o que son un cortocircuito evidente. */
function checkWiring(parts: Parts, nets: readonly RecipeNet[]): string[] {
  const problems: string[] = [];
  const netOf = new Map(nets.flatMap((n) => n.pins.map((p) => [`${p.ref}.${p.pinId}`, n.name] as const)));
  const all = [...parts.values()];
  const logic = all.filter((p) => isLogic(p.def));
  if (logic.length > 0 && logic.length < all.length) {
    const other = all.find((p) => !isLogic(p.def));
    problems.push(t('Las piezas lógicas ({0}) no se pueden mezclar con las analógicas ({1}): usa solo piezas «logic.».', { 0: logic[0]?.ref ?? '', 1: other?.ref ?? '' }));
  }
  const hasGround = nets.some((n) => n.name === GROUND_NET) || all.some((p) => p.def.pins.some((pin) => pin.ground === true && netOf.has(`${p.ref}.${pin.id}`)));
  if (logic.length === 0 && all.length > 0 && !hasGround) problems.push(t('Falta la tierra: añade una conexión llamada GND con el negativo de la alimentación.'));
  for (const p of all) {
    const connected = p.def.pins.filter((pin) => netOf.has(`${p.ref}.${pin.id}`));
    if (connected.length === 0) {
      problems.push(t('{0} no está conectada a nada.', { 0: p.ref }));
      continue;
    }
    const plus = netOf.get(`${p.ref}.+`);
    if (p.def.typeId.startsWith('power.') && plus !== undefined && plus === netOf.get(`${p.ref}.-`)) problems.push(t('{0} está en cortocircuito: sus dos terminales van a la misma conexión.', { 0: p.ref }));
  }
  return problems;
}

/** El análisis pedido, salvo que las piezas solo admitan otro. */
function chooseAnalysis(raw: unknown, parts: Parts, programs: readonly RecipeProgram[]): RecipeAnalysis {
  const defs = [...parts.values()].map((p) => p.def);
  if (defs.some(isLogic)) return 'digital';
  if (programs.length > 0 || defs.some(isBoard)) return 'interactive';
  const asked = ANALYSES.find((a) => a === raw);
  return asked === undefined || asked === 'digital' ? 'op' : asked;
}
