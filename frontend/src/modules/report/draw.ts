import { envelope } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { L0, L1, LX, valueAt } from '@elab/digital';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { SERIES_COLORS, logTicks, niceTicks, range } from '../../components/Plot';
import { busText, changes } from '../../components/TimingDiagram';
import { circuitBounds, componentBounds, toWorld, wirePath, type Point, type Rect, type Resolver } from '../../stores/circuit/geometry';
import { displayValue } from '../editor/export-image';
import { textWidth } from '../editor/pcb/pdf-text';
import type { Prim } from '../editor/pcb/sheets';
import type { ReportChart, ReportTiming } from './data';

/** Figuras del informe como trazos vectoriales, en milímetros de la hoja. */

export const INK = '#1e293b';
export const MUTED = '#475569';
export const RULE = '#cbd5e1';
const GRID = '#e2e8f0';
const LABEL = '#1d4ed8';

/** Margen alrededor del circuito para que quepan los rótulos, en unidades de rejilla. */
const MARGIN = 2.5;
/** Un punto de la rejilla nunca mide más: un circuito de dos piezas no llena la hoja. */
const MAX_UNIT_MM = 2.6;

export interface Figure {
  readonly width: number;
  readonly height: number;
  readonly prims: readonly Prim[];
}

/** Caja del dibujo con el sitio que piden los rótulos, que pueden salirse de los símbolos. */
function drawingBounds(circuit: Circuit, resolve: Resolver): Rect | null {
  const b = circuitBounds(circuit, resolve);
  if (!b) return null;
  let right = b.x + b.width;
  for (const l of circuit.labels) right = Math.max(right, l.position.x + 0.4 + textWidth(l.name, 1.2, 'bold'));
  for (const c of circuit.components) {
    const def = resolve(c.typeId);
    if (!def || c.typeId === 'power.ground') continue;
    const box = componentBounds(c, def);
    if (box.width < box.height) right = Math.max(right, box.x + box.width + 0.6 + Math.max(textWidth(c.ref, 1.1, 'bold'), textWidth(displayValue(def, c) ?? '', 1.1)));
  }
  return { x: b.x - MARGIN, y: b.y - MARGIN, width: right - b.x + 2 * MARGIN, height: b.height + 2 * MARGIN };
}

/** Milímetros por unidad de rejilla con los que el circuito cabe en una caja. */
export function circuitScale(circuit: Circuit, resolve: Resolver, width: number, height: number): number {
  const b = drawingBounds(circuit, resolve);
  return b ? Math.min(MAX_UNIT_MM, width / b.width, height / b.height) : 0;
}

/** Esquema con símbolos, cables, uniones, etiquetas, referencias y valores. */
export function circuitFigure(circuit: Circuit, resolve: Resolver, width: number, height: number): Figure | null {
  const b = drawingBounds(circuit, resolve);
  if (!b) return null;
  const k = circuitScale(circuit, resolve, width, height);
  const at = (p: Point): Point => ({ x: (p.x - b.x) * k, y: (p.y - b.y) * k });
  const line = Math.min(0.35, 0.18 * k);
  const out: Prim[] = [];
  for (const w of circuit.wires) {
    const path = wirePath(circuit, w, resolve);
    if (path) out.push({ t: 'poly', pts: path.map(at), w: line, color: w.color ?? INK });
  }
  for (const c of circuit.components) out.push(...componentPrims(c, resolve, at, k, line));
  for (const j of circuit.junctions) out.push({ t: 'circle', ...at(j.position), r: 0.3 * k, fill: INK });
  for (const l of circuit.labels) out.push({ t: 'text', ...at({ x: l.position.x + 0.4, y: l.position.y - 0.5 }), text: l.name, size: 1.2 * k, color: LABEL, bold: true });
  return { width: b.width * k, height: b.height * k, prims: out };
}

function pairs(values: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < values.length; i += 2) out.push({ x: values[i] ?? 0, y: values[i + 1] ?? 0 });
  return out;
}

