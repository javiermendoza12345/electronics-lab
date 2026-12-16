import type { SourcePos } from './diagnostics.js';
import type { ElementaryType } from './types.js';

export type BinaryOp = 'OR' | 'XOR' | 'AND' | '=' | '<>' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | '/' | 'MOD';

export type Expr =
  | { readonly k: 'lit'; readonly type: ElementaryType; readonly value: number; readonly pos: SourcePos }
  /** Variable o miembro de una instancia de bloque de función: ["T1", "Q"]. */
  | { readonly k: 'var'; readonly path: readonly string[]; readonly pos: SourcePos }
  | { readonly k: 'addr'; readonly text: string; readonly pos: SourcePos }
  | { readonly k: 'unary'; readonly op: 'NOT' | 'NEG'; readonly e: Expr; readonly pos: SourcePos }
  | { readonly k: 'bin'; readonly op: BinaryOp; readonly l: Expr; readonly r: Expr; readonly pos: SourcePos }
  | { readonly k: 'call'; readonly name: string; readonly args: readonly Expr[]; readonly pos: SourcePos };

/** Destino de una asignación: variable, miembro o dirección de E/S. */
export type Target = Extract<Expr, { k: 'var' } | { k: 'addr' }>;

export interface FbArg {
  readonly name: string;
  /** IN := expresión. */
  readonly value?: Expr;
  /** Q => variable. */
  readonly output?: Target;
  readonly pos: SourcePos;
}

export interface CaseLabel {
  readonly lo: number;
  readonly hi: number;
}

export type Stmt =
  | { readonly k: 'assign'; readonly target: Target; readonly value: Expr; readonly pos: SourcePos }
  | { readonly k: 'fbcall'; readonly instance: string; readonly args: readonly FbArg[]; readonly pos: SourcePos }
  | { readonly k: 'if'; readonly branches: readonly { readonly cond: Expr; readonly body: readonly Stmt[] }[]; readonly otherwise: readonly Stmt[]; readonly pos: SourcePos }
  | { readonly k: 'case'; readonly selector: Expr; readonly cases: readonly { readonly labels: readonly CaseLabel[]; readonly body: readonly Stmt[] }[]; readonly otherwise: readonly Stmt[]; readonly pos: SourcePos }
  | { readonly k: 'for'; readonly variable: string; readonly from: Expr; readonly to: Expr; readonly by: Expr | null; readonly body: readonly Stmt[]; readonly pos: SourcePos }
  | { readonly k: 'while'; readonly cond: Expr; readonly body: readonly Stmt[]; readonly pos: SourcePos }
  | { readonly k: 'repeat'; readonly body: readonly Stmt[]; readonly until: Expr; readonly pos: SourcePos }
  | { readonly k: 'exit'; readonly pos: SourcePos }
  | { readonly k: 'return'; readonly pos: SourcePos };

export interface Declaration {
  readonly name: string;
  /** Tipo elemental o de bloque de función (TON, CTU…). */
  readonly type: string;
  readonly at: string | null;
  readonly init: Expr | null;
  readonly pos: SourcePos;
}

export interface ProgramAst {
  readonly name: string;
  readonly declarations: readonly Declaration[];
  readonly body: readonly Stmt[];
}
