import { DenseSystem, RELATIVE_PIVOT, type LinearSystem } from './linear.js';

/**
 * Al elegir el orden de eliminación, un pivote vale si no es menor que esta fracción del
 * mayor de su columna: deja margen para escoger el que menos relleno produce.
 */
const PIVOT_THRESHOLD = 0.1;
/**
 * Al reutilizar un orden con otros valores, multiplicador (escalado) a partir del cual el
 * orden ya no es estable y se busca otro.
 */
const MAX_MULTIPLIER = 100;

/** Factorización LU con el orden de eliminación ya decidido; los valores cambian, la forma no. */
interface Factors {
  /** Fila y columna originales de cada pivote. */
  readonly rows: Int32Array;
  readonly cols: Int32Array;
  /** Por filas, en el orden de los pivotes: primero L (sin la diagonal), después U sin ella. */
  readonly start: Int32Array;
  readonly split: Int32Array;
  readonly index: Int32Array;
  readonly value: Float64Array;
  readonly pivot: Float64Array;
  /** Posiciones de la matriz de cada fila y la columna (ya permutada) a la que van. */
  readonly inStart: Int32Array;
  readonly inSlot: Int32Array;
  readonly inCol: Int32Array;
}

/**
 * Sistema lineal disperso A·x = b para circuitos grandes. En un circuito cada nodo toca
 * unas pocas piezas, así que casi toda la matriz son ceros y el coste crece casi en
 * proporción al tamaño, no con su cubo como en {@link DenseSystem}.
 *
 * - La primera vez se elige el orden de eliminación (criterio de Markowitz con umbral, como
 *   el Sparse 1.3 de SPICE). Las siguientes solo se recalculan los valores, y si la matriz
 *   no ha cambiado (circuito lineal con paso fijo) ni eso.
 * - Si la matriz parece singular, decide el sistema denso: el diagnóstico es el mismo.
 */
export class SparseSystem implements LinearSystem {
  readonly size: number;
  readonly #b: Float64Array;
  /** Posición de cada elemento distinto de cero, por fila·n + columna. */
  readonly #slots = new Map<number, number>();
  #row: number[] = [];
  #col: number[] = [];
  #a = new Float64Array(64);
  /**
   * Posiciones de la última pasada, en orden de llamada. El circuito se estampa siempre en
   * el mismo orden, así que casi siempre se acierta sin buscar en el mapa.
   */
  #trace: number[] = [];
  #cursor = 0;
  #factors: Factors | null = null;
  /** Valores con los que se calcularon los factores actuales, o null si no valen. */
  #factored: Float64Array | null = null;
  readonly #scale: Float64Array;
  readonly #work: Float64Array;

  constructor(size: number) {
    this.size = size;
    this.#b = new Float64Array(size);
    this.#scale = new Float64Array(size);
    this.#work = new Float64Array(size);
  }

  clear(): void {
    this.#a.fill(0);
    this.#b.fill(0);
    this.#cursor = 0;
  }

  add(row: number, col: number, value: number): void {
    if (row < 0 || col < 0) return;
    const i = this.#cursor++;
    let slot = this.#trace[i] ?? -1;
    if (slot < 0 || this.#row[slot] !== row || this.#col[slot] !== col) {
      slot = this.#slot(row, col);
      this.#trace[i] = slot;
    }
    this.#a[slot] = (this.#a[slot] ?? 0) + value;
  }

  addRhs(row: number, value: number): void {
    if (row >= 0) this.#b[row] = (this.#b[row] ?? 0) + value;
  }

