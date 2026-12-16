import type { BinaryOp, CaseLabel, Declaration, Expr, FbArg, ProgramAst, Stmt, Target } from './ast.js';
import { fail } from './diagnostics.js';

export type { SourcePos } from './diagnostics.js';
import { tokenize, type Token } from './lexer.js';

const DECL_SECTIONS = new Set(['VAR', 'VAR_INPUT', 'VAR_OUTPUT', 'VAR_GLOBAL']);
/** Palabras que cierran un bloque de sentencias. */
const BLOCK_END = new Set(['END_PROGRAM', 'END_IF', 'ELSIF', 'ELSE', 'END_CASE', 'END_FOR', 'END_WHILE', 'UNTIL', 'END_REPEAT']);

/** Precedencia de los operadores binarios (IEC 61131-3, tabla 71), de menor a mayor. */
const LEVELS: readonly (readonly BinaryOp[])[] = [['OR'], ['XOR'], ['AND'], ['=', '<>'], ['<', '<=', '>', '>='], ['+', '-'], ['*', '/', 'MOD']];

/**
 * Analizador sintáctico de Texto Estructurado: un PROGRAM con sus bloques VAR y
 * sentencias de asignación, IF, CASE, FOR, WHILE, REPEAT y llamadas a bloques de función.
 */
export function parseProgram(source: string): ProgramAst {
  return new Parser(tokenize(source)).program();
}

/** Una expresión suelta (preselección de un temporizador, constante de FBD…). */
export function parseExpression(source: string): Expr {
  return new Parser(tokenize(source)).standalone();
}

class Parser {
  #i = 0;
  constructor(private readonly tokens: readonly Token[]) {}

  get #tok(): Token {
    return this.tokens[this.#i] ?? (this.tokens.at(-1) as Token);
  }

  #peek(offset = 1): Token {
    return this.tokens[this.#i + offset] ?? (this.tokens.at(-1) as Token);
  }

