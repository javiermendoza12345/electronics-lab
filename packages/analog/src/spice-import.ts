/**
 * Lectura de bibliotecas SPICE de fabricante (.lib, .mod, .sub, .cir): extrae cada
 * `.subckt` y cada `.model` de diodo, transistor o JFET como una pieza que se puede
 * colocar, con todo lo que necesita (modelos y subcircuitos auxiliares que usa).
 *
 * Los archivos de fabricante suelen estar escritos para PSpice o LTspice. Se limpian las
 * construcciones que ngspice no acepta: parámetros informativos de los `.model` (`mfg`,
 * `Iave`, `Vpk`…), comentarios en línea y directivas de control. Lo que no se puede
 * aprovechar se avisa, nunca se descarta en silencio.
 */

export type ImportedKind = 'subckt' | 'D' | 'NPN' | 'PNP' | 'NMOS' | 'PMOS' | 'VDMOS' | 'NJF' | 'PJF';

export interface ImportedParam {
  readonly key: string;
  readonly default: number;
}

export interface ImportedModel {
  /** Nombre en la biblioteca (`LM741`, `1N4148`). */
  readonly name: string;
  readonly kind: ImportedKind;
  /** Subcircuito al que se llama, con sus puertos en orden. */
  readonly subckt: string;
  readonly ports: readonly string[];
  /** Parámetros numéricos del `.subckt` (`params:`), con su valor por defecto. */
  readonly params: readonly ImportedParam[];
  /** Texto SPICE completo: el `.subckt` y sus dependencias. */
  readonly text: string;
  /** Comentario que lo describe en el archivo, si lo hay. */
  readonly description: string;
  readonly warnings: readonly string[];
}

export interface SpiceLibrary {
  readonly models: readonly ImportedModel[];
  /** Avisos que no son de una pieza concreta (directivas ignoradas…). */
  readonly warnings: readonly string[];
}

/** Puertos de las piezas creadas a partir de un `.model`, y la línea que lo instancia. */
export const PRIMITIVE_PORTS: Readonly<Record<Exclude<ImportedKind, 'subckt'>, readonly string[]>> = {
  D: ['A', 'K'],
  NPN: ['C', 'B', 'E'],
  PNP: ['C', 'B', 'E'],
  NMOS: ['D', 'G', 'S'],
  PMOS: ['D', 'G', 'S'],
  VDMOS: ['D', 'G', 'S'],
  NJF: ['D', 'G', 'S'],
  PJF: ['D', 'G', 'S'],
};

const PRIMITIVE_LINE: Readonly<Record<Exclude<ImportedKind, 'subckt'>, (model: string) => string>> = {
  D: (m) => `D1 A K ${m}`,
  NPN: (m) => `Q1 C B E ${m}`,
  PNP: (m) => `Q1 C B E ${m}`,
  NMOS: (m) => `M1 D G S S ${m}`,
  PMOS: (m) => `M1 D G S S ${m}`,
  VDMOS: (m) => `M1 D G S ${m}`,
  NJF: (m) => `J1 D G S ${m}`,
  PJF: (m) => `J1 D G S ${m}`,
};

/** Parámetros de `.model` que solo informan (PSpice/LTspice) y ngspice rechaza. */
const INFO_PARAMS = new Set(['mfg', 'type', 'iave', 'vpk', 'vceo', 'icrating', 'ipk', 'iavg', 'vbrk', 'vdsmax', 'idmax']);

/** Directivas que pueden ir dentro de una pieza; el resto se ignora con un aviso. */
const KEPT_DIRECTIVES = new Set(['.model', '.subckt', '.ends', '.param', '.func']);

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?:meg|mil|[tgkmunpf])?[a-z]*$/i;

interface Line {
  readonly text: string;
  /** Comentarios `*` inmediatamente anteriores (descripción de la pieza). */
  readonly comment: string;
}

