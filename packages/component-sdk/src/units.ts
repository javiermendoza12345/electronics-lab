/**
 * Notación de ingeniería: lectura y escritura de valores con prefijos SI.
 * Acepta las formas habituales en electrónica: `4.7k`, `4k7`, `10u`, `10µ`, `1meg`, `2M2`,
 * `100n`, `1e-3` y la unidad opcional al final (`4.7kΩ`, `10uF`).
 */

const PREFIXES: ReadonlyArray<readonly [string, number]> = [
  ['meg', 1e6], // antes que 'm' para que "1meg" no se lea como mili
  ['T', 1e12],
  ['G', 1e9],
  ['M', 1e6],
  ['k', 1e3],
  ['K', 1e3],
  ['m', 1e-3],
  ['u', 1e-6],
  ['µ', 1e-6],
  ['μ', 1e-6],
  ['n', 1e-9],
  ['p', 1e-12],
  ['f', 1e-15],
];

const NUMBER = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
const PREFIX = 'meg|[TGMkKmuµμnpf]';
const PLAIN = new RegExp(`^(${NUMBER})(${PREFIX})?$`);
// Forma "4k7": el prefijo hace de separador decimal.
const INFIX = new RegExp(`^(\\d+)(${PREFIX})(\\d+)$`);

function factor(prefix: string | undefined): number {
  if (!prefix) return 1;
  return PREFIXES.find(([p]) => p === prefix)?.[1] ?? Number.NaN;
}

/**
 * Convierte texto en número. Devuelve `null` si no es un valor válido. Si se indica
 * `unit`, se admite (y se ignora) al final del texto.
 */
export function parseEngineering(text: string, unit?: string): number | null {
  let s = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (unit && s.endsWith(unit)) s = s.slice(0, -unit.length);
  if (s === '') return null;

  const plain = PLAIN.exec(s);
  if (plain) {
    const value = Number(plain[1]) * factor(plain[2]);
    return Number.isFinite(value) ? value : null;
  }
  const infix = INFIX.exec(s);
  if (infix) {
    const value = Number(`${infix[1]}.${infix[3]}`) * factor(infix[2]);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

const DISPLAY: ReadonlyArray<readonly [string, number]> = [
  ['T', 1e12],
  ['G', 1e9],
  ['M', 1e6],
  ['k', 1e3],
  ['', 1],
  ['m', 1e-3],
  ['µ', 1e-6],
  ['n', 1e-9],
  ['p', 1e-12],
  ['f', 1e-15],
];

/** Escribe un número con prefijo SI y hasta `digits` cifras significativas. */
export function formatEngineering(value: number, unit = '', digits = 4): string {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return unit ? `0 ${unit}` : '0';
  const abs = Math.abs(value);
  const [prefix, scale] = DISPLAY.find(([, f]) => abs >= f * 0.999_999_5) ?? ['f', 1e-15];
  const scaled = Number((value / scale).toPrecision(digits));
  const suffix = `${prefix}${unit}`;
  return suffix ? `${scaled} ${suffix}` : String(scaled);
}