  #slot(row: number, col: number): number {
    const k = row * this.size + col;
    const known = this.#slots.get(k);
    if (known !== undefined) return known;
    const slot = this.#row.length;
    this.#slots.set(k, slot);
    this.#row.push(row);
    this.#col.push(col);
    if (slot >= this.#a.length) {
      const bigger = new Float64Array(this.#a.length * 2);
      bigger.set(this.#a);
      this.#a = bigger;
    }
    // La forma de la matriz ha cambiado: el orden anterior no la cubre.
    this.#factors = null;
    this.#factored = null;
    return slot;
  }

  solve(): Float64Array {
    if (!this.#factorize()) return this.#dense();
    return this.#substitute();
  }

  /** Deja los factores al día. Devuelve false si la matriz parece singular. */
  #factorize(): boolean {
    const used = this.#row.length;
    if (this.#factors && this.#factored && sameValues(this.#a, this.#factored, used)) return true;
    this.#factored = null;
    if (!this.#rescale()) return false;
    if (!this.#factors || !this.#refactor(this.#factors)) {
      this.#factors = this.#order();
      if (!this.#factors || !this.#refactor(this.#factors)) {
        this.#factors = null;
        return false;
      }
    }
    this.#factored = this.#a.slice(0, used);
    return true;
  }

  /** Mayor valor absoluto de cada fila; false si alguna está vacía. */
  #rescale(): boolean {
    const scale = this.#scale.fill(0);
    for (let s = 0; s < this.#row.length; s++) {
      const r = this.#row[s] ?? 0;
      const v = Math.abs(this.#a[s] ?? 0);
      if (v > (scale[r] ?? 0)) scale[r] = v;
    }
    return !scale.includes(0);
  }

  /** Recalcula L y U con el orden ya elegido. Devuelve false si un pivote ya no sirve. */
  #refactor(f: Factors): boolean {
    const { start, split, index, value, pivot, inStart, inSlot, inCol, rows } = f;
    const a = this.#a;
    const w = this.#work;
    const scale = this.#scale;
    for (let i = 0; i < this.size; i++) {
      const from = start[i] ?? 0;
      const mid = split[i] ?? 0;
      const to = start[i + 1] ?? 0;
      for (let p = from; p < to; p++) w[index[p] ?? 0] = 0;
      w[i] = 0;
      for (let p = inStart[i] ?? 0, end = inStart[i + 1] ?? 0; p < end; p++) w[inCol[p] ?? 0] = a[inSlot[p] ?? 0] ?? 0;
      const rowScale = scale[rows[i] ?? 0] ?? 1;
      for (let p = from; p < mid; p++) {
        const k = index[p] ?? 0;
        const m = (w[k] ?? 0) / (pivot[k] ?? 1);
        value[p] = m;
        if (m === 0) continue;
        if (Math.abs(m) * (scale[rows[k] ?? 0] ?? 1) > MAX_MULTIPLIER * rowScale) return false;
        for (let q = split[k] ?? 0, end = start[k + 1] ?? 0; q < end; q++) {
          const c = index[q] ?? 0;
          w[c] = (w[c] ?? 0) - m * (value[q] ?? 0);
        }
      }
      for (let p = mid; p < to; p++) value[p] = w[index[p] ?? 0] ?? 0;
      const d = w[i] ?? 0;
      // Con la comparación al revés, un NaN también se rechaza.
      if (!(Math.abs(d) > RELATIVE_PIVOT * rowScale)) return false;
      pivot[i] = d;
    }
    return true;
  }

  #substitute(): Float64Array {
    const f = this.#factors;
    const n = this.size;
    const x = new Float64Array(n);
    if (!f) return x;
    const { start, split, index, value, pivot, rows, cols } = f;
    const y = this.#work;
    for (let i = 0; i < n; i++) {
      let s = this.#b[rows[i] ?? 0] ?? 0;
      for (let p = start[i] ?? 0, end = split[i] ?? 0; p < end; p++) s -= (value[p] ?? 0) * (y[index[p] ?? 0] ?? 0);
      y[i] = s;
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = y[i] ?? 0;
      for (let p = split[i] ?? 0, end = start[i + 1] ?? 0; p < end; p++) s -= (value[p] ?? 0) * (y[index[p] ?? 0] ?? 0);
      y[i] = s / (pivot[i] ?? 1);
      x[cols[i] ?? 0] = y[i] ?? 0;
    }
    return x;
  }

  /**
   * Elige el orden de eliminación con los valores actuales: en cada paso, entre los pivotes
   * estables, el que menos elementos nuevos crea ((filas − 1)·(columnas − 1) mínimo).
   */
  #order(): Factors | null {
    const n = this.size;
    const rows: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
    const cols: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    for (let s = 0; s < this.#row.length; s++) {
      const r = this.#row[s] ?? 0;
      const c = this.#col[s] ?? 0;
      rows[r]?.set(c, this.#a[s] ?? 0);
      cols[c]?.add(r);
    }
    const pivotRow = new Int32Array(n);
    const pivotCol = new Int32Array(n);
    const lower: number[][] = Array.from({ length: n }, () => []);
    const upper: number[][] = [];
    const pending = new ColumnQueue(cols);

    for (let k = 0; k < n; k++) {
      const best = this.#choosePivot(rows, cols, pending);
      if (!best) return null;
      const { row: pr, col: pc } = best;
      pivotRow[k] = pr;
      pivotCol[k] = pc;
      const pivots = rows[pr] ?? new Map<number, number>();
      const pv = pivots.get(pc) ?? 1;
      pending.remove(pc);
      pivots.delete(pc);
      cols[pc]?.delete(pr);
      for (const c of pivots.keys()) cols[c]?.delete(pr);
      for (const r of cols[pc] ?? []) {
        const target = rows[r];
        if (!target) continue;
        const m = (target.get(pc) ?? 0) / pv;
        target.delete(pc);
        lower[r]?.push(k);
        // Los ceros también cuentan como relleno: con otros valores dejarán de serlo.
        for (const [c, v] of pivots) {
          const old = target.get(c);
          if (old === undefined) cols[c]?.add(r);
          target.set(c, (old ?? 0) - m * v);
        }
      }
      for (const c of pivots.keys()) pending.update(c);
      upper.push([...pivots.keys()]);
    }
    return this.#layout(pivotRow, pivotCol, lower, upper);
  }

  /** Mejor pivote entre unas pocas columnas de las más vacías. */
  #choosePivot(rows: readonly Map<number, number>[], cols: readonly Set<number>[], pending: ColumnQueue): { row: number; col: number } | null {
    let best: { row: number; col: number } | null = null;
    let bestCost = Infinity;
    let bestSize = 0;
    let seen = 0;
    for (const col of pending) {
      const members = cols[col] ?? new Set<number>();
      // Las columnas llegan de menos a más elementos: ninguna posterior puede mejorarlo.
      if (best && (seen >= SEARCH_COLUMNS || bestCost <= (members.size - 1) ** 2)) break;
      const scaled = (r: number): number => Math.abs(rows[r]?.get(col) ?? 0) / (this.#scale[r] ?? 1);
      let max = 0;
      for (const r of members) max = Math.max(max, scaled(r));
      if (!(max > RELATIVE_PIVOT)) continue;
      seen++;
      for (const r of members) {
        const size = scaled(r);
        if (size < PIVOT_THRESHOLD * max) continue;
        const cost = ((rows[r]?.size ?? 1) - 1) * (members.size - 1);
        if (cost < bestCost || (cost === bestCost && size > bestSize)) {
          best = { row: r, col };
          bestCost = cost;
          bestSize = size;
        }
      }
    }
    return best;
  }

  /** Pasa el orden elegido a vectores contiguos, que es con lo que se trabaja después. */
  #layout(rows: Int32Array, cols: Int32Array, lower: readonly number[][], upper: readonly number[][]): Factors {
    const n = this.size;
    const rowAt = new Int32Array(n);
    const colAt = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      rowAt[rows[k] ?? 0] = k;
      colAt[cols[k] ?? 0] = k;
    }
    const start = new Int32Array(n + 1);
    const split = new Int32Array(n);
    const index: number[] = [];
    for (let i = 0; i < n; i++) {
      // `lower` ya sale en orden creciente de pivote, que es como hay que eliminarlo.
      for (const k of lower[rows[i] ?? 0] ?? []) index.push(k);
      split[i] = index.length;
      for (const c of upper[i] ?? []) index.push(colAt[c] ?? 0);
      start[i + 1] = index.length;
    }
    const slots: number[][] = Array.from({ length: n }, () => []);
    for (let s = 0; s < this.#row.length; s++) slots[rowAt[this.#row[s] ?? 0] ?? 0]?.push(s);
    const inStart = new Int32Array(n + 1);
    slots.forEach((list, i) => (inStart[i + 1] = (inStart[i] ?? 0) + list.length));
    const inSlot = Int32Array.from(slots.flat());
    return {
      rows,
      cols,
      start,
      split,
      index: Int32Array.from(index),
      value: new Float64Array(index.length),
      pivot: new Float64Array(n),
      inStart,
      inSlot,
      inCol: inSlot.map((s) => colAt[this.#col[s] ?? 0] ?? 0),
    };
  }

  /** Resuelve con el sistema denso, que lanza SingularMatrixError si no hay solución única. */
  #dense(): Float64Array {
    const dense = new DenseSystem(this.size);
    for (let s = 0; s < this.#row.length; s++) dense.add(this.#row[s] ?? 0, this.#col[s] ?? 0, this.#a[s] ?? 0);
    for (let i = 0; i < this.size; i++) dense.addRhs(i, this.#b[i] ?? 0);
    return dense.solve();
  }
}

/** Columnas con pivote válido que se comparan en cada paso (como en Sparse y MA28). */
const SEARCH_COLUMNS = 4;

/** Columnas pendientes de eliminar, recorridas de menos a más elementos. */
class ColumnQueue implements Iterable<number> {
  readonly #buckets: Set<number>[] = [];
  readonly #size: Int32Array;

  constructor(readonly cols: readonly ReadonlySet<number>[]) {
    this.#size = new Int32Array(cols.length).fill(-1);
    cols.forEach((_, c) => this.update(c));
  }

  update(col: number): void {
    const size = this.cols[col]?.size ?? 0;
    if (this.#size[col] === size) return;
    this.remove(col);
    this.#size[col] = size;
    while (this.#buckets.length <= size) this.#buckets.push(new Set());
    this.#buckets[size]?.add(col);
  }

  remove(col: number): void {
    this.#buckets[this.#size[col] ?? -1]?.delete(col);
    this.#size[col] = -1;
  }

  *[Symbol.iterator](): Iterator<number> {
    for (const bucket of this.#buckets) yield* bucket;
  }
}

function sameValues(a: Float64Array, b: Float64Array, n: number): boolean {
  if (b.length !== n) return false;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}
