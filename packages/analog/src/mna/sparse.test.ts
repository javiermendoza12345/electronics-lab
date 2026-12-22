import { describe, expect, it } from 'vitest';
import type { AnalogCircuit, Element } from '../ir.js';
import { BJT_MODELS, LED_MODELS } from '../models.js';
import { DenseSystem, SingularMatrixError } from './linear.js';
import { mnaOperatingPoint, mnaTransient } from './solver.js';
import { SparseSystem } from './sparse.js';

/** Generador determinista (mulberry32) para que las matrices sean siempre las mismas. */
function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let z = Math.imul(s ^ (s >>> 15), 1 | s);
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z;
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

type Entry = readonly [row: number, col: number, value: number];

/** Matriz con la forma de un circuito: conductancias entre nodos y fuentes con diagonal nula. */
function circuitLike(nodes: number, sources: number, seed: number): { size: number; entries: Entry[]; rhs: number[] } {
  const next = random(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const entries: Entry[] = [];
  for (let i = 0; i < nodes; i++) {
    entries.push([i, i, 1e-12]);
    for (let k = 0; k < 2; k++) {
      const j = pick(nodes);
      const g = 10 ** (-6 + 6 * next());
      entries.push([i, i, g], [j, j, g]);
      if (i !== j) entries.push([i, j, -g], [j, i, -g]);
    }
  }
  for (let s = 0; s < sources; s++) {
    // Cada fuente va de su propio nodo a tierra: no hay lazos de fuentes.
    entries.push([s, nodes + s, 1], [nodes + s, s, 1]);
  }
  const size = nodes + sources;
  return { size, entries, rhs: Array.from({ length: size }, () => next() - 0.5) };
}

function solveWith(system: DenseSystem | SparseSystem, entries: readonly Entry[], rhs: readonly number[]): Float64Array {
  system.clear();
  for (const [r, c, v] of entries) system.add(r, c, v);
  rhs.forEach((v, i) => system.addRhs(i, v));
  return system.solve();
}

function expectClose(actual: Float64Array, expected: Float64Array, relative = 1e-8): void {
  const scale = expected.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  expect(actual.length).toBe(expected.length);
  const worst = actual.reduce((m, v, i) => Math.max(m, Math.abs(v - (expected[i] ?? Number.NaN))), 0);
  expect(worst).toBeLessThanOrEqual(relative * scale);
}

describe('SparseSystem', () => {
  it('da la misma solución que la matriz densa', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const { size, entries, rhs } = circuitLike(20 + seed * 3, seed % 7, seed);
      expectClose(solveWith(new SparseSystem(size), entries, rhs), solveWith(new DenseSystem(size), entries, rhs));
    }
  });

  it('se puede reutilizar con otros valores, otra forma y otro segundo miembro', () => {
    const base = circuitLike(40, 4, 99);
    const next = random(7);
    const sparse = new SparseSystem(base.size);
    const dense = new DenseSystem(base.size);
    for (let k = 0; k < 20; k++) {
      // Valores que cambian varios órdenes de magnitud, como un diodo que empieza a conducir.
      // La fuerza de cada elemento es simétrica en su bloque: se escala el nodo entero.
      const factor = Array.from({ length: base.size }, () => 10 ** (4 * next() - 2));
      const entries = base.entries.map(([r, c, v]): Entry => [r, c, v * (factor[r] ?? 1)]);
      if (k >= 10) entries.push([0, 30, 0.5], [30, 0, 0.5], [30, 30, 1]);
      const rhs = base.rhs.map((v) => v * next());
      expectClose(solveWith(sparse, entries, rhs), solveWith(dense, entries, rhs));
      // La misma matriz con otro segundo miembro reaprovecha los factores.
      const other = rhs.map((v) => 1 - v);
      expectClose(solveWith(sparse, entries, other), solveWith(dense, entries, other));
    }
  });

  it('busca otro orden cuando los pivotes del anterior dejan de servir', () => {
    const matrix = (d: number): Entry[] => [
      [0, 0, d],
      [0, 1, 1],
      [1, 0, 1],
      [1, 1, d],
      [1, 2, 1],
      [2, 1, 1],
      [2, 2, 3],
    ];
    const sparse = new SparseSystem(3);
    for (const d of [10, 1e-9, 0, 10]) expectClose(solveWith(sparse, matrix(d), [1, 2, 3]), solveWith(new DenseSystem(3), matrix(d), [1, 2, 3]));
  });

  it('avisa de una matriz singular igual que la densa y después sigue sirviendo', () => {
    const sparse = new SparseSystem(3);
    const singular: Entry[] = [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 1], [2, 2, 1]];
    expect(() => solveWith(sparse, singular, [1, 2, 3])).toThrow(SingularMatrixError);
    const regular: Entry[] = [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 2], [2, 2, 1]];
    expectClose(solveWith(sparse, regular, [1, 2, 3]), solveWith(new DenseSystem(3), regular, [1, 2, 3]));
  });
});

