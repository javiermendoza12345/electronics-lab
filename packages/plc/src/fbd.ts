import type { FbdBlock, FbdBlockType, FbdWire, PlcVariableDecl } from '@elab/schema';
import type { BinaryOp, Expr } from './ast.js';
import { PlcCompileError, fail, type PlcDiagnostic } from './diagnostics.js';
import { FB_TYPES } from './fb.js';
import { AstBuilder, arg, assign, bin, call, not, operand, parseIn, ref } from './generated.js';
import type { CompiledGraphical } from './ladder.js';

export interface FbdPins {
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
}

const BINARY: Partial<Record<FbdBlockType, BinaryOp>> = {
  AND: 'AND',
  OR: 'OR',
  XOR: 'XOR',
  GT: '>',
  GE: '>=',
  LT: '<',
  LE: '<=',
  EQ: '=',
  NE: '<>',
  ADD: '+',
  SUB: '-',
  MUL: '*',
  DIV: '/',
};

/** Entradas de bloques de función que hay que conectar (las demás valen 0 si se dejan libres). */
const REQUIRED_FB_INPUTS = new Set(['IN', 'PT', 'PV', 'CU', 'CD', 'CLK', 'S', 'S1']);

/** Pines de cada tipo de bloque, en el orden en que se dibujan. */
export function fbdPins(type: FbdBlockType): FbdPins {
  if (type === 'input') return { inputs: [], outputs: ['OUT'] };
  if (type === 'output') return { inputs: ['IN'], outputs: [] };
  if (type === 'NOT') return { inputs: ['IN'], outputs: ['OUT'] };
  if (type === 'SEL') return { inputs: ['G', 'IN0', 'IN1'], outputs: ['OUT'] };
  const fb = FB_TYPES.get(type);
  if (fb) {
    return { inputs: fb.fields.filter((f) => f.dir === 'in').map((f) => f.name), outputs: fb.fields.filter((f) => f.dir === 'out').map((f) => f.name) };
  }
  return { inputs: ['IN1', 'IN2'], outputs: ['OUT'] };
}

export const isFbdFunctionBlock = (type: FbdBlockType): boolean => FB_TYPES.has(type);

const elementOfBlock = (id: string): string => `b:${id}`;

/**
 * Compila un diagrama de bloques de función. Las compuertas, comparadores y operaciones se
 * convierten en expresiones; los bloques de función y las salidas, en sentencias que se
 * ordenan según sus dependencias. Una realimentación solo se admite a través de un bloque
 * de función (lee su salida del ciclo anterior); entre compuertas es un error.
 */
