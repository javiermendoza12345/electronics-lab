import { fail, type SourcePos } from './diagnostics.js';

export type TokenKind = 'ident' | 'keyword' | 'int' | 'real' | 'time' | 'address' | 'op' | 'eof';

export interface Token {
  readonly kind: TokenKind;
  /** Palabras clave e identificadores, en mayúsculas para las palabras clave. */
  readonly text: string;
  /** Valor numérico de enteros, reales y tiempos (ms). */
  readonly value: number;
  readonly pos: SourcePos;
}

const KEYWORDS = new Set([
  'PROGRAM', 'END_PROGRAM', 'VAR', 'VAR_INPUT', 'VAR_OUTPUT', 'VAR_GLOBAL', 'END_VAR', 'AT', 'IF', 'THEN', 'ELSIF', 'ELSE', 'END_IF',
  'CASE', 'OF', 'END_CASE', 'FOR', 'TO', 'BY', 'DO', 'END_FOR', 'WHILE', 'END_WHILE', 'REPEAT', 'UNTIL', 'END_REPEAT', 'EXIT', 'RETURN',
  'AND', 'OR', 'XOR', 'NOT', 'MOD', 'TRUE', 'FALSE',
]);

/** Operadores de más largo a más corto, para reconocer primero «:=» que «:». */
const OPERATORS = [':=', '=>', '<>', '<=', '>=', '..', '**', '+', '-', '*', '/', '=', '<', '>', '(', ')', ';', ':', ',', '.', '&', '[', ']'];

const UNIT_MS: Readonly<Record<string, number>> = { D: 86_400_000, H: 3_600_000, M: 60_000, S: 1000, MS: 1 };

/** Convierte «1h2m3s500ms» o «2.5s» en milisegundos. */
export function parseDuration(body: string): number | null {
  const re = /(\d+(?:\.\d+)?)(MS|D|H|M|S)/gy;
  const text = body.replaceAll('_', '').toUpperCase();
  let total = 0;
  let consumed = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    total += Number(m[1]) * (UNIT_MS[m[2] ?? 'MS'] ?? 1);
    consumed = re.lastIndex;
  }
  return consumed === text.length && consumed > 0 ? total : null;
}

/** Analizador léxico de Texto Estructurado (IEC 61131-3), sin distinguir mayúsculas. */
export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  const pos = (): SourcePos => ({ line, col: i - lineStart + 1 });
  const newline = () => {
    line++;
    lineStart = i + 1;
  };

  while (i < source.length) {
    const ch = source[i] ?? '';
    if (ch === '\n') {
      newline();
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (source.startsWith('(*', i)) {
      const start = pos();
      const end = source.indexOf('*)', i + 2);
      if (end < 0) fail('Comentario «(*» sin cerrar.', start);
      for (let k = i; k < end; k++) {
        if (source[k] === '\n') {
          line++;
          lineStart = k + 1;
        }
      }
      i = end + 2;
      continue;
    }
    if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    const start = pos();
    const rest = source.slice(i);

    const time = /^(?:T|TIME)#(-?)([\d._a-zA-Z]+)/i.exec(rest);
    if (time) {
      const ms = parseDuration(time[2] ?? '');
      if (ms === null) fail(`Literal de tiempo no válido: «${time[0]}» (ejemplos: T#500ms, T#2s, T#1m30s).`, start);
      tokens.push({ kind: 'time', text: time[0], value: time[1] ? -(ms ?? 0) : (ms ?? 0), pos: start });
      i += time[0].length;
      continue;
    }
    const address = /^%[IQ][XW]?\d+(?:\.\d+)?/i.exec(rest);
    if (address) {
      tokens.push({ kind: 'address', text: address[0].toUpperCase(), value: 0, pos: start });
      i += address[0].length;
      continue;
    }
    const num = /^(?:\d[\d_]*\.\d[\d_]*(?:[eE][+-]?\d+)?|\d[\d_]*[eE][+-]?\d+|16#[\da-fA-F_]+|2#[01_]+|8#[0-7_]+|\d[\d_]*)/.exec(rest);
    if (num) {
      // «1..5» (rango de CASE) no casa con el real porque tras el punto no hay cifra.
      tokens.push(numberToken(num[0], start));
      i += num[0].length;
      continue;
    }
    const ident = /^[A-Za-z_]\w*/.exec(rest);
    if (ident) {
      const upper = ident[0].toUpperCase();
      tokens.push({ kind: KEYWORDS.has(upper) ? 'keyword' : 'ident', text: KEYWORDS.has(upper) ? upper : ident[0], value: 0, pos: start });
      i += ident[0].length;
      continue;
    }
    const op = OPERATORS.find((o) => source.startsWith(o, i));
    if (!op) fail(`Carácter inesperado «${ch}».`, start);
    tokens.push({ kind: 'op', text: op ?? '', value: 0, pos: start });
    i += (op ?? ' ').length;
  }
  tokens.push({ kind: 'eof', text: '', value: 0, pos: pos() });
  return tokens;
}

function numberToken(text: string, pos: SourcePos): Token {
  const clean = text.replaceAll('_', '');
  const based = /^(16|2|8)#(.+)$/.exec(clean);
  if (based) return { kind: 'int', text, value: Number.parseInt(based[2] ?? '0', Number(based[1])), pos };
  const real = /[.eE]/.test(clean);
  return { kind: real ? 'real' : 'int', text, value: Number(clean), pos };
}
