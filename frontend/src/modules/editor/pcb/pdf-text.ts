/**
 * Texto para PDF con las fuentes que todo lector trae (Helvetica, Courier y Symbol), sin
 * incrustar ninguna. Los caracteres de WinAnsi van en la fuente normal; los griegos y los
 * signos matemáticos (Ω, π, ≤…), en Symbol. Los anchos son los de las métricas de Adobe,
 * en milésimas de em, así que centrar y partir líneas sale exacto.
 */

export type PdfFont = 'regular' | 'bold' | 'mono';

/** Anchos de los códigos 32 a 255 en WinAnsi. */
const REGULAR = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 350 556 350 222 556 333 1000 556 556 333 1000 667 333 1000 350 611 350 350 222 222 333 333 350 556 1000 333 1000 500 333 944 350 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500'
  .split(' ')
  .map(Number);
const BOLD = '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 350 556 350 278 556 500 1000 556 556 333 1000 667 333 1000 350 611 350 350 278 278 500 500 350 556 1000 333 1000 556 333 944 350 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556'
  .split(' ')
  .map(Number);
const MONO = 600;

/** Códigos 128 a 159 de WinAnsi, que no coinciden con Unicode. */
const WIN_EXTRA: Readonly<Record<string, number>> = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
/** Código y ancho en la fuente Symbol. */
const SYMBOL: Readonly<Record<string, readonly [number, number]>> = { 'Ω': [87, 768], '−': [45, 549], '≤': [163, 549], '≥': [179, 549], '≈': [187, 549], '≠': [185, 549], '∞': [165, 713], '→': [174, 987], '√': [214, 549], '∑': [229, 713], '∫': [242, 274], '⊥': [94, 658], '∂': [182, 494], 'Δ': [68, 612], 'Σ': [83, 592], 'Φ': [70, 763], 'Θ': [81, 741], 'Λ': [76, 686], 'Π': [80, 768], 'Ψ': [89, 795], 'Γ': [71, 603], 'α': [97, 631], 'β': [98, 549], 'γ': [103, 411], 'δ': [100, 494], 'ε': [101, 439], 'ζ': [122, 494], 'η': [104, 603], 'θ': [113, 521], 'κ': [107, 549], 'λ': [108, 549], 'ν': [110, 521], 'ξ': [120, 493], 'π': [112, 549], 'ρ': [114, 549], 'σ': [115, 603], 'τ': [116, 439], 'φ': [102, 521], 'χ': [99, 549], 'ψ': [121, 686], 'ω': [119, 686] };
/** Se escriben con otro signo igual. */
const SAME: Readonly<Record<string, string>> = { '\u2126': 'Ω', '\u03bc': 'µ', '\u202f': '\u00a0', '\u2009': ' ', '\t': '  ', '⏚': '⊥' };

export interface TextRun {
  readonly symbol: boolean;
  /** Códigos de cada carácter en la codificación de su fuente. */
  readonly codes: readonly number[];
  /** Ancho en em. */
  readonly width: number;
}

function winCode(ch: string): number | null {
  const code = ch.codePointAt(0) ?? 0;
  if ((code >= 32 && code < 127) || (code >= 160 && code <= 255)) return code;
  return WIN_EXTRA[ch] ?? null;
}

/** Letras con un acento que WinAnsi no tiene («ő») se quedan sin él antes que en «?». */
function encode(ch: string): readonly [symbol: boolean, code: number] {
  const own = winCode(ch);
  if (own !== null) return [false, own];
  const symbol = SYMBOL[ch];
  if (symbol) return [true, symbol[0]];
  return [false, winCode(ch.normalize('NFD').charAt(0)) ?? 63];
}

/** Ancho de un carácter en milésimas de em. */
function widthOf(ch: string, symbol: boolean, code: number, font: PdfFont): number {
  if (symbol) return SYMBOL[ch]?.[1] ?? 0;
  if (font === 'mono') return MONO;
  return (font === 'bold' ? BOLD : REGULAR)[code - 32] ?? 0;
}

/** Caracteres que de verdad se escriben. La negación con raya encima (Q̅) pasa a /Q, como en los esquemas en texto. */
const written = (text: string): string[] => [...text.replace(/(.)\u0305/gu, '/$1').normalize('NFC')].flatMap((ch) => [...(SAME[ch] ?? ch)]);

/** Parte un texto en tramos de una sola fuente. */
export function textRuns(text: string, font: PdfFont): TextRun[] {
  const runs: { symbol: boolean; codes: number[]; width: number }[] = [];
  for (const ch of written(text)) {
    const [symbol, code] = encode(ch);
    let last = runs.at(-1);
    if (last?.symbol !== symbol) {
      last = { symbol, codes: [], width: 0 };
      runs.push(last);
    }
    last.codes.push(code);
    last.width += widthOf(ch, symbol, code, font) / 1000;
  }
  return runs;
}

/** Ancho de un texto con letra de tamaño `size`, en las mismas unidades. */
export const textWidth = (text: string, size: number, font: PdfFont = 'regular'): number => textRuns(text, font).reduce((sum, r) => sum + r.width, 0) * size;

/** Parte un texto en líneas que caben en `width`; respeta los saltos de línea y corta las palabras larguísimas. */
export function wrapText(text: string, size: number, width: number, font: PdfFont = 'regular'): string[] {
  const out: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const joined = line === '' ? word : `${line} ${word}`;
      if (textWidth(joined, size, font) <= width) {
        line = joined;
        continue;
      }
      if (line !== '') out.push(line);
      line = '';
      for (const ch of word) {
        if (line !== '' && textWidth(line + ch, size, font) > width) {
          out.push(line);
          line = '';
        }
        line += ch;
      }
    }
    out.push(line);
  }
  return out;
}

/** Cadena literal de PDF: ASCII, con lo demás escapado en octal. */
export const pdfLiteral = (codes: readonly number[]): string =>
  `(${codes
    .map((c) => {
      const ch = String.fromCodePoint(c);
      if (ch === '(' || ch === ')' || ch === '\\') return `\\${ch}`;
      return c >= 32 && c < 127 ? ch : `\\${c.toString(8).padStart(3, '0')}`;
    })
    .join('')})`;