export function compileFbd(variables: readonly PlcVariableDecl[], blocks: readonly FbdBlock[], wires: readonly FbdWire[]): CompiledGraphical {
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

  const byId = new Map(blocks.map((x) => [x.id, x]));
  /** Origen de cada entrada: «bloque.pin» → pin de salida que la alimenta. */
  const sources = new Map<string, { block: FbdBlock; pin: string }>();
  for (const w of wires) {
    const from = byId.get(w.from.block);
    const to = byId.get(w.to.block);
    if (!from || !to) continue;
    const key = `${w.to.block}.${w.to.pin}`;
    if (sources.has(key)) {
      collect(() => fail(`La entrada ${w.to.pin} tiene dos conexiones: una entrada solo puede venir de una salida.`, b.at(elementOfBlock(to.id)), elementOfBlock(to.id)));
      continue;
    }
    sources.set(key, { block: from, pin: w.from.pin });
  }

  for (const blk of blocks) {
    if (isFbdFunctionBlock(blk.type)) collect(() => {
      const pos = b.at(elementOfBlock(blk.id));
      if (!blk.instance) fail(`El bloque ${blk.type} necesita un nombre de instancia.`, pos, elementOfBlock(blk.id));
      b.declare(blk.instance ?? '', blk.type, pos);
    });
  }

  const exprOf = (blk: FbdBlock, pin: string, visiting: Set<string>): Expr => {
    const el = elementOfBlock(blk.id);
    const pos = b.at(el);
    if (isFbdFunctionBlock(blk.type)) return ref(blk.instance ?? '', pos, pin);
    if (blk.type === 'input') {
      if (!blk.operand?.trim()) fail('Falta la variable, dirección o constante de la entrada.', pos, el);
      return parseIn(blk.operand ?? '', pos, el);
    }
    if (visiting.has(blk.id)) fail('Realimentación entre bloques sin memoria: pasa la señal por una variable o un bloque de función.', pos, el);
    visiting.add(blk.id);
    const input = (name: string): Expr => {
      const src = sources.get(`${blk.id}.${name}`);
      if (!src) return fail(`La entrada ${name} de ${blk.type} no está conectada.`, pos, el);
      return exprOf(src.block, src.pin, visiting);
    };
    let e: Expr;
    if (blk.type === 'NOT') e = not(input('IN'), pos);
    else if (blk.type === 'SEL') e = { k: 'call', name: 'SEL', args: [input('G'), input('IN0'), input('IN1')], pos };
    else {
      const op = BINARY[blk.type];
      if (!op) return fail(`Bloque desconocido ${blk.type}.`, pos, el);
      e = bin(op, input('IN1'), input('IN2'), pos);
    }
    visiting.delete(blk.id);
    return e;
  };

  for (const blk of executionOrder(blocks, sources)) {
    collect(() => {
      const el = elementOfBlock(blk.id);
      const pos = b.at(el);
      if (blk.type === 'output') {
        const src = sources.get(`${blk.id}.IN`);
        if (!src) fail('La salida no está conectada.', pos, el);
        if (!blk.operand?.trim()) fail('Falta la variable o la dirección de la salida.', pos, el);
        b.body.push(assign(operand(blk.operand ?? '', pos, el), exprOf(src?.block as FbdBlock, src?.pin ?? '', new Set()), pos));
        return;
      }
      const args = fbdPins(blk.type).inputs.flatMap((name) => {
        const src = sources.get(`${blk.id}.${name}`);
        if (!src) {
          if (REQUIRED_FB_INPUTS.has(name)) fail(`La entrada ${name} de ${blk.instance ?? blk.type} no está conectada.`, pos, el);
          return [];
        }
        return [arg(name, exprOf(src.block, src.pin, new Set()), pos)];
      });
      b.body.push(call(blk.instance ?? '', args, pos));
    });
  }
  if (errors.length > 0) throw new PlcCompileError(errors);
  return { program: b.compile('FBD'), elementOf: (line) => b.elementOf(line) };
}

/**
 * Orden de ejecución de los bloques de función y las salidas: cada uno después de los
 * bloques de función de los que depende. Si hay un ciclo, se rompe por el bloque situado más
 * arriba y a la izquierda, que lee la salida del ciclo anterior.
 */
function executionOrder(blocks: readonly FbdBlock[], sources: ReadonlyMap<string, { block: FbdBlock; pin: string }>): FbdBlock[] {
  const statements = blocks.filter((x) => x.type === 'output' || isFbdFunctionBlock(x.type));
  const layout = (a: FbdBlock, c: FbdBlock) => a.y - c.y || a.x - c.x || a.id.localeCompare(c.id);
  /** Bloques de función de los que depende cada sentencia, atravesando compuertas. */
  const deps = new Map<string, Set<string>>();
  for (const s of statements) {
    const found = new Set<string>();
    const seen = new Set<string>();
    const walk = (blk: FbdBlock) => {
      for (const pin of fbdPins(blk.type).inputs) {
        const src = sources.get(`${blk.id}.${pin}`);
        if (!src || seen.has(src.block.id)) continue;
        seen.add(src.block.id);
        if (isFbdFunctionBlock(src.block.type)) found.add(src.block.id);
        else walk(src.block);
      }
    };
    walk(s);
    found.delete(s.id);
    deps.set(s.id, found);
  }
  const done = new Set<string>();
  const order: FbdBlock[] = [];
  const pending = [...statements].sort(layout);
  while (pending.length > 0) {
    const ready = pending.findIndex((s) => [...(deps.get(s.id) ?? [])].every((d) => done.has(d)));
    const [next] = pending.splice(ready < 0 ? 0 : ready, 1);
    if (!next) break;
    done.add(next.id);
    order.push(next);
  }
  return order;
}
