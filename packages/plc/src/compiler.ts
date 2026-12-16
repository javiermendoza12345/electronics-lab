import type { BinaryOp, Declaration, Expr, FbArg, ProgramAst, Stmt, Target } from './ast.js';
import { PlcCompileError, fail, type PlcDiagnostic, type SourcePos } from './diagnostics.js';
import { FB_TYPES, fieldIndex, type FbType } from './fb.js';
import { Fn, MEMORY, Op, type CompiledProgram, type FbInstance, type PlcVariable } from './ir.js';
import { parseProgram } from './parser.js';
import { isElementary, isNumeric, parseAddress, type ElementaryType, type IoAddress } from './types.js';

type Symbol =
  | { readonly kind: 'var'; readonly name: string; readonly type: ElementaryType; readonly slot: number; readonly address: IoAddress | null }
  | { readonly kind: 'fb'; readonly name: string; readonly fb: FbType; readonly index: number; readonly base: number };

const INT_RANGE = { min: -32_768, max: 32_767 };
const DINT_RANGE = { min: -2_147_483_648, max: 2_147_483_647 };

/** Compila un programa de Texto Estructurado. Lanza PlcCompileError con línea y columna. */
export function compileSt(source: string): CompiledProgram {
  return compileAst(parseProgram(source));
}

/** Compila el árbol sintáctico (de ST, o generado desde Ladder o FBD) a la representación intermedia. */
export function compileAst(ast: ProgramAst): CompiledProgram {
  return new Compiler().compile(ast);
}

/** Slot de memoria de una dirección de E/S. */
export function addressSlot(a: IoAddress): number {
  if (a.size === 'X') return (a.area === 'I' ? MEMORY.inputBits : MEMORY.outputBits) + a.index;
  return (a.area === 'I' ? MEMORY.inputWords : MEMORY.outputWords) + a.index;
}

const ARITHMETIC = new Set<BinaryOp>(['+', '-', '*', '/', 'MOD']);
const COMPARISON = new Set<BinaryOp>(['=', '<>', '<', '<=', '>', '>=']);
const BIN_OP: Readonly<Record<BinaryOp, Op>> = {
  OR: Op.Or,
  XOR: Op.Xor,
  AND: Op.And,
  '=': Op.Eq,
  '<>': Op.Ne,
  '<': Op.Lt,
  '<=': Op.Le,
  '>': Op.Gt,
  '>=': Op.Ge,
  '+': Op.Add,
  '-': Op.Sub,
  '*': Op.Mul,
  '/': Op.IDiv,
  MOD: Op.Mod,
};

/** ¿Se puede guardar un valor de tipo `from` en una variable de tipo `to` sin perder nada? */
export function assignable(to: ElementaryType, from: ElementaryType): boolean {
  if (to === from) return true;
  if (to === 'DINT') return from === 'INT';
  if (to === 'REAL') return from === 'INT' || from === 'DINT';
  return false;
}

class Compiler {
  readonly #ops: number[] = [];
  readonly #args: number[] = [];
  readonly #lines: number[] = [];
  readonly #symbols = new Map<string, Symbol>();
  readonly #instances: FbInstance[] = [];
  readonly #initial = new Map<number, number>();
  readonly #inputsUsed = new Set<string>();
  readonly #outputsUsed = new Set<string>();
  /** Saltos pendientes de cada bucle abierto (EXIT) y del final del programa (RETURN). */
  readonly #exits: number[][] = [];
  readonly #returns: number[] = [];
  #next: number = MEMORY.user;
  #line = 0;

