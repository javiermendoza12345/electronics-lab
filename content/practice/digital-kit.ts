/**
 * Columna esperada de una sonda en la tabla de verdad: la tabla prueba las combinaciones en
 * orden binario con las entradas ordenadas por su referencia (la primera es el bit más
 * significativo).
 */
export function truthColumn(inputRefs: readonly string[], fn: (v: Readonly<Record<string, number>>) => number): string {
  const sorted = [...inputRefs].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  const n = sorted.length;
  let out = '';
  for (let combo = 0; combo < 1 << n; combo++) {
    const v: Record<string, number> = {};
    sorted.forEach((ref, i) => {
      v[ref] = (combo >> (n - 1 - i)) & 1;
    });
    out += String(fn(v) & 1);
  }
  return out;
}
