import type { DebugFunction, DebugInfo, DebugLocation, DebugType, DebugVariableInfo } from '../debug-info.js';
import { elfSections } from './elf.js';

/**
 * Lector de la información de depuración DWARF 4 que escribe avr-gcc 7.3: tabla de líneas,
 * funciones, variables y tipos del sketch. Solo se compila para depurar el sketch (el núcleo y
 * las bibliotecas no llevan información), así que todo lo que hay es suyo.
 */

const enum Tag {
  ArrayType = 0x01,
  EnumerationType = 0x04,
  FormalParameter = 0x05,
  LexicalBlock = 0x0b,
  Member = 0x0d,
  PointerType = 0x0f,
  ReferenceType = 0x10,
  StructureType = 0x13,
  ClassType = 0x02,
  UnionType = 0x17,
  Typedef = 0x16,
  SubrangeType = 0x21,
  BaseType = 0x24,
  ConstType = 0x26,
  Enumerator = 0x28,
  Subprogram = 0x2e,
  Variable = 0x34,
  VolatileType = 0x35,
}

const enum At {
  Location = 0x02,
  Name = 0x03,
  ByteSize = 0x0b,
  StmtList = 0x10,
  LowPc = 0x11,
  HighPc = 0x12,
  ConstValue = 0x1c,
  UpperBound = 0x2f,
  AbstractOrigin = 0x31,
  Count = 0x37,
  DataMemberLocation = 0x38,
  DeclFile = 0x3a,
  DeclLine = 0x3b,
  Declaration = 0x3c,
  Encoding = 0x3e,
  Specification = 0x47,
  Type = 0x49,
  Ranges = 0x55,
}

type Value = number | string | Uint8Array | { readonly secOffset: number } | { readonly highOffset: number };

interface Die {
  readonly offset: number;
  readonly tag: number;
  readonly attrs: Map<number, Value>;
  readonly children: Die[];
}

class Reader {
  pos = 0;
  readonly data: Uint8Array;
  readonly #view: DataView;

  constructor(data: Uint8Array, pos = 0) {
    this.data = data;
    this.#view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.pos = pos;
  }

  u8(): number {
    return this.#view.getUint8(this.pos++);
  }

  i8(): number {
    return this.#view.getInt8(this.pos++);
  }

  u16(): number {
    const v = this.#view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  u32(): number {
    const v = this.#view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  uleb(): number {
    let result = 0;
    let factor = 1;
    for (;;) {
      const b = this.u8();
      result += (b & 0x7f) * factor;
      if ((b & 0x80) === 0) return result;
      factor *= 128;
    }
  }

  sleb(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.u8();
      if (shift < 32) result |= (b & 0x7f) << shift;
      shift += 7;
      if ((b & 0x80) === 0) return shift < 32 && (b & 0x40) !== 0 ? result | (-1 << shift) : result;
    }
  }

  bytes(n: number): Uint8Array {
    const v = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return v;
  }

  string(): string {
    const end = this.data.indexOf(0, this.pos);
    const s = new TextDecoder().decode(this.data.subarray(this.pos, end));
    this.pos = end + 1;
    return s;
  }
}

const EMPTY = new Uint8Array(0);

type Abbrevs = Map<number, { readonly tag: number; readonly children: boolean; readonly attrs: readonly (readonly [number, number])[] }>;

function readAbbrevs(data: Uint8Array, offset: number): Abbrevs {
  const r = new Reader(data, offset);
  const out: Abbrevs = new Map();
  for (;;) {
    const code = r.uleb();
    if (code === 0) return out;
    const tag = r.uleb();
    const children = r.u8() === 1;
    const attrs: [number, number][] = [];
    for (;;) {
      const at = r.uleb();
      const form = r.uleb();
      if (at === 0 && form === 0) break;
      attrs.push([at, form]);
    }
    out.set(code, { tag, children, attrs });
  }
}

function readForm(r: Reader, form: number, at: number, unit: number, str: Uint8Array): Value {
  switch (form) {
    case 0x01:
      return r.u32(); // addr
    case 0x03:
      return r.bytes(r.u16()); // block2
    case 0x04:
      return r.bytes(r.u32()); // block4
    case 0x0a:
      return r.bytes(r.u8()); // block1
    case 0x09:
    case 0x18:
      return r.bytes(r.uleb()); // block, exprloc
    case 0x05:
      return at === At.HighPc ? { highOffset: r.u16() } : r.u16();
    case 0x06:
      return at === At.HighPc ? { highOffset: r.u32() } : r.u32();
    case 0x07: {
      const low = r.u32();
      return low + r.u32() * 2 ** 32;
    }
    case 0x0b:
      return at === At.HighPc ? { highOffset: r.u8() } : r.u8();
    case 0x08:
      return r.string();
    case 0x0c:
      return r.u8();
    case 0x0d:
      return r.sleb();
    case 0x0e:
      return new Reader(str, r.u32()).string();
    case 0x0f:
      return r.uleb();
    case 0x10:
      return r.u32(); // ref_addr
    case 0x11:
      return unit + r.u8();
    case 0x12:
      return unit + r.u16();
    case 0x13:
      return unit + r.u32();
    case 0x14:
      return r.bytes(8);
    case 0x15:
      return unit + r.uleb();
    case 0x17:
      return { secOffset: r.u32() };
    case 0x19:
      return 1; // flag_present
    case 0x20:
      return r.bytes(8); // ref_sig8
    default:
      throw new Error(`Forma DWARF 0x${form.toString(16)} no soportada`);
  }
}

