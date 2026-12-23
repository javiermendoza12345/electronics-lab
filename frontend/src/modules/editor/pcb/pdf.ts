import type { Point } from '../../../stores/circuit/geometry';
import type { Prim, Sheet } from './sheets';

/**
 * PDF vectorial mínimo (sin dependencias) con una página por hoja, a tamaño real:
 * 1 mm de la hoja es 1 mm en el papel si se imprime al 100 %.
 */

const PT = 72 / 25.4;
const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

function rgb(hex: string): string {
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((c) => n(c / 255)).join(' ');
}

/** Texto en WinAnsi (Latin-1) con los caracteres especiales escapados en octal. */
export function pdfString(text: string): string {
  const map: Record<string, string> = { '−': '-', '–': '-', '—': '-', '…': '...', 'Ω': 'Ohm', '×': 'x', '«': '"', '»': '"' };
  let out = '';
  for (const ch of text) {
    const c = map[ch] ?? ch;
    for (const d of c) {
      const code = d.codePointAt(0) ?? 0;
      if (d === '(' || d === ')' || d === '\\') out += `\\${d}`;
      else if (code >= 32 && code < 127) out += d;
      else if (code >= 160 && code <= 255) out += `\\${code.toString(8).padStart(3, '0')}`;
      else out += '?';
    }
  }
  return `(${out})`;
}

/** Ancho aproximado de Helvetica (en em) para centrar textos. */
const textWidth = (text: string, size: number, bold: boolean): number => text.length * size * (bold ? 0.58 : 0.53);

function primOps(p: Prim, h: number): string[] {
  const X = (x: number) => n(x * PT);
  const Y = (y: number) => n((h - y) * PT);
  switch (p.t) {
    case 'poly': {
      const ops = [`${n(p.w * PT)} w`, `${rgb(p.color)} RG`, p.dash ? `[${p.dash.map((d) => n(d * PT)).join(' ')}] 0 d` : '[] 0 d'];
      const [first, ...rest] = p.pts as Point[];
      if (!first) return [];
      ops.push(`${X(first.x)} ${Y(first.y)} m`, ...rest.map((q) => `${X(q.x)} ${Y(q.y)} l`));
      // Sin borde (grosor 0), solo el interior: en PDF un trazo de 0 es la línea más fina posible.
      if (p.fill) ops.push(`${rgb(p.fill)} rg`, p.w > 0 ? 'h B' : 'h f');
      else ops.push(p.close ? 'h S' : 'S');
      return ops;
    }
    case 'circle': {
      // Cuatro curvas de Bézier (k = 0,5523) aproximan el círculo.
      const k = 0.5523 * p.r;
      const { x, y, r } = p;
      const path = [
        `${X(x + r)} ${Y(y)} m`,
        `${X(x + r)} ${Y(y + k)} ${X(x + k)} ${Y(y + r)} ${X(x)} ${Y(y + r)} c`,
        `${X(x - k)} ${Y(y + r)} ${X(x - r)} ${Y(y + k)} ${X(x - r)} ${Y(y)} c`,
        `${X(x - r)} ${Y(y - k)} ${X(x - k)} ${Y(y - r)} ${X(x)} ${Y(y - r)} c`,
        `${X(x + k)} ${Y(y - r)} ${X(x + r)} ${Y(y - k)} ${X(x + r)} ${Y(y)} c`,
      ];
      const ops = ['[] 0 d', ...path];
      if (p.fill && p.stroke) ops.unshift(`${rgb(p.fill)} rg`, `${rgb(p.stroke)} RG`, `${n((p.w ?? 0.25) * PT)} w`);
      else if (p.fill) ops.unshift(`${rgb(p.fill)} rg`);
      else if (p.stroke) ops.unshift(`${rgb(p.stroke)} RG`, `${n((p.w ?? 0.25) * PT)} w`);
      ops.push(p.fill && p.stroke ? 'B' : p.fill ? 'f' : 'S');
      return ops;
    }
    case 'text': {
      const w = textWidth(p.text, p.size, p.bold === true);
      const x = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x;
      return ['BT', `/${p.bold ? 'F2' : 'F1'} ${n(p.size * PT)} Tf`, `${rgb(p.color)} rg`, `${X(x)} ${Y(p.y)} Td`, `${pdfString(p.text)} Tj`, 'ET'];
    }
  }
}

export function sheetsPdf(sheets: readonly Sheet[], title: string): Uint8Array<ArrayBuffer> {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  const catalog = add('');
  const pagesId = add('');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const info = add(`<< /Title ${pdfString(title)} /Creator (Electronics Lab) >>`);
  const kids: number[] = [];
  for (const s of sheets) {
    const content = ['1 J 1 j', ...s.prims.flatMap((p) => primOps(p, s.height))].join('\n');
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(s.width * PT)} ${n(s.height * PT)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R /ViewerPreferences << /PrintScaling /None >> >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${o.toString().padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Todo es ASCII (los acentos van escapados), así que cada carácter es un byte.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.codePointAt(i) ?? 0;
  return bytes;
}
