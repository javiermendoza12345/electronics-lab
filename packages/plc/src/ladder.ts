import { LADDER_COLUMNS, type LadderCell, type LadderRung, type PlcVariableDecl } from '@elab/schema';
import type { Expr } from './ast.js';
import { PlcCompileError, fail, type PlcDiagnostic, type SourcePos } from './diagnostics.js';
import { AstBuilder, HIDDEN_PREFIX, anyOf, arg, assign, bin, call, lit, not, operand, parseIn, ref } from './generated.js';
import type { CompiledProgram } from './ir.js';

/** Identificador de una celda de Ladder en los diagnósticos: «escalón:fila:columna», desde 1. */
export const cellId = (rung: number, row: number, col: number): string => `${rung + 1}:${row + 1}:${col + 1}`;

export interface CompiledGraphical {
  readonly program: CompiledProgram;
  /** Elemento gráfico de cada «línea» del código, para señalar los fallos de ejecución. */
  readonly elementOf: (line: number) => string | undefined;
}

/**
 * Compila un programa Ladder. La corriente fluye de izquierda a derecha, columna a columna:
 * cada celda deja pasar (o no) la corriente que le llega, y en cada borde las uniones
 * verticales juntan (OR) la corriente de las filas que unen. Las bobinas escriben su variable
 * cuando se evalúa su columna, igual que en un autómata que recorre el escalón.
 */
export function compileLadder(variables: readonly PlcVariableDecl[], rungs: readonly LadderRung[]): CompiledGraphical {
  const b = new AstBuilder();
  const errors: PlcDiagnostic[] = [];
  const collect = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      if (!(e instanceof PlcCompileError)) throw e;
      errors.push(...e.diagnostics);
    }
  };
  collect(() => b.variables(variables));
  const instances = new Map<string, string>();
  rungs.forEach((rung, r) => collect(() => compileRung(b, rung, r, instances)));
  if (errors.length > 0) throw new PlcCompileError(errors);
  return { program: b.compile('LADDER'), elementOf: (line) => b.elementOf(line) };
}

function compileRung(b: AstBuilder, rung: LadderRung, r: number, instances: Map<string, string>): void {
  const rows = rung.cells.length;
  /** Corriente que sale de cada celda de la columna anterior (null = no conduce). */
  let outs: (Expr | null)[] = Array.from({ length: rows }, () => lit(true, b.at(cellId(r, 0, 0))));
  for (let c = 0; c < LADDER_COLUMNS; c++) {
    const power = c === 0 ? outs.map((o) => o ?? lit(false, b.at(cellId(r, 0, 0)))) : joinPower(b, rung, r, c, outs);
    const next: (Expr | null)[] = [];
    for (let row = 0; row < rows; row++) {
      const cell = rung.cells[row]?.[c] ?? null;
      const p = power[row] as Expr;
      next.push(cell ? cellOutput(b, cell, p, r, row, c, instances) : null);
    }
    outs = next;
  }
}

/** Corriente en el borde izquierdo de la columna c: OR de las filas unidas verticalmente. */
function joinPower(b: AstBuilder, rung: LadderRung, r: number, c: number, outs: readonly (Expr | null)[]): Expr[] {
  const rows = outs.length;
  const power: Expr[] = [];
  let start = 0;
  for (let row = 0; row < rows; row++) {
    const linkedDown = row < rows - 1 && rung.links[row]?.[c] === true;
    if (linkedDown) continue;
    // Grupo [start, row] unido por enlaces verticales.
    const pos = b.at(cellId(r, start, c));
    const group = outs.slice(start, row + 1).filter((o): o is Expr => o !== null);
    const joined = anyOf(group, pos);
    for (let k = start; k <= row; k++) power.push(joined);
    start = row + 1;
  }
  return power;
}

/** Genera el código de una celda y devuelve la corriente que deja pasar, guardada en una variable oculta. */
function cellOutput(b: AstBuilder, cell: LadderCell, power: Expr, r: number, row: number, c: number, instances: Map<string, string>): Expr {
  const id = cellId(r, row, c);
  const pos = b.at(id);
  const temp = `${HIDDEN_PREFIX}L${r + 1}_${row + 1}_${c + 1}`;
  b.declare(temp, 'BOOL', pos);
  const out = ref(temp, pos);
  b.body.push(assign(out, cellExpr(b, cell, power, pos, id, temp, instances), pos));
  return out;
}

function cellExpr(b: AstBuilder, cell: LadderCell, power: Expr, pos: SourcePos, id: string, temp: string, instances: Map<string, string>): Expr {
  switch (cell.kind) {
    case 'wire':
      return power;
    case 'contact': {
      const v = operand(cell.operand, pos, id);
      if (cell.mode === 'no') return bin('AND', power, v, pos);
      if (cell.mode === 'nc') return bin('AND', power, not(v, pos), pos);
      const edge = `${temp}E`;
      b.declare(edge, cell.mode === 'p' ? 'R_TRIG' : 'F_TRIG', pos);
      b.body.push(call(edge, [arg('CLK', v, pos)], pos));
      return bin('AND', power, ref(edge, pos, 'Q'), pos);
    }
    case 'coil': {
      const target = operand(cell.operand, pos, id);
      if (cell.mode === 'normal') b.body.push(assign(target, power, pos));
      else if (cell.mode === 'negated') b.body.push(assign(target, not(power, pos), pos));
      else b.body.push({ k: 'if', branches: [{ cond: power, body: [assign(target, lit(cell.mode === 'set', pos), pos)] }], otherwise: [], pos });
      return power;
    }
    case 'fb': {
      const known = instances.get(cell.instance.toUpperCase());
      if (known && known !== cell.type) fail(`«${cell.instance}» ya es un ${known}: cada instancia es de un solo tipo.`, pos, id);
      if (!known) {
        instances.set(cell.instance.toUpperCase(), cell.type);
        b.declare(cell.instance, cell.type, pos);
      }
      if (cell.preset.trim() === '') fail(`Falta la preselección de ${cell.instance} (${cell.type === 'CTU' || cell.type === 'CTD' ? 'por ejemplo 5' : 'por ejemplo T#5s'}).`, pos, id);
      const preset = parseIn(cell.preset, pos, id);
      const reset = cell.reset?.trim() ? operand(cell.reset, pos, id) : lit(false, pos);
      if (cell.type === 'CTU') b.body.push(call(cell.instance, [arg('CU', power, pos), arg('R', reset, pos), arg('PV', preset, pos)], pos));
      else if (cell.type === 'CTD') b.body.push(call(cell.instance, [arg('CD', power, pos), arg('LD', reset, pos), arg('PV', preset, pos)], pos));
      else b.body.push(call(cell.instance, [arg('IN', power, pos), arg('PT', preset, pos)], pos));
      return ref(cell.instance, pos, 'Q');
    }
  }
}