  compile(ast: ProgramAst): CompiledProgram {
    const errors: PlcDiagnostic[] = [];
    for (const d of ast.declarations) {
      try {
        this.#declare(d);
      } catch (e) {
        if (!(e instanceof PlcCompileError)) throw e;
        errors.push(...e.diagnostics);
      }
    }
    for (const s of ast.body) {
      try {
        this.#stmt(s);
      } catch (e) {
        if (!(e instanceof PlcCompileError)) throw e;
        errors.push(...e.diagnostics);
      }
    }
    if (errors.length > 0) throw new PlcCompileError(errors);
    for (const j of this.#returns) this.#patch(j);
    this.#emit(Op.Halt);

    const initial = new Float64Array(this.#next);
    for (const [slot, v] of this.#initial) initial[slot] = v;
    const variables: PlcVariable[] = [];
    for (const s of this.#symbols.values()) {
      if (s.kind === 'var') variables.push({ name: s.name, type: s.type, slot: s.slot, address: s.address?.text ?? null });
    }
    return {
      name: ast.name,
      ops: Uint8Array.from(this.#ops),
      args: Float64Array.from(this.#args),
      lines: Uint32Array.from(this.#lines),
      memorySize: this.#next,
      initial,
      instances: this.#instances,
      variables,
      inputsUsed: [...this.#inputsUsed].sort((a, b) => a.localeCompare(b)),
      outputsUsed: [...this.#outputsUsed].sort((a, b) => a.localeCompare(b)),
    };
  }

  // ---- Declaraciones ----

  #declare(d: Declaration): void {
    const key = d.name.toUpperCase();
    if (this.#symbols.has(key)) fail(`«${d.name}» ya está declarada.`, d.pos);
    if (FB_TYPES.has(key) || isElementary(key)) fail(`«${d.name}» es un nombre reservado.`, d.pos);
    const fb = FB_TYPES.get(d.type);
    if (fb) {
      if (d.at) fail(`Una instancia de ${d.type} no puede llevar dirección «AT».`, d.pos);
      if (d.init) fail(`Una instancia de ${d.type} no admite valor inicial.`, d.pos);
      const base = this.#alloc(fb.fields.length);
      const index = this.#instances.length;
      this.#instances.push({ name: d.name, type: fb.name, base });
      this.#symbols.set(key, { kind: 'fb', name: d.name, fb, index, base });
      return;
    }
    if (!isElementary(d.type)) return fail(`Tipo desconocido «${d.type}». Tipos: BOOL, INT, DINT, REAL, TIME y los bloques ${[...FB_TYPES.keys()].join(', ')}.`, d.pos);
    const type = d.type;
    let address: IoAddress | null = null;
    let slot: number;
    if (d.at) {
      address = this.#address(d.at, d.pos);
      if ((address.size === 'X') !== (type === 'BOOL')) fail(`${address.text} es ${address.size === 'X' ? 'un bit (BOOL)' : 'una palabra (INT)'}: no puede ser ${type}.`, d.pos);
      if (address.size === 'W' && type !== 'INT') fail(`${address.text} es una palabra INT.`, d.pos);
      slot = addressSlot(address);
      if (d.init) fail('Una variable con dirección de E/S no admite valor inicial.', d.pos);
    } else {
      slot = this.#alloc(1);
    }
    if (d.init) {
      const v = this.#constant(d.init);
      if (!assignable(type, v.type)) fail(`El valor inicial de «${d.name}» es ${v.type} y la variable es ${type}.`, d.pos);
      this.#initial.set(slot, v.value);
    }
    this.#symbols.set(key, { kind: 'var', name: d.name, type, slot, address });
  }

  #address(text: string, pos: SourcePos): IoAddress {
    const a = parseAddress(text);
    if (typeof a === 'string') return fail(a, pos);
    if (a.size === 'X') (a.area === 'I' ? this.#inputsUsed : this.#outputsUsed).add(a.text);
    return a;
  }

  #constant(e: Expr): { type: ElementaryType; value: number } {
    if (e.k === 'lit') return { type: literalType(e), value: e.value };
    if (e.k === 'unary' && e.op === 'NEG' && e.e.k === 'lit' && e.e.type !== 'BOOL') return { type: literalType({ ...e.e, value: -e.e.value }), value: -e.e.value };
    return fail('El valor inicial tiene que ser una constante.', e.pos);
  }

  #alloc(n: number): number {
    const slot = this.#next;
    this.#next += n;
    return slot;
  }

  // ---- Emisión ----

  #emit(op: Op, arg = 0): number {
    this.#ops.push(op);
    this.#args.push(arg);
    this.#lines.push(this.#line);
    return this.#ops.length - 1;
  }

  /** Apunta el salto `at` a la instrucción siguiente. */
  #patch(at: number): void {
    this.#args[at] = this.#ops.length;
  }

  #wrap(type: ElementaryType): void {
    if (type === 'INT') this.#emit(Op.Wrap16);
    else if (type === 'DINT' || type === 'TIME') this.#emit(Op.Wrap32);
  }

  // ---- Sentencias ----

  #stmt(s: Stmt): void {
    this.#line = s.pos.line;
    switch (s.k) {
      case 'assign':
        return this.#assign(s.target, s.value);
      case 'fbcall':
        return this.#fbCall(s.instance, s.args, s.pos);
      case 'if': {
        const ends: number[] = [];
        for (const b of s.branches) {
          this.#bool(b.cond, 'La condición del IF');
          const skip = this.#emit(Op.Jz);
          this.#block(b.body);
          ends.push(this.#emit(Op.Jmp));
          this.#patch(skip);
        }
        this.#block(s.otherwise);
        for (const j of ends) this.#patch(j);
        return;
      }
      case 'case':
        return this.#case(s);
      case 'for':
        return this.#for(s);
      case 'while': {
        const top = this.#ops.length;
        this.#bool(s.cond, 'La condición del WHILE');
        const out = this.#emit(Op.Jz);
        this.#loop(s.body, top);
        this.#patch(out);
        this.#closeLoop();
        return;
      }
      case 'repeat': {
        const top = this.#ops.length;
        this.#exits.push([]);
        this.#block(s.body);
        this.#line = s.until.pos.line;
        this.#bool(s.until, 'La condición del UNTIL');
        this.#emit(Op.Jz, top);
        this.#closeLoop();
        return;
      }
      case 'exit': {
        const open = this.#exits.at(-1);
        if (!open) fail('«EXIT» solo puede ir dentro de un bucle.', s.pos);
        open?.push(this.#emit(Op.Jmp));
        return;
      }
      case 'return':
        this.#returns.push(this.#emit(Op.Jmp));
        return;
    }
  }

  #block(body: readonly Stmt[]): void {
    for (const s of body) this.#stmt(s);
  }

  /** Cuerpo de un bucle que vuelve a `top`; los EXIT se resuelven en #closeLoop. */
  #loop(body: readonly Stmt[], top: number): void {
    this.#exits.push([]);
    this.#block(body);
    this.#emit(Op.Jmp, top);
  }

  #closeLoop(): void {
    for (const j of this.#exits.pop() ?? []) this.#patch(j);
  }

  #assign(target: Target, value: Expr): void {
    const { slot, type } = this.#writable(target);
    const vt = this.#expr(value);
    if (!assignable(type, vt)) fail(`No se puede asignar un ${vt} a ${targetText(target)}, que es ${type}.${conversionHint(type, vt)}`, value.pos);
    this.#emit(Op.Store, slot);
  }

  #writable(target: Target): { slot: number; type: ElementaryType } {
    if (target.k === 'addr') {
      const a = this.#address(target.text, target.pos);
      if (a.area === 'I') fail(`${a.text} es una entrada: solo se puede leer.`, target.pos);
      return { slot: addressSlot(a), type: a.size === 'X' ? 'BOOL' : 'INT' };
    }
    const sym = this.#lookup(target.path[0] ?? '', target.pos);
    if (sym.kind === 'fb') return fail(`Los miembros de ${sym.name} no se asignan: llama al bloque, por ejemplo «${sym.name}(${sym.fb.fields[0]?.name ?? 'IN'} := …);».`, target.pos);
    if (target.path.length > 1) fail(`«${sym.name}» no tiene miembros.`, target.pos);
    if (sym.address?.area === 'I') fail(`«${sym.name}» está en la entrada ${sym.address.text}: solo se puede leer.`, target.pos);
    return { slot: sym.slot, type: sym.type };
  }

