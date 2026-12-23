import type { Point } from '../../../stores/circuit/geometry';
import type { PlacedFootprint } from './footprints';
import { PITCH_MM, type PcbLayout } from './layout';

/**
 * Serigrafía de la cara de las piezas: el contorno de cada cuerpo con su marca de
 * orientación, como se imprime sobre una placa de verdad. Todo en unidades de rejilla
 * (y hacia abajo); la hoja del PDF y el Gerber la pasan a milímetros.
 */

export type SilkShape =
  | { readonly t: 'poly'; readonly pts: readonly Point[]; readonly close?: boolean; readonly fill?: boolean; /** Grosor en mm (por defecto, SILK_MM). */ readonly width?: number; /** Cara (por defecto, la de las piezas). */ readonly side?: 'bottom' }
  | { readonly t: 'circle'; readonly c: Point; readonly r: number }
  | { readonly t: 'text'; readonly at: Point; readonly text: string; readonly size: number; readonly anchor: 'start' | 'middle' };

export interface PartSilk {
  readonly ref: string;
  readonly shapes: readonly SilkShape[];
  /** Caja del contorno, para colocar la referencia y el valor. */
  readonly box: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
}

const MM = 1 / PITCH_MM;

/** Marco local del cuerpo: u a lo largo del eje, v perpendicular; medidas en mm. */
function frameOf(fp: PlacedFootprint) {
  const u = fp.axis;
  const v = { x: -u.y, y: u.x };
  const at = (a: number, b: number): Point => ({ x: fp.center.x + (u.x * a + v.x * b) * MM, y: fp.center.y + (u.y * a + v.y * b) * MM });
  /** Coordenadas locales (mm) de una dirección de la placa. */
  const dir = (d: Point): Point => ({ x: d.x * u.x + d.y * u.y, y: d.x * v.x + d.y * v.y });
  return { at, dir };
}

const rect = (at: (a: number, b: number) => Point, l: number, w: number): SilkShape => ({
  t: 'poly',
  pts: [at(-l / 2, -w / 2), at(l / 2, -w / 2), at(l / 2, w / 2), at(-l / 2, w / 2)],
  close: true,
});

function ellipse(at: (a: number, b: number) => Point, l: number, w: number, n = 24): SilkShape {
  const pts: Point[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    pts.push(at((Math.cos(t) * l) / 2, (Math.sin(t) * w) / 2));
  }
  return { t: 'poly', pts, close: true };
}

/** Círculo de radio r (mm) con la cuerda a distancia f del centro hacia `m` cortada (cara plana). */
function flatCircle(at: (a: number, b: number) => Point, m: Point, r: number, f: number, n = 28): SilkShape {
  const ang = Math.atan2(m.y, m.x);
  const half = Math.acos(Math.min(1, f / r));
  const pts: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ang + half + (i / n) * (2 * Math.PI - 2 * half);
    pts.push(at(Math.cos(t) * r, Math.sin(t) * r));
  }
  return { t: 'poly', pts, close: true };
}

