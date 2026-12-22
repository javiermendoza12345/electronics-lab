/**
 * Simplificación de funciones lógicas como en un mapa de Karnaugh. Con 4 variables hay como
 * mucho 81 grupos posibles, así que se prueban todos y la cubierta mínima se busca de forma
 * exacta: el resultado es siempre el óptimo, no una aproximación.
 */

/** Valor de una celda; 'X' es una combinación que no importa. */
export type Cell = 0 | 1 | 'X';

/** Un mapa de Karnaugh se lee bien hasta 4 variables. */
export const MAX_MAP_INPUTS = 4;

export interface Literal {
  /** Índice de la variable; la 0 es el bit más significativo de la fila. */
  readonly variable: number;
  readonly negated: boolean;
}

/** Grupo de 1, 2, 4, 8 o 16 celdas vecinas. */
export interface Group {
  /** Filas de la tabla que abarca, en orden. */
  readonly cells: readonly number[];
  /** Variables que no cambian dentro del grupo, con el valor que tienen en él (negada = 0). */
  readonly literals: readonly Literal[];
  /** Es el único grupo que cubre alguna de sus celdas. */
  readonly essential: boolean;
}

/** Grupos máximos de celdas `target`, ayudándose de las que no importan. */
function primeGroups(cells: readonly Cell[], variables: number, target: 0 | 1): Omit<Group, 'essential'>[] {
  const all: Omit<Group, 'essential'>[] = [];
  // Cada variable vale 0, 1 o «no importa»: 3^n combinaciones.
  for (let code = 0; code < 3 ** variables; code++) {
    const literals: Literal[] = [];
    for (let v = 0, rest = code; v < variables; v++, rest = Math.floor(rest / 3)) if (rest % 3 !== 2) literals.push({ variable: v, negated: rest % 3 === 0 });
    const inside = cells.flatMap((_, row) => (literals.every((l) => bitOf(row, l.variable, variables) === (l.negated ? 0 : 1)) ? [row] : []));
    if (inside.every((r) => cells[r] === target || cells[r] === 'X') && inside.some((r) => cells[r] === target)) all.push({ cells: inside, literals });
  }
  return all
    .filter((g) => !all.some((o) => o.cells.length > g.cells.length && g.cells.every((r) => o.cells.includes(r))))
    .sort((a, b) => b.cells.length - a.cells.length || (a.cells[0] ?? 0) - (b.cells[0] ?? 0) || (a.cells[1] ?? 0) - (b.cells[1] ?? 0));
}

/** Valor de una variable en una fila de la tabla de verdad. */
export const bitOf = (row: number, variable: number, variables: number): 0 | 1 => (((row >> (variables - 1 - variable)) & 1) === 1 ? 1 : 0);

/** Menos grupos y, a igualdad, menos literales. */
export function simplify(cells: readonly Cell[], target: 0 | 1 = 1): Group[] {
  const variables = Math.log2(cells.length);
  if (!Number.isInteger(variables) || variables < 1 || variables > MAX_MAP_INPUTS) throw new RangeError(`${cells.length} celdas`);
  const primes = primeGroups(cells, variables, target);
  const wanted = cells.flatMap((c, row) => (c === target ? [row] : []));
  const coverers = new Map(wanted.map((row) => [row, primes.filter((g) => g.cells.includes(row))]));
  const essential = new Set([...coverers.values()].flatMap((list) => (list.length === 1 ? list : [])));

  const cost = (groups: readonly { readonly literals: readonly Literal[] }[]): number => groups.reduce((sum, g) => sum + 100 + g.literals.length, 0);
  let best: Omit<Group, 'essential'>[] = [];
  let bestCost = Infinity;
  const search = (chosen: Omit<Group, 'essential'>[]): void => {
    if (cost(chosen) >= bestCost) return;
    const missing = wanted.filter((row) => !chosen.some((g) => g.cells.includes(row)));
    if (missing.length === 0) {
      best = chosen;
      bestCost = cost(chosen);
      return;
    }
    // La celda con menos opciones primero: poda antes.
    const options = missing.map((row) => coverers.get(row) ?? []).reduce((a, b) => (b.length < a.length ? b : a));
    for (const g of options) search([...chosen, g]);
  };
  search([...essential]);
  return primes.filter((g) => best.includes(g)).map((g) => ({ ...g, essential: essential.has(g) }));
}