  #lookup(name: string, pos: SourcePos): Symbol {
    const sym = this.#symbols.get(name.toUpperCase());
    return sym ?? fail(`«${name}» no está declarada.`, pos);
  }

  #fbCall(instance: string, args: readonly FbArg[], pos: SourcePos): void {
    const sym = this.#lookup(instance, pos);
    if (sym.kind !== 'fb') return fail(`«${instance}» no es un bloque de función: no se puede llamar.`, pos);
    const outputs: { field: number; target: Target }[] = [];
    for (const a of args) {
      const idx = fieldIndex(sym.fb, a.name);
      const field = sym.fb.fields[idx];
      if (!field || field.dir === 'internal') return fail(`${sym.fb.name} no tiene el parámetro «${a.name}» (tiene ${publicFields(sym.fb)}).`, a.pos);
      if (a.value) {
        if (field.dir !== 'in') fail(`«${a.name}» es una salida de ${sym.fb.name}: se lee con «${a.name} => variable».`, a.pos);
        const t = this.#expr(a.value);
        if (!assignable(field.type, t)) fail(`${sym.fb.name}.${field.name} es ${field.type} y recibe ${t}.${conversionHint(field.type, t)}`, a.pos);
        this.#emit(Op.Store, sym.base + idx);
      } else if (a.output) {
        if (field.dir !== 'out') fail(`«${a.name}» es una entrada de ${sym.fb.name}: se asigna con «${a.name} := valor».`, a.pos);
        outputs.push({ field: idx, target: a.output });
      }
    }
    this.#emit(Op.CallFb, sym.index);
    for (const o of outputs) {
      const field = sym.fb.fields[o.field];
      const { slot, type } = this.#writable(o.target);
      if (field && !assignable(type, field.type)) fail(`${sym.fb.name}.${field.name} es ${field.type} y ${targetText(o.target)} es ${type}.`, o.target.pos);
      this.#emit(Op.Load, sym.base + o.field);
      this.#emit(Op.Store, slot);
    }
  }

  #case(s: Extract<Stmt, { k: 'case' }>): void {
    const t = this.#expr(s.selector);
    if (t !== 'INT' && t !== 'DINT') fail(`El selector de CASE tiene que ser INT o DINT y es ${t}.`, s.selector.pos);
    const sel = this.#alloc(1);
    this.#emit(Op.Store, sel);
    const ends: number[] = [];
    for (const c of s.cases) {
      c.labels.forEach((l, i) => {
        if (l.lo > l.hi) fail(`Rango vacío en CASE: ${l.lo}..${l.hi}.`, s.pos);
        this.#emit(Op.Load, sel);
        this.#emit(Op.Const, l.lo);
        if (l.lo === l.hi) {
          this.#emit(Op.Eq);
        } else {
          this.#emit(Op.Ge);
          this.#emit(Op.Load, sel);
          this.#emit(Op.Const, l.hi);
          this.#emit(Op.Le);
          this.#emit(Op.And);
        }
        if (i > 0) this.#emit(Op.Or);
      });
      const skip = this.#emit(Op.Jz);
      this.#block(c.body);
      ends.push(this.#emit(Op.Jmp));
      this.#patch(skip);
    }
    this.#block(s.otherwise);
    for (const j of ends) this.#patch(j);
  }

  #for(s: Extract<Stmt, { k: 'for' }>): void {
    const sym = this.#lookup(s.variable, s.pos);
    if (sym.kind !== 'var' || (sym.type !== 'INT' && sym.type !== 'DINT')) return fail(`La variable del FOR tiene que ser INT o DINT.`, s.pos);
    let step = 1;
    if (s.by) {
      const c = this.#constant(s.by);
      if (c.type !== 'INT' && c.type !== 'DINT') fail('BY tiene que ser un entero constante.', s.by.pos);
      if (c.value === 0) fail('BY no puede ser 0: el bucle no terminaría.', s.by.pos);
      step = c.value;
    }
    const from = this.#expr(s.from);
    if (!assignable(sym.type, from)) fail(`El valor inicial del FOR es ${from} y la variable es ${sym.type}.`, s.from.pos);
    this.#emit(Op.Store, sym.slot);
    const end = this.#alloc(1);
    const to = this.#expr(s.to);
    if (!assignable('DINT', to)) fail(`El límite del FOR tiene que ser entero y es ${to}.`, s.to.pos);
    this.#emit(Op.Store, end);
    const top = this.#ops.length;
    this.#emit(Op.Load, sym.slot);
    this.#emit(Op.Load, end);
    this.#emit(step > 0 ? Op.Le : Op.Ge);
    const out = this.#emit(Op.Jz);
    this.#exits.push([]);
    this.#block(s.body);
    this.#line = s.pos.line;
    // Al llegar al límite del tipo, el FOR termina en vez de dar la vuelta.
    this.#emit(Op.Load, sym.slot);
    this.#emit(Op.Const, sym.type === 'INT' ? (step > 0 ? INT_RANGE.max : INT_RANGE.min) : step > 0 ? DINT_RANGE.max : DINT_RANGE.min);
    this.#emit(Op.Eq);
    const last = this.#emit(Op.Jz);
    this.#exits.at(-1)?.push(this.#emit(Op.Jmp));
    this.#patch(last);
    this.#emit(Op.Load, sym.slot);
    this.#emit(Op.Const, step);
    this.#emit(Op.Add);
    this.#wrap(sym.type);
    this.#emit(Op.Store, sym.slot);
    this.#emit(Op.Jmp, top);
    this.#patch(out);
    this.#closeLoop();
  }

  // ---- Expresiones ----

  #bool(e: Expr, what: string): void {
    const t = this.#expr(e);
    if (t !== 'BOOL') fail(`${what} tiene que ser BOOL y es ${t}.`, e.pos);
  }

  #expr(e: Expr): ElementaryType {
    switch (e.k) {
      case 'lit':
        this.#emit(Op.Const, e.value);
        return literalType(e);
      case 'addr': {
        const a = this.#address(e.text, e.pos);
        this.#emit(Op.Load, addressSlot(a));
        return a.size === 'X' ? 'BOOL' : 'INT';
      }
      case 'var':
        return this.#readVar(e);
      case 'unary': {
        const t = this.#expr(e.e);
        if (e.op === 'NOT') {
          if (t !== 'BOOL') fail(`NOT necesita un BOOL y recibe ${t}.`, e.pos);
          this.#emit(Op.Not);
          return 'BOOL';
        }
        if (!isNumeric(t)) fail(`El signo menos necesita un número y recibe ${t}.`, e.pos);
        this.#emit(Op.Neg);
        this.#wrap(t);
        return t;
      }
      case 'bin':
        return this.#binary(e);
      case 'call':
        return this.#call(e);
    }
  }

  #readVar(e: Extract<Expr, { k: 'var' }>): ElementaryType {
    const sym = this.#lookup(e.path[0] ?? '', e.pos);
    if (sym.kind === 'var') {
      if (e.path.length > 1) fail(`«${sym.name}» no tiene miembros.`, e.pos);
      this.#emit(Op.Load, sym.slot);
      return sym.type;
    }
    if (e.path.length !== 2) return fail(`«${sym.name}» es un ${sym.fb.name}: lee una de sus salidas, por ejemplo «${sym.name}.Q».`, e.pos);
    const member = e.path[1] ?? '';
    const idx = fieldIndex(sym.fb, member);
    const field = sym.fb.fields[idx];
    if (!field || field.dir === 'internal') return fail(`${sym.fb.name} no tiene «${member}» (tiene ${publicFields(sym.fb)}).`, e.pos);
    this.#emit(Op.Load, sym.base + idx);
    return field.type;
  }

  #binary(e: Extract<Expr, { k: 'bin' }>): ElementaryType {
    const l = this.#expr(e.l);
    const r = this.#expr(e.r);
    if (e.op === 'AND' || e.op === 'OR' || e.op === 'XOR') {
      if (l !== 'BOOL' || r !== 'BOOL') fail(`${e.op} necesita dos BOOL y recibe ${l} y ${r}.`, e.pos);
      this.#emit(BIN_OP[e.op]);
      return 'BOOL';
    }
    if (COMPARISON.has(e.op)) {
      const ok = l === 'BOOL' || r === 'BOOL' ? l === r && (e.op === '=' || e.op === '<>') : (l === 'TIME') === (r === 'TIME');
      if (!ok) fail(`No se puede comparar ${l} con ${r} usando «${e.op}».`, e.pos);
      this.#emit(BIN_OP[e.op]);
      return 'BOOL';
    }
    if (!ARITHMETIC.has(e.op)) return fail(`Operador desconocido «${e.op}».`, e.pos);
    const t = arithmeticType(e.op, l, r);
    if (!t) return fail(`No se puede operar ${l} ${e.op} ${r}.`, e.pos);
    if (e.op === '/' && t === 'REAL') this.#emit(Op.Div);
    else this.#emit(BIN_OP[e.op]);
    this.#wrap(t);
    return t;
  }

  #call(e: Extract<Expr, { k: 'call' }>): ElementaryType {
    const conv = /^(BOOL|INT|DINT|REAL|TIME)_TO_(BOOL|INT|DINT|REAL|TIME)$/.exec(e.name);
    if (conv) return this.#conversion(e, conv[1] as ElementaryType, conv[2] as ElementaryType);
    const types = e.args.map((a) => this.#expr(a));
    const arity = (n: number) => {
      if (types.length !== n) fail(`${e.name} recibe ${n} argumento${n === 1 ? '' : 's'} y tiene ${types.length}.`, e.pos);
    };
    switch (e.name) {
      case 'ABS': {
        arity(1);
        const t = types[0] ?? 'INT';
        if (!isNumeric(t)) fail(`ABS necesita un número y recibe ${t}.`, e.pos);
        this.#emit(Op.Fn, Fn.Abs);
        this.#wrap(t);
        return t;
      }
      case 'SQRT':
        arity(1);
        if (!isNumeric(types[0] ?? 'BOOL') || types[0] === 'TIME') fail('SQRT necesita un número.', e.pos);
        this.#emit(Op.Fn, Fn.Sqrt);
        return 'REAL';
      case 'TRUNC':
        arity(1);
        if (types[0] !== 'REAL') fail('TRUNC necesita un REAL.', e.pos);
        this.#emit(Op.Fn, Fn.Trunc);
        return 'DINT';
      case 'MIN':
      case 'MAX': {
        if (types.length < 2) fail(`${e.name} necesita al menos dos argumentos.`, e.pos);
        const t = commonType(types) ?? fail(`${e.name} necesita argumentos del mismo tipo numérico.`, e.pos);
        for (let i = 1; i < types.length; i++) this.#emit(Op.Fn, e.name === 'MIN' ? Fn.Min : Fn.Max);
        return t;
      }
      case 'LIMIT': {
        arity(3);
        const t = commonType(types) ?? fail('LIMIT(MN, IN, MX) necesita tres números del mismo tipo.', e.pos);
        this.#emit(Op.Fn, Fn.Limit);
        return t;
      }
      case 'SEL': {
        arity(3);
        if (types[0] !== 'BOOL') fail('SEL(G, IN0, IN1): G tiene que ser BOOL.', e.pos);
        const t = types[1] === 'BOOL' && types[2] === 'BOOL' ? 'BOOL' : commonType(types.slice(1));
        if (!t) fail('SEL: IN0 e IN1 tienen que ser del mismo tipo.', e.pos);
        this.#emit(Op.Fn, Fn.Sel);
        return t ?? 'BOOL';
      }
      default:
        return fail(`Función desconocida «${e.name}». Disponibles: ABS, SQRT, TRUNC, MIN, MAX, LIMIT, SEL y conversiones como INT_TO_REAL.`, e.pos);
    }
  }

  #conversion(e: Extract<Expr, { k: 'call' }>, from: ElementaryType, to: ElementaryType): ElementaryType {
    if (e.args.length !== 1) fail(`${e.name} recibe un argumento.`, e.pos);
    const t = this.#expr(e.args[0] as Expr);
    if (!assignable(from, t)) fail(`${e.name} espera un ${from} y recibe ${t}.`, e.pos);
    if (to === 'BOOL') this.#emit(Op.Fn, Fn.ToBool);
    else if (to === 'INT') this.#emit(Op.Fn, Fn.ToInt);
    else if (to === 'DINT' || to === 'TIME') this.#emit(Op.Fn, Fn.ToDint);
    return to;
  }
}