/** Une las líneas de continuación (`+`), quita comentarios y espacios sobrantes. */
function logicalLines(source: string): Line[] {
  const out: Line[] = [];
  let comment: string[] = [];
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('*')) {
      const c = trimmed.replace(/^\*+\s*/, '').trim();
      if (c) comment.push(c);
      continue;
    }
    // Comentarios en línea: `;` (PSpice) y ` $ ` (ngspice/HSPICE).
    const text = trimmed.replace(/\s;.*$|^;.*$/, '').replace(/\s\$\s.*$/, '').trim();
    if (text === '') {
      if (raw.trim() === '') comment = [];
      continue;
    }
    if (text.startsWith('+')) {
      const last = out.pop();
      if (last) out.push({ ...last, text: `${last.text} ${text.slice(1).trim()}` });
      continue;
    }
    out.push({ text: text.replace(/\s+/g, ' '), comment: (comment[0] ?? '').slice(0, 200) });
    comment = [];
  }
  return out;
}

const directive = (text: string): string => (text.startsWith('.') ? (text.split(' ')[0] ?? '').toLowerCase() : '');

/** Quita de un `.model` los parámetros que ngspice no admite. Devuelve la línea y los quitados. */
export function cleanModelLine(text: string): { readonly text: string; readonly removed: readonly string[] } {
  const m = /^\.model\s+(\S+)\s+([A-Za-z]+)\s*(?:\((.*)\)|(.*))$/i.exec(text);
  if (!m) return { text, removed: [] };
  const [, name, type, inParens, bare] = m;
  const body = (inParens ?? bare ?? '').replace(/\s*=\s*/g, '=');
  const removed: string[] = [];
  const kept = body
    .split(/[\s,]+/)
    .filter((tok) => tok !== '')
    .filter((tok) => {
      const eq = tok.indexOf('=');
      if (eq < 0) return true;
      const key = tok.slice(0, eq).toLowerCase();
      const value = tok.slice(eq + 1);
      const ok = !INFO_PARAMS.has(key) && (NUMBER.test(value) || /^[{'"]/.test(value));
      if (!ok) removed.push(tok.slice(0, eq));
      return ok;
    });
  return { text: `.model ${name} ${type}(${kept.join(' ')})`, removed };
}

/**
 * Fuentes controladas con POLY (E, F, G, H), muy comunes en los macromodelos de
 * fabricante. ngspice solo las admite con XSPICE, que esta versión no incluye, así que se
 * reescriben como fuentes B con el mismo polinomio de SPICE2: p0 + Σ pi·xi + términos
 * cuadráticos x1², x1·x2… y así sucesivamente, en ese orden.
 * Devuelve null si la línea no es una fuente POLY.
 */
export function convertPoly(line: string): string | null {
  const kind = line[0]?.toUpperCase();
  if (!kind || !'EFGH'.includes(kind) || !/\spoly\s*\(/i.test(line)) return null;
  const tokens = line.replace(/[(),]/g, ' ').trim().split(/\s+/);
  const [name = '', np = '', nn = '', keyword = '', countText = ''] = tokens;
  const n = Number.parseInt(countText, 10);
  if (keyword.toLowerCase() !== 'poly' || !(n >= 1 && n <= 8)) return null;
  const byVoltage = kind === 'E' || kind === 'G';
  const controlCount = byVoltage ? 2 * n : n;
  const controls = tokens.slice(5, 5 + controlCount);
  const coefficients = tokens.slice(5 + controlCount).map(parseSpiceNumber);
  if (controls.length < controlCount || coefficients.length === 0 || coefficients.some((c) => !Number.isFinite(c))) return null;
  const x = Array.from({ length: n }, (_, i) => {
    if (!byVoltage) return `i(${controls[i]})`;
    const a = controls[2 * i] ?? '0';
    const b = controls[2 * i + 1] ?? '0';
    return b === '0' ? `v(${a})` : a === '0' ? `(-v(${b}))` : `v(${a},${b})`;
  });
  const terms: string[] = [];
  coefficients.forEach((c, k) => {
    if (c === 0) return;
    const vars = polyTerm(k, n).map((i) => x[i]);
    terms.push([String(c), ...vars].join('*'));
  });
  const expr = terms.length > 0 ? terms.join('+').replace(/\+-/g, '-') : '0';
  return `B${name} ${np} ${nn} ${kind === 'E' || kind === 'H' ? 'V' : 'I'}=${expr}`;
}

/** Variables (índices) del término k de un polinomio SPICE de n variables. */
function polyTerm(k: number, n: number): number[] {
  if (k === 0) return [];
  let index = 1;
  for (let degree = 1; degree <= 6; degree++) {
    const combos: number[][] = [];
    const build = (start: number, acc: number[]): void => {
      if (acc.length === degree) {
        combos.push(acc);
        return;
      }
      for (let i = start; i < n; i++) build(i, [...acc, i]);
    };
    build(0, []);
    if (k < index + combos.length) return combos[k - index] ?? [];
    index += combos.length;
  }
  return [];
}

interface Subckt {
  readonly name: string;
  readonly ports: string[];
  readonly params: ImportedParam[];
  readonly lines: string[];
  readonly comment: string;
}

interface Model {
  readonly name: string;
  readonly type: string;
  readonly text: string;
  readonly comment: string;
}

function parseSubcktHeader(text: string): { name: string; ports: string[]; params: ImportedParam[] } {
  const [head, paramText = ''] = text.split(/\s+params:\s*/i);
  const tokens = (head ?? '').split(' ').slice(1);
  const name = tokens[0] ?? '';
  // Puertos: todo lo que no es `clave=valor` (algunas bibliotecas omiten «params:»).
  const ports = tokens.slice(1).filter((t) => !t.includes('='));
  const assignments = [...tokens.slice(1).filter((t) => t.includes('=')), ...paramText.replace(/\s*=\s*/g, '=').split(' ')];
  const params: ImportedParam[] = [];
  for (const a of assignments) {
    const [k, v] = a.split('=');
    const value = v === undefined ? Number.NaN : parseSpiceNumber(v);
    if (k && /^[A-Za-z_]\w{0,31}$/.test(k) && Number.isFinite(value)) params.push({ key: k, default: value });
  }
  return { name, ports, params };
}

const SUFFIX: Readonly<Record<string, number>> = { t: 1e12, g: 1e9, meg: 1e6, k: 1e3, m: 1e-3, mil: 25.4e-6, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };

/** Número SPICE: `4.7k`, `1meg`, `10uF` (la unidad final se ignora). NaN si no es un número. */
export function parseSpiceNumber(text: string): number {
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(meg|mil|[tgkmunpf])?[a-z]*$/i.exec(text.trim().replace(/[{}]/g, ''));
  if (!m) return Number.NaN;
  return Number(m[1]) * (m[2] ? (SUFFIX[m[2].toLowerCase()] ?? 1) : 1);
}

/** Lee una biblioteca SPICE completa. */
export function parseSpiceLibrary(source: string): SpiceLibrary {
  const warnings: string[] = [];
  const subckts: Subckt[] = [];
  const models: Model[] = [];
  const globals: string[] = [];
  const ignored = new Set<string>();
  const polyCount = new Set<string>();
  let stack: Subckt[] = [];
  let inControl = false;

  for (const line of logicalLines(source)) {
    const d = directive(line.text);
    if (d === '.control') inControl = true;
    if (inControl) {
      if (d === '.endc') inControl = false;
      ignored.add('.control');
      continue;
    }
    const current = stack[stack.length - 1];
    if (d === '.subckt') {
      const { name, ports, params } = parseSubcktHeader(line.text);
      const sub: Subckt = { name, ports, params, lines: [line.text], comment: line.comment };
      if (current) current.lines.push(line.text);
      stack.push(sub);
      continue;
    }
    if (d === '.ends') {
      const done = stack.pop();
      if (!done) continue;
      done.lines.push(`.ends ${done.name}`);
      const parent = stack[stack.length - 1];
      if (parent) parent.lines.push(`.ends ${done.name}`);
      else subckts.push(done);
      continue;
    }
    if (d === '.model') {
      const clean = cleanModelLine(line.text);
      const name = line.text.split(' ')[1] ?? '';
      if (clean.removed.length > 0) warnings.push(`${name}: se quitaron parámetros que ngspice no usa (${clean.removed.join(', ')}).`);
      if (current) current.lines.push(clean.text);
      else models.push({ name, type: (/^\.model\s+\S+\s+([A-Za-z]+)/i.exec(clean.text)?.[1] ?? '').toUpperCase(), text: clean.text, comment: line.comment });
      continue;
    }
    if (d !== '' && !KEPT_DIRECTIVES.has(d)) {
      ignored.add(d);
      continue;
    }
    const poly = d === '' ? convertPoly(line.text) : null;
    if (poly && current) polyCount.add(current.name);
    if (current) current.lines.push(poly ?? line.text);
    else if (d === '.param' || d === '.func') globals.push(line.text);
    // Los elementos sueltos fuera de un .subckt (un circuito de ejemplo) no son piezas.
  }
  for (const name of polyCount) warnings.push(`${name}: sus fuentes POLY se convirtieron en fuentes B equivalentes.`);
  for (const open of stack) warnings.push(`${open.name}: falta su .ends; se descartó.`);
  stack = [];
  if (ignored.size > 0) warnings.push(`Se ignoraron las directivas ${[...ignored].sort((a, b) => a.localeCompare(b)).join(', ')}: no pueden ir dentro de una pieza.`);

  const lower = (s: string): string => s.toLowerCase();
  const modelByName = new Map(models.map((m) => [lower(m.name), m]));
  const subByName = new Map(subckts.map((s) => [lower(s.name), s]));

  /** Modelos y subcircuitos de nivel superior que usa un texto (y los que usan estos). */
  const dependencies = (root: Subckt): string[] => {
    const seenSubs = new Set([lower(root.name)]);
    const seenModels = new Set<string>();
    const out: string[] = [];
    const queue = [root.lines];
    while (queue.length > 0) {
      const lines = queue.shift() ?? [];
      for (const l of lines) {
        if (l.startsWith('.')) continue;
        for (const tok of l.split(/[\s(),=]+/).map(lower)) {
          const sub = subByName.get(tok);
          if (sub && !seenSubs.has(tok)) {
            seenSubs.add(tok);
            out.push(...sub.lines);
            queue.push(sub.lines);
          }
          const model = modelByName.get(tok);
          if (model && !seenModels.has(tok)) {
            seenModels.add(tok);
            out.push(model.text);
          }
        }
      }
    }
    return out;
  };

  const result: ImportedModel[] = [];
  for (const sub of subckts) {
    if (sub.ports.length === 0) {
      warnings.push(`${sub.name}: no tiene puertos; se descartó.`);
      continue;
    }
    result.push({
      name: sub.name,
      kind: 'subckt',
      subckt: sub.name,
      ports: sub.ports,
      params: sub.params,
      text: [...globals, ...sub.lines, ...dependencies(sub)].join('\n'),
      description: sub.comment,
      warnings: [],
    });
  }
  for (const model of models) {
    const kind = (model.type === 'PMF' ? 'PJF' : model.type) as ImportedKind;
    const ports = kind === 'subckt' ? undefined : PRIMITIVE_PORTS[kind as Exclude<ImportedKind, 'subckt'>];
    if (!ports) continue; // modelos auxiliares (R, C, SW…): solo sirven de dependencia
    const subckt = `${model.name}_pieza`;
    const line = PRIMITIVE_LINE[kind as Exclude<ImportedKind, 'subckt'>](model.name);
    result.push({
      name: model.name,
      kind,
      subckt,
      ports,
      params: [],
      text: [`.subckt ${subckt} ${ports.join(' ')}`, line, `.ends ${subckt}`, model.text].join('\n'),
      description: model.comment,
      warnings: [],
    });
  }
  // Los avisos de limpieza de cada modelo se asignan a las piezas que lo contienen.
  const withWarnings = result.map((m) => {
    const own = warnings.filter((w) => {
      const name = w.split(':')[0] ?? '';
      return name !== '' && new RegExp(`(^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s(]`, 'i').test(m.text);
    });
    return own.length > 0 ? { ...m, warnings: own } : m;
  });
  if (withWarnings.length === 0) warnings.push('No se encontró ningún .subckt ni .model de diodo, transistor o JFET.');
  return { models: withWarnings, warnings: warnings.filter((w) => !withWarnings.some((m) => m.warnings.includes(w))) };
}