function componentPrims(c: ComponentInstance, resolve: Resolver, at: (p: Point) => Point, k: number, line: number): Prim[] {
  const def = resolve(c.typeId);
  if (!def) return [];
  const world = (p: Point) => at(toWorld(c, p));
  const out: Prim[] = def.symbol.shapes.map((s): Prim => {
    switch (s.type) {
      case 'line':
        return { t: 'poly', pts: pairs(s.points).map(world), w: line, color: INK };
      case 'polygon':
        return { t: 'poly', pts: pairs(s.points).map(world), w: line, color: INK, close: true, ...(s.filled ? { fill: INK } : {}) };
      case 'rect': {
        const corners = [s.x, s.y, s.x + s.width, s.y, s.x + s.width, s.y + s.height, s.x, s.y + s.height];
        return { t: 'poly', pts: pairs(corners).map(world), w: line, color: INK, close: true };
      }
      case 'circle':
        return { t: 'circle', ...world(s), r: s.radius * k, stroke: INK, w: line };
      case 'text': {
        // Los textos del símbolo no giran con la pieza, para que se lean.
        const size = ((s.size ?? 13) / 10) * k;
        const p = world(s);
        return { t: 'text', x: p.x, y: p.y + size * 0.36, text: s.text, size, color: INK, anchor: 'middle' };
      }
    }
  });
  if (c.typeId === 'power.ground') return out;
  const box = componentBounds(c, def);
  const horizontal = box.width >= box.height;
  const value = def.valueProperty === undefined ? undefined : displayValue(def, c);
  const x = horizontal ? box.x + box.width / 2 : box.x + box.width + 0.6;
  const middle = box.y + box.height / 2;
  const label = { t: 'text', size: 1.1 * k, anchor: horizontal ? 'middle' : 'start' } as const;
  out.push({ ...label, ...at({ x, y: horizontal ? box.y - 0.6 : middle - 0.4 }), text: c.ref, color: INK, bold: true });
  // El valor de una entrada lógica va dentro de su recuadro, como en el lienzo.
  if (value && c.typeId === 'logic.input') out.push({ ...label, ...at({ x: box.x + box.width * 0.4, y: middle + 0.4 }), text: value, color: INK, anchor: 'middle' });
  else if (value) out.push({ ...label, ...at({ x, y: horizontal ? box.y + box.height + 1.4 : middle + 1.1 }), text: value, color: MUTED });
  return out;
}

const PLOT_HEIGHT = 58;
const TICK = 2.5;
const LEGEND = 3;
/** Trazo de cada curva, en mm: en una fotocopia los colores no se distinguen. */
const DASHES: readonly (readonly number[] | null)[] = [null, [2, 1], [0.5, 1], [3, 1, 0.5, 1]];
const MAX_POINTS = 1200;

/** Gráfica con ejes, rejilla y leyenda (si hay más de una curva). */
export function chartFigure(chart: ReportChart, width: number): Figure {
  const { series, logX } = chart;
  const area = { left: 17, right: width - 4, top: series.length > 1 ? 7 : 3, bottom: PLOT_HEIGHT - 6 };
  const [x0, x1] = range(series.map((s) => s.x), logX);
  const [lo, hi] = range(series.map((s) => s.y), false);
  const pad = (hi - lo) * 0.06;
  const [y0, y1] = [lo - pad, hi + pad];
  const position = (v: number) => (logX ? Math.log10(v / x0) / Math.log10(x1 / x0) : (v - x0) / (x1 - x0));
  const fx = (v: number) => area.left + position(v) * (area.right - area.left);
  const fy = (v: number) => area.bottom - ((v - y0) / (y1 - y0)) * (area.bottom - area.top);
  const out: Prim[] = [];
  for (const v of logX ? logTicks(x0, x1) : niceTicks(x0, x1)) {
    out.push({ t: 'poly', pts: [{ x: fx(v), y: area.top }, { x: fx(v), y: area.bottom }], w: 0.15, color: GRID });
    out.push({ t: 'text', x: fx(v), y: area.bottom + 4, text: formatEngineering(v, chart.xUnit, 3), size: TICK, color: MUTED, anchor: 'middle' });
  }
  for (const v of niceTicks(y0, y1, 5)) {
    out.push({ t: 'poly', pts: [{ x: area.left, y: fy(v) }, { x: area.right, y: fy(v) }], w: 0.15, color: GRID });
    out.push({ t: 'text', x: area.left - 1.5, y: fy(v) + 0.9, text: formatEngineering(v, chart.yUnit, 3), size: TICK, color: MUTED, anchor: 'end' });
  }
  const frame = [{ x: area.left, y: area.top }, { x: area.right, y: area.top }, { x: area.right, y: area.bottom }, { x: area.left, y: area.bottom }];
  out.push({ t: 'poly', pts: frame, w: 0.2, color: '#94a3b8', close: true });

  let legendX = area.left;
  series.forEach((s, i) => {
    const color = SERIES_COLORS[i] ?? INK;
    const dash = DASHES[i] ?? null;
    const stroke = { t: 'poly', w: 0.4, color, ...(dash ? { dash } : {}) } as const;
    // La envolvente conserva los picos aunque la señal tenga cientos de miles de puntos.
    const e = envelope(s.x, s.y, MAX_POINTS, logX);
    let run: Point[] = [];
    const flush = () => {
      if (run.length > 1) out.push({ ...stroke, pts: run });
      run = [];
    };
    e.x.forEach((x, j) => {
      const y = e.y[j] ?? Number.NaN;
      if (!Number.isFinite(y) || (logX && x <= 0)) return flush();
      run.push({ x: fx(x), y: fy(y) });
    });
    flush();
    if (chart.markers) s.x.forEach((x, j) => Number.isFinite(s.y[j]) && out.push({ t: 'circle', x: fx(x), y: fy(s.y[j] ?? 0), r: 0.9, fill: color }));
    if (series.length > 1) {
      out.push({ ...stroke, pts: [{ x: legendX, y: 3 }, { x: legendX + 8, y: 3 }] });
      out.push({ t: 'text', x: legendX + 9.5, y: 4, text: s.name, size: LEGEND, color: INK });
      legendX += 15 + textWidth(s.name, LEGEND);
    }
  });
  return { width, height: PLOT_HEIGHT, prims: out };
}

