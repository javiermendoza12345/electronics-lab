import { t } from '../../app/i18n';
import { textWidth, wrapText, type PdfFont } from '../editor/pcb/pdf-text';
import type { Prim, Sheet } from '../editor/pcb/sheets';
import type { ReportTable } from './data';
import { INK, MUTED, RULE, type Figure } from './draw';

const A4 = { width: 210, height: 297 };
export const PAGE_MARGIN = 18;
const TOP = 20;
const BOTTOM = 20;
/** Ancho útil de la hoja vertical. */
export const CONTENT_WIDTH = A4.width - 2 * PAGE_MARGIN;
/** Alto útil de una hoja vertical. */
export const CONTENT_HEIGHT = A4.height - TOP - BOTTOM;
/** Sitio útil para una figura en una hoja apaisada, con su título y su pie. */
export const LANDSCAPE_FIGURE = { width: A4.height - 2 * PAGE_MARGIN, height: A4.width - TOP - BOTTOM - 20 };

const BODY = 3.6;
const LINE = 5.2;
const SMALL = 3;
const CELL = 3.1;
const CELL_LINE = 4.3;
const CELL_PAD = 1.6;
const CODE = 2.6;
const CODE_LINE = 3.5;
const ACCENT = '#1d4ed8';

interface Page {
  readonly width: number;
  readonly height: number;
  readonly prims: Prim[];
}

/**
 * Reparte el contenido del informe en hojas A4 de arriba abajo: numera secciones, figuras y
 * tablas, no deja un título solo al final de la hoja y repite la cabecera de las tablas largas.
 */
export class ReportFlow {
  readonly #pages: Page[] = [];
  #y = TOP;
  #sections = 0;
  #figures = 0;
  #tables = 0;

  constructor() {
    this.#newPage();
  }

