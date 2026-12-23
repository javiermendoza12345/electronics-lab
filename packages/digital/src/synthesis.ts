import { bitOf, simplify, type Cell, type Group, type Literal } from './karnaugh.js';

/** De una tabla de verdad a las compuertas de dos entradas que la cumplen. */

export type SynthesisStyle =
  /** Suma de productos con AND, OR y NOT: agrupa los 1. */
  | 'sop'
  /** Producto de sumas con AND, OR y NOT: agrupa los 0. */
  | 'pos'
  /** Suma de productos solo con NAND. */
  | 'nand'
  /** Producto de sumas solo con NOR. */
  | 'nor';

export type Equation =
  | { readonly kind: 'constant'; readonly value: 0 | 1 }
  /** Suma de productos: cada término es una AND de literales. */
  | { readonly kind: 'sop'; readonly terms: readonly (readonly Literal[])[] }
  /** Producto de sumas: cada término es una OR de literales. */
  | { readonly kind: 'pos'; readonly terms: readonly (readonly Literal[])[] }
  | { readonly kind: 'xor'; readonly variables: readonly number[]; readonly negated: boolean };

export type SynthesisOp = 'AND' | 'OR' | 'NOT' | 'NAND' | 'NOR' | 'XOR' | 'XNOR';

export type LogicNode =
  | { readonly kind: 'input'; readonly variable: number }
  /** Un 0 fijo, para las funciones constantes. */
  | { readonly kind: 'zero' }
  | { readonly kind: 'gate'; readonly op: SynthesisOp; readonly from: readonly number[] };

export interface SynthesizedOutput {
  /** Grupos del mapa: de unos ('sop', 'nand') o de ceros ('pos', 'nor'). */
  readonly groups: readonly Group[];
  readonly equation: Equation;
  /** Nodo que da la salida. */
  readonly node: number;
}

export interface Synthesis {
  readonly outputs: readonly SynthesizedOutput[];
  /** Nodos en orden: cada uno solo usa los anteriores. Las salidas comparten los que coinciden. */
  readonly nodes: readonly LogicNode[];
  readonly gates: number;
}

/** Valor que se agrupa en el mapa con cada estilo. */
export const groupedValue = (style: SynthesisStyle): 0 | 1 => (style === 'sop' || style === 'nand' ? 1 : 0);

/** Crea nodos sin repetir los que ya existen. */
class Network {
  readonly nodes: LogicNode[] = [];
  private readonly known = new Map<string, number>();

  constructor(private readonly style: SynthesisStyle) {}

  private add(node: LogicNode): number {
    const id = JSON.stringify(node);
    const existing = this.known.get(id);
    if (existing !== undefined) return existing;
    this.known.set(id, this.nodes.length);
    return this.nodes.push(node) - 1;
  }

  input = (variable: number): number => this.add({ kind: 'input', variable });
  zero = (): number => this.add({ kind: 'zero' });
  gate = (op: SynthesisOp, a: number, b: number): number => this.add({ kind: 'gate', op, from: a <= b ? [a, b] : [b, a] });

  not(a: number): number {
    const node = this.nodes[a];
    // Dos negaciones seguidas se anulan.
    if (node?.kind === 'gate' && (node.op === 'NOT' || ((node.op === 'NAND' || node.op === 'NOR') && node.from[0] === node.from[1]))) return node.from[0] ?? a;
    if (this.style === 'nand') return this.gate('NAND', a, a);
    if (this.style === 'nor') return this.gate('NOR', a, a);
    return this.add({ kind: 'gate', op: 'NOT', from: [a] });
  }

  and = (a: number, b: number): number => {
    if (this.style === 'nand') return this.not(this.gate('NAND', a, b));
    if (this.style === 'nor') return this.gate('NOR', this.not(a), this.not(b));
    return this.gate('AND', a, b);
  };

  or = (a: number, b: number): number => {
    if (this.style === 'nand') return this.gate('NAND', this.not(a), this.not(b));
    if (this.style === 'nor') return this.not(this.gate('NOR', a, b));
    return this.gate('OR', a, b);
  };

  literal = (l: Literal): number => (l.negated ? this.not(this.input(l.variable)) : this.input(l.variable));

  /** Une varios nodos de dos en dos, con los menos niveles posibles. */
  tree(items: readonly number[], join: (a: number, b: number) => number): number {
    let level = [...items];
    while (level.length > 1) {
      const next: number[] = [];
      for (let i = 0; i < level.length; i += 2) {
        const a = level[i] ?? 0;
        const b = level[i + 1];
        next.push(b === undefined ? a : join(a, b));
      }
      level = next;
    }
    return level[0] ?? this.zero();
  }