export function footprintSilk(fp: PlacedFootprint): SilkShape[] {
  const { at, dir } = frameOf(fp);
  const L = fp.length;
  const W = fp.width;
  const m = fp.mark ? dir(fp.mark) : { x: 1, y: 0 };
  const out: SilkShape[] = [];
  // Patillas de las axiales: del cuerpo hasta cerca de cada pad.
  const leads = () => {
    for (const p of fp.pads.values()) {
      const d = dir({ x: p.x - fp.center.x, y: p.y - fp.center.y });
      const a = d.x * PITCH_MM;
      const s = Math.sign(a);
      const end = Math.abs(a) - fp.padMm / 2 - 0.35;
      if (end > L / 2) out.push({ t: 'poly', pts: [at((s * L) / 2, 0), at(s * end, 0)] });
    }
  };
  switch (fp.style) {
    case 'resistor':
    case 'inductor':
      out.push(rect(at, L, W));
      leads();
      break;
    case 'diode':
    case 'glass-diode': {
      out.push(rect(at, L, W));
      const b = (m.x >= 0 ? 1 : -1) * L * 0.3;
      out.push({ t: 'poly', pts: [at(b, -W / 2), at(b, W / 2)] });
      out.push({ t: 'poly', pts: [at(b + (m.x >= 0 ? 0.35 : -0.35), -W / 2), at(b + (m.x >= 0 ? 0.35 : -0.35), W / 2)] });
      leads();
      break;
    }
    case 'disc':
    case 'ldr':
      out.push(ellipse(at, L, W));
      break;
    case 'electrolytic':
    case 'buzzer': {
      const r = L / 2;
      out.push(ellipse(at, L, L, 32));
      // Franja del negativo: una cuerda del lado del pin «−».
      const f = r * 0.55;
      const h = Math.sqrt(r * r - f * f);
      const s = m.x >= 0 ? 1 : -1;
      out.push({ t: 'poly', pts: [at(s * f, -h), at(s * f, h)] });
      if (fp.plus) {
        const d = dir({ x: fp.plus.x - fp.center.x, y: fp.plus.y - fp.center.y });
        const px = d.x * PITCH_MM + (d.x >= 0 ? 1 : -1) * 0.2;
        const py = -fp.padMm / 2 - 1.3;
        out.push({ t: 'poly', pts: [at(px - 0.6, py), at(px + 0.6, py)] }, { t: 'poly', pts: [at(px, py - 0.6), at(px, py + 0.6)] });
      }
      break;
    }
    case 'led':
      out.push(fp.mark ? flatCircle(at, m, L / 2, L / 2 - 0.6) : ellipse(at, L, L, 32));
      break;
    case 'button':
      out.push(rect(at, L, W), ellipse(at, 3.5, 3.5, 20));
      break;
    case 'pot':
      out.push(rect(at, L, W), ellipse(at, 6, 6, 24));
      break;
    case 'to92': {
      const r = L / 2;
      out.push(flatCircle(at, m, r, r * 0.45));
      break;
    }
    case 'to220': {
      out.push(rect(at, L, W));
      // Aleta metálica detrás de la cara frontal.
      const s = m.y >= 0 ? -1 : 1;
      out.push({ t: 'poly', pts: [at(-L / 2, (s * W) / 2 - s * 1.3), at(L / 2, (s * W) / 2 - s * 1.3)] });
      break;
    }
    case 'dip': {
      out.push(rect(at, L, W));
      // Muesca semicircular en el extremo de la patilla 1.
      const s = m.x >= 0 ? 1 : -1;
      const pts: Point[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = Math.PI / 2 + (i / 12) * Math.PI;
        pts.push(at(s * (L / 2 + Math.cos(t) * 1.1), Math.sin(t) * 1.1));
      }
      out.push({ t: 'poly', pts });
      break;
    }
    default:
      out.push(rect(at, L, W));
  }
  return out;
}

function boxOf(shapes: readonly SilkShape[], fp: PlacedFootprint) {
  const pts: Point[] = [...fp.pads.values()];
  for (const s of shapes) {
    if (s.t === 'poly') pts.push(...s.pts);
    else if (s.t === 'circle') pts.push({ x: s.c.x - s.r, y: s.c.y - s.r }, { x: s.c.x + s.r, y: s.c.y + s.r });
  }
  return {
    x0: Math.min(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    x1: Math.max(...pts.map((p) => p.x)),
    y1: Math.max(...pts.map((p) => p.y)),
  };
}

/** Serigrafía de todas las piezas de la placa, con su referencia (R1, Q2…). */
export function layoutSilk(layout: PcbLayout): readonly PartSilk[] {
  if (layout.imported) return layout.imported.silk;
  const out: PartSilk[] = [];
  for (const part of layout.parts) {
    const fp = part.footprint;
    if (!fp) continue;
    const shapes = footprintSilk(fp);
    const box = boxOf(shapes, fp);
    const horizontal = box.x1 - box.x0 >= box.y1 - box.y0;
    const text: SilkShape = horizontal
      ? { t: 'text', at: { x: (box.x0 + box.x1) / 2, y: box.y0 - 0.25 }, text: part.inst.ref, size: 1.5, anchor: 'middle' }
      : { t: 'text', at: { x: box.x1 + 0.25, y: (box.y0 + box.y1) / 2 + 0.25 }, text: part.inst.ref, size: 1.5, anchor: 'start' };
    out.push({ ref: part.inst.ref, shapes: [...shapes, text], box });
  }
  return out;
}