  get #page(): Page {
    return this.#pages.at(-1) ?? this.#newPage();
  }

  #newPage(size: { readonly width: number; readonly height: number } = A4): Page {
    const page: Page = { ...size, prims: [] };
    this.#pages.push(page);
    this.#y = TOP;
    return page;
  }

  /** Pasa de hoja si no quedan `height` milímetros. */
  #need(height: number): void {
    if (this.#y + height > this.#page.height - BOTTOM && this.#y > TOP) this.#newPage();
  }

  #text(text: string, x: number, size: number, color: string, extra: { readonly bold?: boolean; readonly mono?: boolean; readonly anchor?: 'middle' } = {}): void {
    this.#page.prims.push({ t: 'text', x, y: this.#y, text, size, color, ...extra });
  }

  #rule(w: number, color: string): void {
    this.#page.prims.push({ t: 'poly', pts: [{ x: PAGE_MARGIN, y: this.#y }, { x: this.#page.width - PAGE_MARGIN, y: this.#y }], w, color });
  }

  title(kicker: string, title: string, facts: readonly (readonly [string, string])[]): void {
    this.#text(kicker.toUpperCase(), PAGE_MARGIN, SMALL, ACCENT, { bold: true });
    this.#y += 8;
    for (const line of wrapText(title, 6.4, CONTENT_WIDTH, 'bold')) {
      this.#text(line, PAGE_MARGIN, 6.4, INK, { bold: true });
      this.#y += 7.6;
    }
    this.#y -= 2;
    this.#rule(0.5, ACCENT);
    this.#y += 6;
    // Dos datos por fila.
    const half = CONTENT_WIDTH / 2;
    for (let i = 0; i < facts.length; i += 2) {
      const cells = facts.slice(i, i + 2).map(([label, value]) => ({ label, at: textWidth(`${label}: `, BODY, 'bold'), value }));
      const lines = cells.map((c) => wrapText(c.value, BODY, half - c.at - 4));
      cells.forEach((c, col) => {
        const x = PAGE_MARGIN + col * half;
        this.#text(`${c.label}:`, x, BODY, INK, { bold: true });
        lines[col]?.forEach((line, k) => this.#page.prims.push({ t: 'text', x: x + c.at, y: this.#y + k * LINE, text: line, size: BODY, color: INK }));
      });
      this.#y += Math.max(...lines.map((l) => l.length)) * LINE + 0.6;
    }
    this.#y += 2;
  }

  /** `keep`: milímetros de contenido que deben caber debajo del título. */
  section(title: string, keep = 24): void {
    if (this.#y > TOP) this.#y += 5;
    this.#need(8 + keep);
    this.#y += 2;
    this.#text(`${++this.#sections}. ${title}`, PAGE_MARGIN, 4.8, INK, { bold: true });
    this.#y += 7;
  }

  paragraph(text: string, options: { readonly muted?: boolean } = {}): void {
    for (const line of wrapText(text.trim(), BODY, CONTENT_WIDTH)) {
      this.#need(LINE);
      if (line !== '') this.#text(line, PAGE_MARGIN, BODY, options.muted ? MUTED : INK);
      this.#y += line === '' ? LINE / 2 : LINE;
    }
    this.#y += 1;
  }

  bullet(title: string, detail: string): void {
    const lines = wrapText(`${title}. ${detail}`, BODY, CONTENT_WIDTH - 5);
    lines.forEach((line, i) => {
      this.#need(LINE);
      if (i === 0) this.#text('•', PAGE_MARGIN + 1, BODY, ACCENT, { bold: true });
      this.#text(line, PAGE_MARGIN + 5, BODY, INK);
      this.#y += LINE;
    });
    this.#y += 0.8;
  }

  /** Renglones en blanco para escribir a mano. */
  blankLines(count: number): void {
    for (let i = 0; i < count; i++) {
      this.#need(9);
      this.#y += 8;
      this.#rule(0.2, RULE);
    }
    this.#y += 3;
  }

  #caption(text: string, page: Page): void {
    for (const line of wrapText(text, SMALL, page.width - 2 * PAGE_MARGIN)) {
      this.#text(line, page.width / 2, SMALL, MUTED, { anchor: 'middle' });
      this.#y += 4.2;
    }
  }

  /** Figura centrada con su pie; `landscape` le da una hoja apaisada para ella sola. */
  figure(figure: Figure, caption: string, landscape = false): void {
    if (landscape) this.#newPage({ width: A4.height, height: A4.width });
    else this.#need(figure.height + 12);
    const page = this.#page;
    const dx = (page.width - figure.width) / 2;
    const dy = this.#y;
    for (const p of figure.prims) page.prims.push(p.t === 'poly' ? { ...p, pts: p.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) } : { ...p, x: p.x + dx, y: p.y + dy });
    this.#y += figure.height + 4;
    this.#caption(t('Figura {0}. {1}', { 0: ++this.#figures, 1: caption }), page);
    this.#y += 4;
    if (landscape) this.#newPage();
  }

  table(table: ReportTable): void {
    const widths = columnWidths(table);
    const cells = (row: readonly string[], font: PdfFont) => widths.map((w, i) => wrapText(row[i] ?? '', CELL, w - 2 * CELL_PAD, font));
    const head = cells(table.head, 'bold');
    const heightOf = (row: readonly (readonly string[])[]) => Math.max(1, ...row.map((c) => c.length)) * CELL_LINE + 1.8;
    const draw = (row: readonly (readonly string[])[], bold: boolean) => {
      const height = heightOf(row);
      let x = PAGE_MARGIN;
      row.forEach((lines, i) => {
        lines.forEach((text, k) => this.#page.prims.push({ t: 'text', x: x + CELL_PAD, y: this.#y + 3.9 + k * CELL_LINE, text, size: CELL, color: INK, bold }));
        x += widths[i] ?? 0;
      });
      this.#y += height;
      this.#page.prims.push({ t: 'poly', pts: [{ x: PAGE_MARGIN, y: this.#y }, { x, y: this.#y }], w: bold ? 0.35 : 0.15, color: bold ? MUTED : RULE });
    };
    const rows = table.rows.map((r) => cells(r, 'regular'));
    // El título, la cabecera y las dos primeras filas van siempre juntos.
    this.#need(6 + heightOf(head) + rows.slice(0, 2).reduce((h, r) => h + heightOf(r), 0));
    this.#y += 3;
    this.#text(t('Tabla {0}. {1}', { 0: ++this.#tables, 1: table.title }), PAGE_MARGIN, SMALL, MUTED);
    this.#y += 1.6;
    draw(head, true);
    for (const row of rows) {
      const page = this.#page;
      this.#need(heightOf(row));
      if (this.#page !== page) draw(head, true);
      draw(row, false);
    }
    this.#y += 4;
    if (table.note) {
      for (const line of wrapText(table.note, SMALL, CONTENT_WIDTH)) {
        this.#need(4.2);
        this.#text(line, PAGE_MARGIN, SMALL, MUTED);
        this.#y += 4.2;
      }
    }
    this.#y += 2;
  }

  /** Texto de ancho fijo: un programa o la salida del monitor serie. */
  code(text: string): void {
    for (const line of wrapText(text.replaceAll('\t', '  '), CODE, CONTENT_WIDTH - 4, 'mono')) {
      this.#need(CODE_LINE);
      if (line !== '') this.#text(line, PAGE_MARGIN + 2, CODE, INK, { mono: true });
      this.#y += CODE_LINE;
    }
    this.#y += 3;
  }

  /** Hojas terminadas, con el nombre de la práctica y el número en el pie. */
  finish(name: string): Sheet[] {
    const last = this.#pages.at(-1);
    if (this.#pages.length > 1 && last?.prims.length === 0) this.#pages.pop();
    return this.#pages.map((p, i) => {
      const y = p.height - 11;
      const number = t('Página {0} de {1}', { 0: i + 1, 1: this.#pages.length });
      const room = p.width - 2 * PAGE_MARGIN - textWidth(number, SMALL) - 6;
      const [short = '', more] = wrapText(name, SMALL, room);
      return {
        title: number,
        width: p.width,
        height: p.height,
        prims: [
          ...p.prims,
          { t: 'text', x: PAGE_MARGIN, y, text: more === undefined ? short : `${short}…`, size: SMALL, color: MUTED },
          { t: 'text', x: p.width - PAGE_MARGIN, y, text: number, size: SMALL, color: MUTED, anchor: 'end' },
        ],
      };
    });
  }
}

/** Cada columna mide lo que su texto más largo; si no caben, se estrechan las más anchas. */
function columnWidths(table: ReportTable): number[] {
  const natural = table.head.map((h, i) => Math.max(textWidth(h, CELL, 'bold'), ...table.rows.map((r) => textWidth(r[i] ?? '', CELL))) + 2 * CELL_PAD + 0.1);
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= CONTENT_WIDTH) {
    // Aire entre columnas sin separar tanto que cueste seguir la fila.
    const extra = Math.min(8, (CONTENT_WIDTH - total) / natural.length);
    return natural.map((w) => w + extra);
  }
  let limit = CONTENT_WIDTH;
  const sum = (max: number) => natural.reduce((a, w) => a + Math.min(w, max), 0);
  while (limit > 5 && sum(limit) > CONTENT_WIDTH) limit -= 0.5;
  return natural.map((w) => Math.min(w, limit));
}
