/** Pivote mínimo, relativo a la escala de su fila, por debajo del cual la matriz es singular. */
export const RELATIVE_PIVOT = 1e-13;

/** Sistema lineal A·x = b que el solver llena elemento a elemento en cada iteración. */
export interface LinearSystem {
  readonly size: number;
  clear(): void;
  /** Suma a A[row][col]; los índices negativos (tierra) se ignoran. */
  add(row: number, col: number, value: number): void;
  addRhs(row: number, value: number): void;
  /** Resuelve sin modificar el sistema. Lanza SingularMatrixError si no tiene solución única. */
  solve(): Float64Array;
}

/**
 * Sistema lineal denso A·x = b resuelto por eliminación gaussiana con pivoteo parcial.
 * Para circuitos pequeños (pocas decenas de nodos) es más rápido que una matriz
 * dispersa; para los grandes, ver SparseSystem.
 */
export class DenseSystem implements LinearSystem {
  readonly size: number;
  readonly a: Float64Array;
  readonly b: Float64Array;

  constructor(size: number) {
    this.size = size;
    this.a = new Float64Array(size * size);
    this.b = new Float64Array(size);
  }

  clear(): void {
    this.a.fill(0);
    this.b.fill(0);
  }

  /** Suma a A[row][col]; los índices negativos (tierra) se ignoran. */
  add(row: number, col: number, value: number): void {
    if (row >= 0 && col >= 0) this.a[row * this.size + col] = (this.a[row * this.size + col] ?? 0) + value;
  }

  addRhs(row: number, value: number): void {
    if (row >= 0) this.b[row] = (this.b[row] ?? 0) + value;
  }

  /** Resuelve sin modificar el sistema. Lanza SingularMatrixError si no tiene solución única. */
  solve(): Float64Array {
    const n = this.size;
    const a = this.a.slice();
    const x = this.b.slice();
    // Pivoteo parcial escalado: cada fila se compara con su propia escala, así una red
    // aislada que solo tiene GMIN (1e-12) no se confunde con una fila singular aunque
    // otras filas lleven conductancias enormes (paso inicial del transitorio).
    const rowScale = new Float64Array(n);
    for (let r = 0; r < n; r++) {
      let m = 0;
      for (let c = 0; c < n; c++) m = Math.max(m, Math.abs(a[r * n + c] ?? 0));
      if (m === 0) throw new SingularMatrixError(r);
      rowScale[r] = m;
    }

    for (let k = 0; k < n; k++) {
      let p = k;
      let best = Math.abs(a[k * n + k] ?? 0) / (rowScale[k] ?? 1);
      for (let r = k + 1; r < n; r++) {
        const v = Math.abs(a[r * n + k] ?? 0) / (rowScale[r] ?? 1);
        if (v > best) {
          best = v;
          p = r;
        }
      }
      if (best <= RELATIVE_PIVOT) throw new SingularMatrixError(k);
      if (p !== k) {
        for (let c = k; c < n; c++) {
          const t = a[k * n + c] ?? 0;
          a[k * n + c] = a[p * n + c] ?? 0;
          a[p * n + c] = t;
        }
        const t = x[k] ?? 0;
        x[k] = x[p] ?? 0;
        x[p] = t;
        const ts = rowScale[k] ?? 1;
        rowScale[k] = rowScale[p] ?? 1;
        rowScale[p] = ts;
      }
      const pivot = a[k * n + k] ?? 1;
      for (let r = k + 1; r < n; r++) {
        const f = (a[r * n + k] ?? 0) / pivot;
        if (f === 0) continue;
        for (let c = k; c < n; c++) a[r * n + c] = (a[r * n + c] ?? 0) - f * (a[k * n + c] ?? 0);
        x[r] = (x[r] ?? 0) - f * (x[k] ?? 0);
      }
    }
    for (let r = n - 1; r >= 0; r--) {
      let s = x[r] ?? 0;
      for (let c = r + 1; c < n; c++) s -= (a[r * n + c] ?? 0) * (x[c] ?? 0);
      x[r] = s / (a[r * n + r] ?? 1);
    }
    return x;
  }
}

export class SingularMatrixError extends Error {
  override readonly name = 'SingularMatrixError';
  constructor(readonly row: number) {
    super(`Matriz singular en la fila ${row}`);
  }
}
