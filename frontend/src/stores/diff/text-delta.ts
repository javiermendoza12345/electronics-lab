export interface TextDelta {
  readonly from: number;
  /** Final, en el texto antiguo, del tramo que se sustituye. */
  readonly to: number;
  readonly insert: string;
}

/** Menor tramo que hay que sustituir para pasar de un texto a otro (null si son iguales). */
export function textDelta(before: string, after: string): TextDelta | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from: start, to: before.length - end, insert: after.slice(start, after.length - end) };
}