function literalType(e: Extract<Expr, { k: 'lit' }>): ElementaryType {
  if (e.type !== 'DINT') return e.type;
  return e.value >= INT_RANGE.min && e.value <= INT_RANGE.max ? 'INT' : 'DINT';
}

function arithmeticType(op: BinaryOp, l: ElementaryType, r: ElementaryType): ElementaryType | null {
  if (!isNumeric(l) || !isNumeric(r)) return null;
  if (l === 'TIME' || r === 'TIME') {
    if (l === 'TIME' && r === 'TIME') return op === '+' || op === '-' ? 'TIME' : null;
    if (l === 'TIME' && (r === 'INT' || r === 'DINT')) return op === '*' || op === '/' ? 'TIME' : null;
    return null;
  }
  if (op === 'MOD' && (l === 'REAL' || r === 'REAL')) return null;
  if (l === 'REAL' || r === 'REAL') return 'REAL';
  return l === 'DINT' || r === 'DINT' ? 'DINT' : 'INT';
}

function commonType(types: readonly ElementaryType[]): ElementaryType | null {
  if (types.length === 0 || !types.every(isNumeric)) return null;
  if (types.includes('TIME')) return types.every((t) => t === 'TIME') ? 'TIME' : null;
  if (types.includes('REAL')) return 'REAL';
  return types.includes('DINT') ? 'DINT' : 'INT';
}

function publicFields(fb: FbType): string {
  return fb.fields
    .filter((x) => x.dir !== 'internal')
    .map((x) => x.name)
    .join(', ');
}

function targetText(t: Target): string {
  return t.k === 'addr' ? t.text : `«${t.path.join('.')}»`;
}

function conversionHint(to: ElementaryType, from: ElementaryType): string {
  if (isNumeric(to) && isNumeric(from) && to !== 'TIME' && from !== 'TIME') return ` Usa ${from}_TO_${to}(…).`;
  if (to === 'TIME' && isNumeric(from)) return ' Los tiempos se escriben como T#500ms o T#2s.';
  return '';
}
