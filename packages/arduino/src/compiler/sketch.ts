/**
 * Preprocesado del sketch como el IDE de Arduino: antepone `#include <Arduino.h>` y declara
 * las funciones antes de su primer uso (prototipos), para que se puedan llamar funciones
 * definidas más abajo. Las directivas `#line` mantienen los números de línea del .ino en los
 * mensajes del compilador.
 */

export interface PreparedSketch {
  /** Texto C++ que recibe el compilador. */
  readonly cpp: string;
  /** Prototipos añadidos, en orden. */
  readonly prototypes: readonly string[];
  /** Cabeceras de `#include <...>` y `#include "..."` del sketch, en orden y sin repetir. */
  readonly includes: readonly string[];
}

const BLOCK_WORDS = /\b(class|struct|union|enum|namespace|extern)\b/;
const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'do', 'else', 'return', 'sizeof', 'catch']);

/**
 * Sustituye comentarios y literales de cadena o carácter por espacios (conserva los saltos de
 * línea y la longitud), para analizar la estructura sin falsos positivos.
 */
export function blankCommentsAndStrings(src: string): string {
  const out = src.split('');
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i);
      const stop = end === -1 ? src.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end === -1 ? src.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== '\n') k += src[k] === '\\' ? 2 : 1;
      // Se conservan las comillas para que `extern "C"` siga siendo reconocible.
      blank(i + 1, Math.min(k, src.length));
      i = k + 1;
    } else {
      i++;
    }
  }
  return out.join('');
}

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let k = 0; k < index; k++) if (text.codePointAt(k) === 10) line++;
  return line;
}

interface FunctionHead {
  readonly start: number;
  readonly prototype: string;
}

/** Si `head` (texto entre el final de la sentencia anterior y una `{` de nivel 0) es la cabecera de una función, su prototipo. */
function prototypeOf(head: string): string | null {
  const h = head.replace(/\s+/g, ' ').trim();
  if (h === '' || h.includes('=') || h.includes(';') || h.startsWith('template') || BLOCK_WORDS.test(h)) return null;
  // tipo(s) nombre ( parámetros ) [const]
  const m = /^(.*?[\w*&>)\]])\s*\b([A-Za-z_]\w*(?:::[A-Za-z_~]\w*)*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(const)?$/.exec(h);
  if (!m) return null;
  const [, type, name] = m;
  if (!type || !name || name.includes('::')) return null;
  if (CONTROL_WORDS.has(name) || /^(?:\w+\s+)*(?:else|return)$/.test(type.trim())) return null;
  return `${h};`;
}

/** Busca las definiciones de función de nivel superior. */
function findFunctions(src: string): FunctionHead[] {
  const text = blankCommentsAndStrings(src);
  const found: FunctionHead[] = [];
  let depth = 0;
  let segStart = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    // Directivas del preprocesador (con continuación de línea): cortan la cabecera.
    if (depth === 0 && c === '#' && /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', i - 1) + 1, i))) {
      let end = i;
      for (;;) {
        const nl = text.indexOf('\n', end);
        if (nl === -1) {
          end = text.length;
          break;
        }
        if (text[nl - 1] === '\\') end = nl + 1;
        else {
          end = nl;
          break;
        }
      }
      i = end;
      segStart = end;
      continue;
    }
    if (c === '{') {
      if (depth === 0) {
        const head = text.slice(segStart, i);
        const proto = prototypeOf(head);
        if (proto) {
          const lead = head.length - head.trimStart().length;
          found.push({ start: segStart + lead, prototype: proto });
        }
      }
      depth++;
    } else if (c === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) segStart = i + 1;
    } else if (c === ';' && depth === 0) {
      segStart = i + 1;
    }
    i++;
  }
  return found;
}

/** Cabeceras incluidas por el sketch (fuera de comentarios), en orden y sin repetir. */
export function sketchIncludes(src: string): string[] {
  const text = blankCommentsAndStrings(src);
  const seen = new Set<string>();
  // Los literales se vacían: el nombre se lee del texto original en la misma posición.
  for (const m of text.matchAll(/^[ \t]*#[ \t]*include[ \t]*(?=[<"])/gm)) {
    const inc = /^[<"]([^>"\n]+)[>"]/.exec(src.slice(m.index + m[0].length));
    if (inc?.[1]) seen.add(inc[1].trim());
  }
  return [...seen];
}

/** Convierte el sketch en la unidad C++ que se compila. `fileName` es el nombre que aparece en los errores. */
export function prepareSketch(source: string, fileName = 'sketch.ino'): PreparedSketch {
  const src = source.replace(/\r\n?/g, '\n');
  const functions = findFunctions(src);
  const includes = sketchIncludes(src);
  const name = JSON.stringify(fileName);
  const header = `#include <Arduino.h>\n#line 1 ${name}\n`;
  const first = functions[0];
  if (!first) return { cpp: header + src, prototypes: [], includes };
  const seen = new Set<string>();
  const prototypes = functions.map((f) => f.prototype).filter((p) => !seen.has(p) && seen.add(p));
  const line = lineOf(src, first.start);
  // Los prototipos van justo antes de la primera función, como en el IDE.
  const before = src.slice(0, first.start);
  const after = src.slice(first.start);
  const sep = before === '' || before.endsWith('\n') ? '' : '\n';
  const cpp = `${header}${before}${sep}#line ${line} ${name}\n${prototypes.join('\n')}\n#line ${line} ${name}\n${after}`;
  return { cpp, prototypes, includes };
}