const num = (v: Value | undefined): number | undefined => (typeof v === 'number' ? v : undefined);
const text = (v: Value | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

/** Filas de la tabla de líneas que pertenecen al archivo `file` del sketch. */
function readLines(section: Uint8Array, offset: number, file: string): { lines: [number, number][]; files: Set<number> } {
  const r = new Reader(section, offset);
  const end = r.u32() + r.pos;
  r.u16(); // versión
  const programStart = r.u32() + r.pos;
  const minInst = r.u8();
  // La versión 4 añade el máximo de operaciones por instrucción; avr-as escribe la 2.
  const defaultIsStmt = r.u8() === 1;
  const lineBase = r.i8();
  const lineRange = r.u8();
  const opcodeBase = r.u8();
  const lengths = [0];
  for (let i = 1; i < opcodeBase; i++) lengths.push(r.u8());
  while (r.data[r.pos] !== 0) r.string();
  r.pos++;
  const files = new Set<number>();
  for (let i = 1; r.data[r.pos] !== 0; i++) {
    if (r.string().split('/').pop() === file) files.add(i);
    r.uleb();
    r.uleb();
    r.uleb();
  }
  r.pos = programStart;
  const rows: { address: number; line: number; file: number; stmt: boolean; end: boolean }[] = [];
  let s = { address: 0, line: 1, file: 1, stmt: defaultIsStmt };
  const emit = (isEnd = false) => rows.push({ ...s, end: isEnd });
  while (r.pos < end) {
    const op = r.u8();
    if (op >= opcodeBase) {
      const adj = op - opcodeBase;
      s.address += Math.floor(adj / lineRange) * minInst;
      s.line += lineBase + (adj % lineRange);
      emit();
    } else if (op === 0) {
      const len = r.uleb();
      const next = r.pos + len;
      const ext = r.u8();
      if (ext === 1) {
        emit(true);
        s = { address: 0, line: 1, file: 1, stmt: defaultIsStmt };
      } else if (ext === 2) s.address = r.u32();
      r.pos = next;
    } else if (op === 1) emit();
    else if (op === 2) s.address += r.uleb() * minInst;
    else if (op === 3) s.line += r.sleb();
    else if (op === 4) s.file = r.uleb();
    else if (op === 6) s.stmt = !s.stmt;
    else if (op === 8) s.address += Math.floor((255 - opcodeBase) / lineRange) * minInst;
    else if (op === 9) s.address += r.u16();
    else for (let i = 0; i < (lengths[op] ?? 0); i++) r.uleb();
  }
  const lines: [number, number][] = [];
  let prev: (typeof rows)[number] | null = null;
  rows.forEach((row, i) => {
    const next = rows[i + 1];
    // Una fila sin instrucciones (la siguiente empieza en la misma dirección) no cuenta.
    const empty = next !== undefined && !next.end && next.address === row.address;
    if (row.end) prev = null;
    else if (!empty) {
      if (row.stmt && files.has(row.file) && (prev === null || prev.line !== row.line || prev.file !== row.file)) lines.push([row.address, row.line]);
      prev = row;
    }
  });
  return { lines, files };
}

/** Extrae del ELF la información de depuración del sketch `file`, o null si no la lleva. */
export function readDebugInfo(elf: Uint8Array, file: string): DebugInfo | null {
  const sections = elfSections(elf);
  const get = (name: string) => sections.get(name) ?? EMPTY;
  const info = get('.debug_info');
  if (info.length === 0) return null;
  const str = get('.debug_str');
  const dies = new Map<number, Die>();
  const units: { die: Die; low: number }[] = [];
  const r = new Reader(info);
  while (r.pos < info.length) {
    const unit = r.pos;
    const end = r.u32() + r.pos;
    r.u16(); // versión
    const abbrevs = readAbbrevs(get('.debug_abbrev'), r.u32());
    r.u8(); // tamaño de dirección
    const stack: Die[] = [];
    let root: Die | null = null;
    while (r.pos < end) {
      const offset = r.pos;
      const code = r.uleb();
      if (code === 0) {
        stack.pop();
        if (stack.length === 0) break;
        continue;
      }
      const ab = abbrevs.get(code);
      if (!ab) throw new Error('Información DWARF ilegible');
      const attrs = new Map<number, Value>();
      for (const [at, form] of ab.attrs) attrs.set(at, readForm(r, form, at, unit, str));
      const die: Die = { offset, tag: ab.tag, attrs, children: [] };
      dies.set(offset, die);
      if (root === null) root = die;
      else stack.at(-1)?.children.push(die);
      if (ab.children) stack.push(die);
    }
    if (root) units.push({ die: root, low: num(root.attrs.get(At.LowPc)) ?? 0 });
    r.pos = end;
  }
  return new Extractor(dies, get('.debug_loc'), get('.debug_line'), file).extract(units);
}

class Extractor {
  readonly #dies: ReadonlyMap<number, Die>;
  readonly #loc: Uint8Array;
  readonly #line: Uint8Array;
  readonly #file: string;
  readonly #types: DebugType[] = [];
  readonly #typeIndex = new Map<number, number>();
  #files = new Set<number>();
  #unitLow = 0;

  constructor(dies: ReadonlyMap<number, Die>, loc: Uint8Array, line: Uint8Array, file: string) {
    this.#dies = dies;
    this.#loc = loc;
    this.#line = line;
    this.#file = file;
  }

  extract(units: readonly { readonly die: Die; readonly low: number }[]): DebugInfo {
    const lines: [number, number][] = [];
    const functions: DebugFunction[] = [];
    const globals: DebugVariableInfo[] = [];
    for (const { die, low } of units) {
      const list = die.attrs.get(At.StmtList);
      if (list === undefined || typeof list !== 'object' || !('secOffset' in list)) continue;
      const read = readLines(this.#line, list.secOffset, this.#file);
      lines.push(...read.lines);
      this.#files = read.files;
      this.#unitLow = low;
      for (const child of die.children) {
        if (child.tag === Tag.Subprogram) {
          const fn = this.#function(child);
          if (fn) functions.push(fn);
        } else if (child.tag === Tag.Variable) {
          const v = this.#variable(child);
          if (v && v.locations.length > 0) globals.push(v);
        }
      }
    }
    // Las funciones que el enlazador descartó quedan en la dirección 0: se quitan.
    const live = functions.filter((f) => f.low > 0);
    const inside = (a: number) => live.some((f) => a >= f.low && a < f.high);
    return { lines: lines.filter(([a]) => inside(a)).sort((a, b) => a[0] - b[0]), functions: live, globals, types: this.#types };
  }

  /** Atributo propio o heredado de la declaración a la que completa. */
  #attr(die: Die, at: number): Value | undefined {
    const own = die.attrs.get(at);
    if (own !== undefined) return own;
    const ref = num(die.attrs.get(At.Specification)) ?? num(die.attrs.get(At.AbstractOrigin));
    const target = ref === undefined ? undefined : this.#dies.get(ref);
    return target ? this.#attr(target, at) : undefined;
  }

  #ours(die: Die): boolean {
    return this.#files.has(num(this.#attr(die, At.DeclFile)) ?? -1);
  }

  #range(die: Die): [number, number] | null {
    const low = num(die.attrs.get(At.LowPc));
    const high = die.attrs.get(At.HighPc);
    if (low === undefined || high === undefined) return null;
    if (typeof high === 'number') return [low, high];
    return typeof high === 'object' && 'highOffset' in high ? [low, low + high.highOffset] : null;
  }

  #function(die: Die): DebugFunction | null {
    const range = this.#range(die);
    if (!range || !this.#ours(die)) return null;
    const variables: DebugVariableInfo[] = [];
    const walk = (d: Die, scope: readonly [number, number] | undefined) => {
      for (const c of d.children) {
        if (c.tag === Tag.FormalParameter || c.tag === Tag.Variable) {
          const v = this.#variable(c);
          if (v) variables.push(scope ? { ...v, scope } : v);
        } else if (c.tag === Tag.LexicalBlock) walk(c, this.#range(c) ?? scope);
      }
    };
    walk(die, undefined);
    return { name: text(this.#attr(die, At.Name)) ?? '?', low: range[0], high: range[1], variables };
  }

  #variable(die: Die): DebugVariableInfo | null {
    const name = text(this.#attr(die, At.Name));
    const type = num(this.#attr(die, At.Type));
    if (name === undefined || type === undefined || !this.#ours(die)) return null;
    if (die.attrs.get(At.Declaration) !== undefined && die.attrs.get(At.Location) === undefined) return null;
    return { name, type: this.#type(type), locations: this.#locations(die) };
  }

  #locations(die: Die): DebugLocation[] {
    const loc = die.attrs.get(At.Location);
    if (loc instanceof Uint8Array) return loc.length === 0 ? [] : [{ from: 0, to: 0xffffffff, expr: [...loc] }];
    const constant = num(die.attrs.get(At.ConstValue));
    // Constante que el compilador no guarda en memoria: const4s y stack_value.
    if (constant !== undefined) return [{ from: 0, to: 0xffffffff, expr: [0x0d, constant & 0xff, (constant >> 8) & 0xff, (constant >> 16) & 0xff, (constant >> 24) & 0xff, 0x9f] }];
    if (loc === undefined || typeof loc !== 'object' || !('secOffset' in loc)) return [];
    const r = new Reader(this.#loc, loc.secOffset);
    const out: DebugLocation[] = [];
    let base = this.#unitLow;
    for (;;) {
      const from = r.u32();
      const to = r.u32();
      if (from === 0 && to === 0) return out;
      if (from === 0xffffffff) base = to;
      else out.push({ from: base + from, to: base + to, expr: [...r.bytes(r.u16())] });
    }
  }

  #type(offset: number): number {
    const known = this.#typeIndex.get(offset);
    if (known !== undefined) return known;
    const die = this.#dies.get(offset);
    const inner = num(die?.attrs.get(At.Type));
    if (die && (die.tag === Tag.ConstType || die.tag === Tag.VolatileType) && inner !== undefined) {
      const i = this.#type(inner);
      this.#typeIndex.set(offset, i);
      return i;
    }
    // Se reserva el sitio antes de seguir: un struct puede tener punteros a sí mismo.
    const index = this.#types.length;
    this.#types.push({ kind: 'other', name: '?', size: 0 });
    this.#typeIndex.set(offset, index);
    this.#types[index] = die ? this.#describe(die, inner) : { kind: 'other', name: 'void', size: 0 };
    return index;
  }

  #describe(die: Die, inner: number | undefined): DebugType {
    const name = text(die.attrs.get(At.Name)) ?? '';
    const size = num(die.attrs.get(At.ByteSize)) ?? 0;
    const resolved = (i: number): DebugType => this.#types[i] ?? { kind: 'other', name: '?', size: 0 };
    switch (die.tag) {
      case Tag.BaseType: {
        const kinds: Readonly<Record<number, 'int' | 'uint' | 'bool' | 'char' | 'float'>> = { 2: 'bool', 4: 'float', 5: 'int', 6: 'char', 7: 'uint', 8: 'uint' };
        const kind = kinds[num(die.attrs.get(At.Encoding)) ?? 0];
        return kind ? { kind, name, size } : { kind: 'other', name, size };
      }
      case Tag.Typedef: {
        if (inner === undefined) return { kind: 'other', name, size };
        const base = resolved(this.#type(inner));
        return { ...base, name };
      }
      case Tag.PointerType:
      case Tag.ReferenceType: {
        const to = inner === undefined ? this.#type(-1) : this.#type(inner);
        return { kind: 'pointer', name: `${resolved(to).name}${die.tag === Tag.ReferenceType ? '&' : '*'}`, size: size || 2, to };
      }
      case Tag.ArrayType: {
        const of = inner === undefined ? this.#type(-1) : this.#type(inner);
        const dims = die.children.filter((c) => c.tag === Tag.SubrangeType).map((c) => num(c.attrs.get(At.Count)) ?? (num(c.attrs.get(At.UpperBound)) ?? -1) + 1);
        const count = dims.reduce((a, b) => a * b, 1);
        const element = resolved(of);
        return { kind: 'array', name: `${element.name}${dims.map((d) => `[${d}]`).join('')}`, size: element.size * count, of, count };
      }
      case Tag.EnumerationType:
        return { kind: 'enum', name, size, values: Object.fromEntries(die.children.map((c) => [String(num(c.attrs.get(At.ConstValue)) ?? 0), text(c.attrs.get(At.Name)) ?? ''])) };
      case Tag.StructureType:
      case Tag.ClassType:
      case Tag.UnionType: {
        const fields = die.children.flatMap((c) => {
          const field = text(c.attrs.get(At.Name));
          const type = num(c.attrs.get(At.Type));
          const offset = num(c.attrs.get(At.DataMemberLocation)) ?? (die.tag === Tag.UnionType ? 0 : undefined);
          return c.tag === Tag.Member && field !== undefined && !field.startsWith('_vptr') && type !== undefined && offset !== undefined ? [{ name: field, type: this.#type(type), offset }] : [];
        });
        return { kind: 'struct', name, size, fields };
      }
      default:
        return { kind: 'other', name, size };
    }
  }
}