  #next(): Token {
    const t = this.#tok;
    if (t.kind !== 'eof') this.#i++;
    return t;
  }

  #is(text: string): boolean {
    const t = this.#tok;
    return (t.kind === 'keyword' || t.kind === 'op') && t.text === text;
  }

  #accept(text: string): boolean {
    if (!this.#is(text)) return false;
    this.#i++;
    return true;
  }

  #expect(text: string, what = `«${text}»`): Token {
    if (!this.#is(text)) fail(`Se esperaba ${what} y hay ${describe(this.#tok)}.`, this.#tok.pos);
    return this.#next();
  }

  #ident(what: string): Token {
    if (this.#tok.kind !== 'ident') fail(`Se esperaba ${what} y hay ${describe(this.#tok)}.`, this.#tok.pos);
    return this.#next();
  }

  standalone(): Expr {
    const e = this.#expr();
    if (this.#tok.kind !== 'eof') fail(`Sobra ${describe(this.#tok)}.`, this.#tok.pos);
    return e;
  }

  program(): ProgramAst {
    this.#expect('PROGRAM', '«PROGRAM nombre»');
    const name = this.#ident('el nombre del programa').text;
    const declarations: Declaration[] = [];
    while (DECL_SECTIONS.has(this.#tok.text) && this.#tok.kind === 'keyword') {
      this.#next();
      while (!this.#is('END_VAR')) {
        const t: Token = this.#tok;
        if (t.kind === 'eof') fail('Falta «END_VAR».', t.pos);
        declarations.push(...this.#declaration());
      }
      this.#next();
    }
    const body = this.#statements();
    this.#expect('END_PROGRAM');
    if (this.#tok.kind !== 'eof') fail(`Hay texto después de «END_PROGRAM»: ${describe(this.#tok)}.`, this.#tok.pos);
    return { name, declarations, body };
  }

  /** «a, b : BOOL := TRUE;» o «motor AT %QX0.0 : BOOL;» o «t1 : TON;». */
  #declaration(): Declaration[] {
    const names: Token[] = [this.#ident('el nombre de una variable')];
    while (this.#accept(',')) names.push(this.#ident('el nombre de una variable'));
    let at: string | null = null;
    if (this.#accept('AT')) {
      if (this.#tok.kind !== 'address') fail(`Se esperaba una dirección de E/S después de «AT» y hay ${describe(this.#tok)}.`, this.#tok.pos);
      at = this.#next().text;
      if (names.length > 1) fail('Una dirección «AT» solo puede ir con una variable.', this.#tok.pos);
    }
    this.#expect(':');
    const type = this.#ident('un tipo (BOOL, INT, DINT, REAL, TIME, TON, CTU…)').text.toUpperCase();
    const init = this.#accept(':=') ? this.#expr() : null;
    this.#expect(';');
    return names.map((n) => ({ name: n.text, type, at, init, pos: n.pos }));
  }

  #statements(): Stmt[] {
    const out: Stmt[] = [];
    while (this.#tok.kind !== 'eof' && !(this.#tok.kind === 'keyword' && BLOCK_END.has(this.#tok.text))) {
      if (this.#accept(';')) continue;
      out.push(this.#statement());
    }
    return out;
  }

  #statement(): Stmt {
    const t = this.#tok;
    if (t.kind === 'keyword') {
      switch (t.text) {
        case 'IF':
          return this.#if();
        case 'CASE':
          return this.#case();
        case 'FOR':
          return this.#for();
        case 'WHILE': {
          this.#next();
          const cond = this.#expr();
          this.#expect('DO');
          const body = this.#statements();
          this.#expect('END_WHILE');
          this.#accept(';');
          return { k: 'while', cond, body, pos: t.pos };
        }
        case 'REPEAT': {
          this.#next();
          const body = this.#statements();
          this.#expect('UNTIL');
          const until = this.#expr();
          this.#expect('END_REPEAT');
          this.#accept(';');
          return { k: 'repeat', body, until, pos: t.pos };
        }
        case 'EXIT':
        case 'RETURN':
          this.#next();
          this.#expect(';');
          return { k: t.text === 'EXIT' ? 'exit' : 'return', pos: t.pos };
        default:
          fail(`Sentencia inesperada: ${describe(t)}.`, t.pos);
      }
    }
    if (t.kind === 'ident' && this.#peek().kind === 'op' && this.#peek().text === '(') return this.#fbCall();
    const target = this.#target();
    this.#expect(':=', '«:=» (asignación)');
    const value = this.#expr();
    this.#expect(';');
    return { k: 'assign', target, value, pos: t.pos };
  }

  #target(): Target {
    const t = this.#tok;
    if (t.kind === 'address') {
      this.#next();
      return { k: 'addr', text: t.text, pos: t.pos };
    }
    if (t.kind !== 'ident') fail(`Se esperaba una variable y hay ${describe(t)}.`, t.pos);
    return this.#varPath();
  }

  #varPath(): Extract<Expr, { k: 'var' }> {
    const first = this.#ident('una variable');
    const path = [first.text];
    while (this.#accept('.')) path.push(this.#ident('un miembro (por ejemplo .Q)').text);
    return { k: 'var', path, pos: first.pos };
  }

  #fbCall(): Stmt {
    const inst = this.#next();
    this.#expect('(');
    const args: FbArg[] = [];
    if (!this.#is(')')) {
      do {
        const name = this.#ident('un parámetro (por ejemplo IN := …)');
        if (this.#accept(':=')) args.push({ name: name.text.toUpperCase(), value: this.#expr(), pos: name.pos });
        else if (this.#accept('=>')) args.push({ name: name.text.toUpperCase(), output: this.#target(), pos: name.pos });
        else fail('Los parámetros de un bloque de función van con nombre: «IN := …» o «Q => …».', name.pos);
      } while (this.#accept(','));
    }
    this.#expect(')');
    this.#expect(';');
    return { k: 'fbcall', instance: inst.text, args, pos: inst.pos };
  }

  #if(): Stmt {
    const pos = this.#next().pos;
    const branches: { cond: Expr; body: Stmt[] }[] = [];
    let cond = this.#expr();
    this.#expect('THEN');
    branches.push({ cond, body: this.#statements() });
    while (this.#accept('ELSIF')) {
      cond = this.#expr();
      this.#expect('THEN');
      branches.push({ cond, body: this.#statements() });
    }
    const otherwise = this.#accept('ELSE') ? this.#statements() : [];
    this.#expect('END_IF');
    this.#accept(';');
    return { k: 'if', branches, otherwise, pos };
  }

  #case(): Stmt {
    const pos = this.#next().pos;
    const selector = this.#expr();
    this.#expect('OF');
    const cases: { labels: CaseLabel[]; body: Stmt[] }[] = [];
    while (!this.#is('ELSE') && !this.#is('END_CASE')) {
      if (this.#tok.kind === 'eof') fail('Falta «END_CASE».', this.#tok.pos);
      const labels: CaseLabel[] = [];
      do {
        const lo = this.#caseValue();
        labels.push({ lo, hi: this.#accept('..') ? this.#caseValue() : lo });
      } while (this.#accept(','));
      this.#expect(':');
      cases.push({ labels, body: this.#caseBody() });
    }
    const otherwise = this.#accept('ELSE') ? this.#statements() : [];
    this.#expect('END_CASE');
    this.#accept(';');
    return { k: 'case', selector, cases, otherwise, pos };
  }

  /** Sentencias de una rama de CASE: terminan donde empieza la etiqueta siguiente («3:», «4..6:», «7, 8:»). */
  #caseBody(): Stmt[] {
    const out: Stmt[] = [];
    while (!this.#is('ELSE') && !this.#is('END_CASE') && this.#tok.kind !== 'eof' && !this.#atCaseLabel()) {
      if (this.#accept(';')) continue;
      out.push(this.#statement());
    }
    return out;
  }

  #atCaseLabel(): boolean {
    let k = 0;
    if (this.#peek(k).kind === 'op' && this.#peek(k).text === '-') k++;
    if (this.#peek(k).kind !== 'int') return false;
    const after = this.#peek(k + 1);
    return after.kind === 'op' && (after.text === ':' || after.text === '..' || after.text === ',');
  }

  #caseValue(): number {
    const neg = this.#accept('-');
    const t = this.#tok;
    if (t.kind !== 'int') fail(`Las etiquetas de CASE son enteros y hay ${describe(t)}.`, t.pos);
    this.#next();
    return neg ? -t.value : t.value;
  }

  #for(): Stmt {
    const pos = this.#next().pos;
    const variable = this.#ident('la variable del FOR').text;
    this.#expect(':=');
    const from = this.#expr();
    this.#expect('TO');
    const to = this.#expr();
    const by = this.#accept('BY') ? this.#expr() : null;
    this.#expect('DO');
    const body = this.#statements();
    this.#expect('END_FOR');
    this.#accept(';');
    return { k: 'for', variable, from, to, by, body, pos };
  }

  #expr(level = 0): Expr {
    if (level >= LEVELS.length) return this.#unary();
    const ops = LEVELS[level] ?? [];
    let left = this.#expr(level + 1);
    for (;;) {
      const t = this.#tok;
      const text = t.text === '&' ? 'AND' : t.text;
      if (!((t.kind === 'op' || t.kind === 'keyword') && (ops as readonly string[]).includes(text))) return left;
      this.#next();
      left = { k: 'bin', op: text as BinaryOp, l: left, r: this.#expr(level + 1), pos: t.pos };
    }
  }

  #unary(): Expr {
    const t = this.#tok;
    if (this.#accept('NOT')) return { k: 'unary', op: 'NOT', e: this.#unary(), pos: t.pos };
    if (this.#accept('-')) return { k: 'unary', op: 'NEG', e: this.#unary(), pos: t.pos };
    if (this.#accept('+')) return this.#unary();
    return this.#primary();
  }

  #primary(): Expr {
    const t = this.#tok;
    switch (t.kind) {
      case 'int':
        this.#next();
        return { k: 'lit', type: 'DINT', value: t.value, pos: t.pos };
      case 'real':
        this.#next();
        return { k: 'lit', type: 'REAL', value: t.value, pos: t.pos };
      case 'time':
        this.#next();
        return { k: 'lit', type: 'TIME', value: t.value, pos: t.pos };
      case 'address':
        this.#next();
        return { k: 'addr', text: t.text, pos: t.pos };
      case 'keyword':
        if (t.text === 'TRUE' || t.text === 'FALSE') {
          this.#next();
          return { k: 'lit', type: 'BOOL', value: t.text === 'TRUE' ? 1 : 0, pos: t.pos };
        }
        break;
      case 'ident':
        if (this.#peek().kind === 'op' && this.#peek().text === '(') return this.#call();
        return this.#varPath();
      case 'op':
        if (t.text === '(') {
          this.#next();
          const e = this.#expr();
          this.#expect(')');
          return e;
        }
        break;
      default:
        break;
    }
    return fail(`Se esperaba un valor y hay ${describe(t)}.`, t.pos);
  }

  #call(): Expr {
    const name = this.#next();
    this.#expect('(');
    const args: Expr[] = [];
    if (!this.#is(')')) {
      do args.push(this.#expr());
      while (this.#accept(','));
    }
    this.#expect(')');
    return { k: 'call', name: name.text.toUpperCase(), args, pos: name.pos };
  }
}

function describe(t: Token): string {
  if (t.kind === 'eof') return 'el final del programa';
  return `«${t.text}»`;
}