/** Escalera de etapas con filtro RC, transistor y LED: 5 elementos y 4 incógnitas o más por etapa. */
function stages(n: number, extra: readonly Element[] = []): AnalogCircuit {
  const led = LED_MODELS['rojo'];
  const npn = BJT_MODELS['2N2222'];
  if (!led || !npn) throw new Error('faltan modelos');
  const nodes = ['vcc', 'n0'];
  const elements: Element[] = [
    { kind: 'V', name: 'VCC', componentId: 'vcc', p: 'vcc', n: '0', dc: 5 },
    { kind: 'V', name: 'VIN', componentId: 'vin', p: 'n0', n: '0', dc: 2, sine: { offset: 2, amplitude: 2, frequency: 1000, phaseDeg: 0 } },
  ];
  for (let i = 1; i <= n; i++) {
    nodes.push(`n${i}`, `b${i}`, `a${i}`, `c${i}`);
    elements.push(
      { kind: 'R', name: `R${i}`, componentId: `r${i}`, a: `n${i - 1}`, b: `n${i}`, value: 100 },
      { kind: 'C', name: `C${i}`, componentId: `c${i}`, a: `n${i}`, b: '0', value: 1e-8, ic: 0 },
      { kind: 'R', name: `RB${i}`, componentId: `rb${i}`, a: `n${i}`, b: `b${i}`, value: 1e5 },
      { kind: 'R', name: `RC${i}`, componentId: `rc${i}`, a: 'vcc', b: `a${i}`, value: 330 },
      { kind: 'D', name: `D${i}`, componentId: `d${i}`, a: `a${i}`, k: `c${i}`, model: led },
      { kind: 'Q', name: `Q${i}`, componentId: `q${i}`, c: `c${i}`, b: `b${i}`, e: '0', model: npn },
    );
  }
  return { nodes, elements: [...elements, ...extra], probes: [] };
}

describe('solver MNA con matriz dispersa', () => {
  const circuit = stages(20);
  const compare = (run: (sparseFrom: number) => ReturnType<typeof mnaOperatingPoint>): void => {
    const sparse = run(1);
    const dense = run(Infinity);
    for (const [name, values] of [...Object.entries(dense.voltages), ...Object.entries(dense.currents)]) {
      const got = sparse.voltages[name] ?? sparse.currents[name];
      values.forEach((v, i) => expect(Math.abs((got?.[i] ?? Number.NaN) - v), `${name}[${i}]`).toBeLessThan(1e-7));
    }
  };

  it('punto de operación igual al de la matriz densa', () => compare((sparseFrom) => mnaOperatingPoint(circuit, { sparseFrom })));
  it('transitorio igual al de la matriz densa', () => compare((sparseFrom) => mnaTransient(circuit, 1e-5, 1e-3, { sparseFrom })));

  it('explica un lazo de fuentes también en un circuito grande', () => {
    const loop = stages(20, [{ kind: 'V', name: 'VX', componentId: 'vx', p: 'vcc', n: '0', dc: 9 }]);
    expect(() => mnaOperatingPoint(loop)).toThrow(/no tiene solución única/);
  });
});
