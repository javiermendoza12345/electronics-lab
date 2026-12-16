import type { PlcVariableDecl } from '@elab/schema';
import type { BinaryOp, Declaration, Expr, FbArg, ProgramAst, Stmt, Target } from './ast.js';
import { compileAst } from './compiler.js';
import { PlcCompileError, fail, type PlcDiagnostic, type SourcePos } from './diagnostics.js';
import type { CompiledProgram } from './ir.js';
import { parseExpression } from './parser.js';

/** Prefijo de las variables que genera el compilador de Ladder y FBD. */
export const HIDDEN_PREFIX = '__';

/**
 * Construye el árbol sintáctico de un programa gráfico (Ladder o FBD). Cada nodo lleva como
 * «línea» el número de un elemento gráfico, de modo que los errores de compilación y de
 * ejecución se pueden señalar en la celda o el bloque que los causa.
 */
export class AstBuilder {
  readonly declarations: Declaration[] = [];
  readonly body: Stmt[] = [];
  readonly #elements: string[] = [];
  readonly #positions = new Map<string, SourcePos>();

  /** Posición sintética de un elemento («r1:0:3», «b:and1»…). */
  at(element: string): SourcePos {
    let pos = this.#positions.get(element);
    if (!pos) {
      this.#elements.push(element);
      pos = { line: this.#elements.length, col: 1 };
      this.#positions.set(element, pos);
    }
    return pos;
  }

  elementOf(line: number): string | undefined {
    return this.#elements[line - 1];
  }

  declare(name: string, type: string, pos: SourcePos): void {
    this.declarations.push({ name, type, at: null, init: null, pos });
  }

  /** Declaraciones de la tabla de variables del programa gráfico. */
  variables(table: readonly PlcVariableDecl[]): void {
    for (const v of table) {
      const pos = this.at(`var:${v.name}`);
      if (v.name.startsWith(HIDDEN_PREFIX)) fail(`«${v.name}»: los nombres que empiezan por «${HIDDEN_PREFIX}» están reservados.`, pos, `var:${v.name}`);
      const init = v.initial?.trim() ? parseIn(v.initial, pos, `var:${v.name}`) : null;
      this.declarations.push({ name: v.name, type: v.type, at: v.address?.trim() ? v.address.trim().toUpperCase() : null, init, pos });
    }
  }

  compile(name: string): CompiledProgram {
    const ast: ProgramAst = { name, declarations: this.declarations, body: this.body };
    try {
      return compileAst(ast);
    } catch (e) {
      if (!(e instanceof PlcCompileError)) throw e;
      throw new PlcCompileError(e.diagnostics.map((d) => this.#relocate(d)));
    }
  }

  #relocate(d: PlcDiagnostic): PlcDiagnostic {
    const element = d.element ?? (d.line ? this.elementOf(d.line) : undefined);
    return element ? { message: d.message, element } : { message: d.message };
  }
}

/** Analiza una expresión de un campo de texto (preselección, constante, operando). */
export function parseIn(text: string, pos: SourcePos, element: string): Expr {
  try {
    return relocateExpr(parseExpression(text), pos);
  } catch (e) {
    if (e instanceof PlcCompileError) return fail(`«${text}»: ${e.diagnostics[0]?.message ?? 'expresión no válida'}`, pos, element);
    throw e;
  }
}

/** Variable, miembro (T1.Q) o dirección de E/S (%QX0.0). */
export function operand(text: string, pos: SourcePos, element: string): Target {
  const t = text.trim();
  if (t === '') return fail('Falta la variable o la dirección.', pos, element);
  if (t.startsWith('%')) return { k: 'addr', text: t.toUpperCase(), pos };
  if (!/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$/.test(t)) return fail(`«${t}» no es una variable ni una dirección (ejemplos: marcha, T1.Q, %IX0.0).`, pos, element);
  return { k: 'var', path: t.split('.'), pos };
}

function relocateExpr(e: Expr, pos: SourcePos): Expr {
  switch (e.k) {
    case 'unary':
      return { ...e, e: relocateExpr(e.e, pos), pos };
    case 'bin':
      return { ...e, l: relocateExpr(e.l, pos), r: relocateExpr(e.r, pos), pos };
    case 'call':
      return { ...e, args: e.args.map((a) => relocateExpr(a, pos)), pos };
    default:
      return { ...e, pos };
  }
}

// ---- Atajos para construir el árbol ----

export const lit = (value: boolean, pos: SourcePos): Expr => ({ k: 'lit', type: 'BOOL', value: value ? 1 : 0, pos });
export const ref = (name: string, pos: SourcePos, member?: string): Extract<Expr, { k: 'var' }> => ({ k: 'var', path: member ? [name, member] : [name], pos });
export const bin = (op: BinaryOp, l: Expr, r: Expr, pos: SourcePos): Expr => ({ k: 'bin', op, l, r, pos });
export const not = (e: Expr, pos: SourcePos): Expr => ({ k: 'unary', op: 'NOT', e, pos });
export const assign = (target: Target, value: Expr, pos: SourcePos): Stmt => ({ k: 'assign', target, value, pos });
export const call = (instance: string, args: readonly FbArg[], pos: SourcePos): Stmt => ({ k: 'fbcall', instance, args, pos });
export const arg = (name: string, value: Expr, pos: SourcePos): FbArg => ({ name, value, pos });

/** OR de varias expresiones; FALSE si no hay ninguna. */
export function anyOf(items: readonly Expr[], pos: SourcePos): Expr {
  const [first, ...rest] = items;
  if (!first) return lit(false, pos);
  return rest.reduce((acc, e) => bin('OR', acc, e, pos), first);
}
