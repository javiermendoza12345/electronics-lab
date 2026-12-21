/**
 * Lectura superficial de un sketch de Arduino para el tutor: qué pines configura y usa, sin
 * compilarlo. Resuelve constantes sencillas (`const int LED = 9;`, `#define LED 9`). Lo que
 * no entiende (un pin calculado, un registro del micro) lo marca con `opaque`, para que el
 * tutor calle antes que afirmar algo que no sabe.
 */
export type SketchPinMode = 'OUTPUT' | 'INPUT' | 'INPUT_PULLUP';

export interface SketchUse {
  readonly modes: ReadonlyMap<string, SketchPinMode>;
  readonly digitalWrites: ReadonlySet<string>;
  readonly analogWrites: ReadonlySet<string>;
  readonly digitalReads: ReadonlySet<string>;
  readonly analogReads: ReadonlySet<string>;
  /** Pines que usa alguna otra función o librería (`tone`, `servo.attach`…). */
  readonly otherUses: ReadonlySet<string>;
  readonly serialBegin: boolean;
  readonly serialPrint: boolean;
  /** Usa pines que no se pueden deducir leyendo el texto. */
  readonly opaque: boolean;
}

/** Quita comentarios y el contenido de las cadenas, que podrían parecer código. */
export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => (m.startsWith('/') ? ' ' : '""'));
}

const CONSTANT = /(?:#define[ \t]+(\w+)[ \t]+|\b(?:int|byte|uint8_t|char|long|short)[ \t]+(\w+)[ \t]*=[ \t]*)(\w+)/g;

/** Pin de la placa («D9», «A0») que nombra un literal, o null. */
function literalPin(token: string): string | null {
  if (token === 'LED_BUILTIN') return 'D13';
  if (/^A[0-7]$/.test(token)) return token;
  if (!/^\d{1,2}$/.test(token)) return null;
  const n = Number(token);
  if (n <= 13) return `D${n}`;
  return n <= 21 ? `A${n - 14}` : null;
}

export function readSketch(source: string): SketchUse {
  const code = stripComments(source);
  const constants = new Map<string, string>();
  for (const m of code.matchAll(CONSTANT)) constants.set(m[1] ?? m[2] ?? '', m[3] ?? '');
  // Una variable que cambia de valor (el índice de un bucle) no es una constante.
  for (const name of [...constants.keys()]) {
    const changes = code.match(new RegExp(`\\b${name}\\s*(?:\\+\\+|--|[-+*/]?=(?!=))|(?:\\+\\+|--)\\s*${name}\\b`, 'g')) ?? [];
    const declared = new RegExp(`#define[ \\t]+${name}\\b`).test(code) ? 0 : 1;
    if (changes.length > declared) constants.delete(name);
  }

  let opaque = /\b(?:DDR|PORT|PIN)[BCD]\b|\bTCCR\d|\bOCR\d/.test(code);
  const pin = (arg: string): string | null => {
    let token = arg.trim();
    for (let i = 0; i < 5 && constants.has(token); i++) token = constants.get(token) ?? token;
    return literalPin(token);
  };
  const calls = (name: string): Set<string> => {
    const out = new Set<string>();
    for (const m of code.matchAll(new RegExp(`\\b${name}\\s*\\(([^,()]*)`, 'g'))) {
      const p = pin(m[1] ?? '');
      if (p) out.add(p);
      else opaque = true;
    }
    return out;
  };

  const modes = new Map<string, SketchPinMode>();
  for (const m of code.matchAll(/\bpinMode\s*\(([^,()]*),\s*(OUTPUT|INPUT_PULLUP|INPUT)\b/g)) {
    const p = pin(m[1] ?? '');
    // Un pin que en algún momento es salida (los sensores de un hilo alternan) cuenta como salida.
    if (p && modes.get(p) !== 'OUTPUT') modes.set(p, m[2] as SketchPinMode);
    else if (p) continue;
    else opaque = true;
  }
  const digitalWrites = calls('digitalWrite');
  const analogWrites = calls('analogWrite');
  const digitalReads = calls('digitalRead');
  // analogRead(0) es A0, no el pin digital 0.
  const analogReads = new Set([...calls('analogRead')].map((p) => (/^D[0-7]$/.test(p) ? `A${p.slice(1)}` : p)));

  const otherUses = new Set<string>();
  const known = new Set(['pinMode', 'digitalWrite', 'analogWrite', 'digitalRead', 'analogRead', 'delay', 'delayMicroseconds', 'print', 'println', 'begin', 'write', 'if', 'while', 'for', 'switch', 'return', 'millis', 'micros', 'map', 'constrain']);
  for (const m of code.matchAll(/\b(\w+)\s*\(([^()]*)\)/g)) {
    if (known.has(m[1] ?? '')) continue;
    for (const arg of (m[2] ?? '').split(',')) {
      const p = pin(arg);
      if (p) otherUses.add(p);
    }
  }
  return {
    modes,
    digitalWrites,
    analogWrites,
    digitalReads,
    analogReads,
    otherUses,
    serialBegin: /\bSerial\s*\.\s*begin\s*\(/.test(code),
    serialPrint: /\bSerial\s*\.\s*(?:print|println|write)\s*\(/.test(code),
    opaque,
  };
}