  build(eq: Equation): number {
    switch (eq.kind) {
      case 'constant':
        return eq.value === 0 ? this.zero() : this.not(this.zero());
      case 'sop':
        return this.tree(eq.terms.map((term) => this.tree(term.map(this.literal), this.and)), this.or);
      case 'pos':
        return this.tree(eq.terms.map((term) => this.tree(term.map(this.literal), this.or)), this.and);
      case 'xor': {
        const inputs = eq.variables.map(this.input);
        const last = inputs.pop() ?? this.zero();
        return this.gate(eq.negated ? 'XNOR' : 'XOR', this.tree(inputs, (a, b) => this.gate('XOR', a, b)), last);
      }
    }
  }
}

/** XOR o XNOR de varias variables que cumple la tabla, o undefined si no es una. */
function parity(cells: readonly Cell[]): Extract<Equation, { kind: 'xor' }> | undefined {
  const variables = Math.log2(cells.length);
  const subsets = Array.from({ length: 1 << variables }, (_, mask) => Array.from({ length: variables }, (_v, i) => i).filter((i) => (mask >> i) & 1))
    .filter((s) => s.length >= 2)
    .sort((a, b) => a.length - b.length);
  for (const subset of subsets) {
    for (const negated of [false, true]) {
      const odd = (row: number): number => subset.reduce((n, v) => n ^ bitOf(row, v, variables), negated ? 1 : 0);
      if (cells.every((c, row) => c === 'X' || c === odd(row))) return { kind: 'xor', variables: subset, negated };
    }
  }
  return undefined;
}

function equationOf(cells: readonly Cell[], groups: readonly Group[], style: SynthesisStyle, useXor: boolean): Equation {
  const target = groupedValue(style);
  const other = target === 1 ? 0 : 1;
  if (groups.length === 0) return { kind: 'constant', value: other };
  if (groups.some((g) => g.literals.length === 0)) return { kind: 'constant', value: target };
  // En un grupo de ceros la suma lleva cada variable al revés: vale 0 justo en esas celdas.
  const eq: Equation = target === 1 ? { kind: 'sop', terms: groups.map((g) => g.literals) } : { kind: 'pos', terms: groups.map((g) => g.literals.map((l) => ({ ...l, negated: !l.negated }))) };
  const xor = useXor && (style === 'sop' || style === 'pos') ? parity(cells) : undefined;
  return xor && gatesOf(xor, style) < gatesOf(eq, style) ? xor : eq;
}

function gatesOf(eq: Equation, style: SynthesisStyle): number {
  const net = new Network(style);
  return prune(net.nodes, [net.build(eq)]).nodes.filter((n) => n.kind === 'gate').length;
}

/** Quita los nodos que ninguna salida usa. */
function prune(nodes: readonly LogicNode[], outputs: readonly number[]): { nodes: LogicNode[]; outputs: number[] } {
  const used = new Set(outputs);
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i];
    if (used.has(i) && node?.kind === 'gate') node.from.forEach((f) => used.add(f));
  }
  const renumbered = new Map<number, number>();
  const kept: LogicNode[] = [];
  nodes.forEach((node, i) => {
    if (!used.has(i)) return;
    renumbered.set(i, kept.length);
    kept.push(node.kind === 'gate' ? { ...node, from: node.from.map((f) => renumbered.get(f) ?? 0) } : node);
  });
  return { nodes: kept, outputs: outputs.map((o) => renumbered.get(o) ?? 0) };
}

/** Simplifica cada columna de salida y construye una red de compuertas común para todas. */
export function synthesize(columns: readonly (readonly Cell[])[], style: SynthesisStyle, useXor = true): Synthesis {
  const net = new Network(style);
  const solved = columns.map((cells) => {
    const groups = simplify(cells, groupedValue(style));
    const equation = equationOf(cells, groups, style, useXor);
    return { groups, equation, node: net.build(equation) };
  });
  const { nodes, outputs } = prune(net.nodes, solved.map((s) => s.node));
  return { outputs: solved.map((s, i) => ({ ...s, node: outputs[i] ?? 0 })), nodes, gates: nodes.filter((n) => n.kind === 'gate').length };
}

/** Ecuación como texto, con ′ para la negación: «A·B′ + C». */
export function equationText(eq: Equation, names: readonly string[]): string {
  const literal = (l: Literal): string => `${names[l.variable] ?? '?'}${l.negated ? '′' : ''}`;
  switch (eq.kind) {
    case 'constant':
      return String(eq.value);
    case 'sop':
      return eq.terms.map((term) => term.map(literal).join('·')).join(' + ');
    case 'pos':
      return eq.terms.map((term) => (term.length > 1 && eq.terms.length > 1 ? `(${term.map(literal).join(' + ')})` : term.map(literal).join(' + '))).join('·');
    case 'xor': {
      const body = eq.variables.map((v) => names[v] ?? '?').join(' ⊕ ');
      return eq.negated ? `(${body})′` : body;
    }
  }
}