const ROW = 7.5;
/** Con más flancos que estos por señal, el papel solo enseñaría una mancha. */
const MAX_EDGES = 2000;

/** Cronograma: una fila por señal; los buses llevan su valor hexadecimal. */
export function timingFigure(timing: ReportTiming, width: number, rows: number): Figure {
  const signals = timing.signals.slice(0, rows);
  const span = Math.max(1, timing.stop);
  const left = 18;
  const bottom = signals.length * ROW + 1;
  const fx = (ns: number) => left + (Math.min(ns, span) / span) * (width - 4 - left);
  const out: Prim[] = [];
  for (const s of niceTicks(0, span / 1e9)) {
    out.push({ t: 'poly', pts: [{ x: fx(s * 1e9), y: 0 }, { x: fx(s * 1e9), y: bottom }], w: 0.15, color: GRID });
    out.push({ t: 'text', x: fx(s * 1e9), y: bottom + 4, text: formatEngineering(s, 's', 3), size: TICK, color: MUTED, anchor: 'middle' });
  }
  signals.forEach((s, row) => {
    const high = row * ROW + 1.5;
    const low = high + ROW - 3;
    const mid = (high + low) / 2;
    out.push({ t: 'text', x: left - 2, y: mid + 1, text: s.label, size: LEGEND, color: INK, anchor: 'end' });
    const times = changes(s, timing.waves).filter((at) => at <= span).slice(0, MAX_EDGES);
    const wave: Point[] = [];
    times.forEach((at, i) => {
      const [a, b] = [fx(at), fx(times[i + 1] ?? span)];
      if (s.bus) {
        const text = busText(s, timing.waves, at);
        const slant = Math.min(0.8, (b - a) / 2);
        const box = [{ x: a, y: mid }, { x: a + slant, y: high }, { x: b - slant, y: high }, { x: b, y: mid }, { x: b - slant, y: low }, { x: a + slant, y: low }];
        out.push({ t: 'poly', pts: box, w: 0.25, color: SERIES_COLORS[0] ?? INK, close: true });
        if (b - a > 3) out.push({ t: 'text', x: (a + b) / 2, y: mid + 1, text, size: LEGEND, color: INK, anchor: 'middle' });
        return;
      }
      const net = s.nets[0];
      const v = net ? valueAt(timing.waves[net], at) : LX;
      if (v === LX) {
        const box = [{ x: a, y: high }, { x: b, y: high }, { x: b, y: low }, { x: a, y: low }];
        out.push({ t: 'poly', pts: box, w: 0.2, color: '#dc2626', close: true, fill: '#fee2e2' });
      }
      let y = mid;
      if (v === L1) y = high;
      else if (v === L0) y = low;
      wave.push({ x: a, y }, { x: b, y });
    });
    if (wave.length > 1) out.push({ t: 'poly', pts: wave, w: 0.4, color: '#047857' });
  });
  return { width, height: bottom + 6, prims: out };
}
