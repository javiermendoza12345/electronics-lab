import { t } from '../../../app/i18n';

/**
 * Expresiones S, el formato de texto de todos los archivos de KiCad (6 y posteriores).
 * Una lista es `[nombre, …argumentos]`. Al leer, los textos entre comillas y los átomos sin
 * comillas quedan como cadenas; al escribir, `q()` marca los que llevan comillas.
 */

export type Sexpr = string | Sexpr[];

class Quoted {
  constructor(readonly text: string) {}
}

export type Out = string | number | Quoted | readonly Out[];

/** Texto entre comillas. */
export const q = (text: string): Out => new Quoted(text);

const escapeText = (s: string): string => s.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n').replaceAll('\r', '');

/** Número sin notación exponencial ni ceros sobrantes, con precisión de 0,1 µm. */
export const num = (v: number): string => String(Number(v.toFixed(4)) + 0);

export function writeSexpr(node: Out, depth = 0): string {
  if (typeof node === 'number') return num(node);
  if (typeof node === 'string') return node;
  if (node instanceof Quoted) return `"${escapeText(node.text)}"`;
  const items = node as readonly Out[];
  const parts = items.map((n) => writeSexpr(n, depth + 1));
  // Las listas cortas de átomos van en una línea; las que contienen listas, una por línea.
  const nested = items.some((n) => Array.isArray(n) && n.some((m) => Array.isArray(m)));
  if (!nested) return `(${parts.join(' ')})`;
  const pad = '  '.repeat(depth + 1);
  let out = '(';
  parts.forEach((p, i) => {
    if (i === 0) out += p;
    else if (Array.isArray(items[i])) out += `\n${pad}${p}`;
    else out += ` ${p}`;
  });
  return `${out}\n${'  '.repeat(depth)})`;
}

export class SexprError extends Error {
  override readonly name = 'SexprError';
}

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r' };
/** Anidamiento máximo: ningún archivo de KiCad se acerca. */
const MAX_DEPTH = 200;

/** Lee la primera expresión del texto. Es iterativo: un archivo hostil no agota la pila. */
export function parseSexpr(text: string): Sexpr[] {
  const stack: Sexpr[][] = [];
  let i = 0;
  const add = (v: Sexpr): void => {
    const top = stack[stack.length - 1];
    if (!top) throw new SexprError(t('Hay texto fuera de la primera lista.'));
    top.push(v);
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\uFEFF') {
      i++;
    } else if (c === '(') {
      if (stack.length >= MAX_DEPTH) throw new SexprError(t('Demasiados niveles de paréntesis.'));
      stack.push([]);
      i++;
    } else if (c === ')') {
      const done = stack.pop();
      if (!done) throw new SexprError(t('Sobra un paréntesis.'));
      if (stack.length === 0) return done;
      add(done);
      i++;
    } else if (c === '"') {
      let s = '';
      let from = ++i;
      while (i < text.length && text[i] !== '"') {
        if (text[i] !== '\\') {
          i++;
          continue;
        }
        const e = text[i + 1] ?? '';
        s += text.slice(from, i) + (ESCAPES[e] ?? e);
        i += 2;
        from = i;
      }
      if (i >= text.length) throw new SexprError(t('Falta cerrar unas comillas.'));
      add(s + text.slice(from, i));
      i++;
    } else {
      const from = i;
      while (i < text.length && !' \n\r\t()"'.includes(text[i] as string)) i++;
      add(text.slice(from, i));
    }
  }
  throw new SexprError(t('El archivo está cortado: falta cerrar un paréntesis.'));
}

// ───────────────────────── Consultas ─────────────────────────

export const isList = (n: Sexpr | undefined, name?: string): n is Sexpr[] => Array.isArray(n) && (name === undefined || n[0] === name);

/** Hijos con ese nombre. */
export const children = (n: Sexpr[] | undefined, name: string): Sexpr[][] => (n ?? []).filter((c): c is Sexpr[] => isList(c, name));
export const child = (n: Sexpr[] | undefined, name: string): Sexpr[] | undefined => n?.find((c): c is Sexpr[] => isList(c, name));

export const atom = (n: Sexpr[] | undefined, i = 1): string | undefined => {
  const v = n?.[i];
  return typeof v === 'string' ? v : undefined;
};
export const number = (n: Sexpr[] | undefined, i = 1): number => {
  const v = Number(atom(n, i));
  return Number.isFinite(v) ? v : 0;
};
