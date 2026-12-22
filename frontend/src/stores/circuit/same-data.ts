/**
 * Igualdad por contenido de datos sencillos: objetos, listas, mapas y valores. Sirve para no
 * repintar una pieza cuando le llega un estado nuevo que dice lo mismo que el anterior. Las
 * funciones y las clases propias se comparan por identidad.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const proto: unknown = Object.getPrototypeOf(a);
  if (proto !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameData(v, b[i]));
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || !sameData(v, b.get(k))) return false;
    return true;
  }
  if (ArrayBuffer.isView(a) && ArrayBuffer.isView(b)) {
    const [x, y] = [new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(b.buffer, b.byteOffset, b.byteLength)];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  if (proto !== Object.prototype && proto !== null) return false;
  const [ka, kb] = [Object.entries(a), Object.keys(b)];
  return ka.length === kb.length && ka.every(([k, v]) => k in b && sameData(v, (b as Record<string, unknown>)[k]));
}
