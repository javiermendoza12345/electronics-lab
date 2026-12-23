import { envelope } from '@elab/analog';
import { formatEngineering } from '@elab/component-sdk';
import { useEffect, useRef, useState } from 'react';

export interface Series {
  readonly name: string;
  readonly color: string;
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** Curva de contexto: no aparece en la lectura del ratón. */
  readonly quiet?: boolean;
}

export interface PlotProps {
  readonly series: readonly Series[];
  readonly xUnit: string;
  readonly yUnit: string;
  readonly logX?: boolean;
  readonly height?: number;
  /** Marca cada punto además de unirlos con líneas (pocas muestras, como un barrido). */
  readonly markers?: boolean;
  readonly label: string;
}

export const SERIES_COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#0891b2', '#be185d', '#4b5563'];

const PAD = { left: 64, right: 12, top: 10, bottom: 26 };

/** Escala "bonita" de marcas para un intervalo lineal. */
export function niceTicks(min: number, max: number, target = 6): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export function range(values: readonly Float64Array[], log: boolean): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const arr of values) {
    for (const v of arr) {
      if (!Number.isFinite(v) || (log && v <= 0)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!Number.isFinite(lo)) return [0, 1];
  if (hi === lo) return log ? [lo / 10, hi * 10] : [lo - (Math.abs(lo) || 1), hi + (Math.abs(hi) || 1)];
  return [lo, hi];
}

/** Índice del punto con x más cercana (los ejes son crecientes). */
function nearest(x: Float64Array, value: number): number {
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((x[mid] ?? 0) < value) lo = mid;
    else hi = mid;
  }
  return Math.abs((x[lo] ?? 0) - value) <= Math.abs((x[hi] ?? 0) - value) ? lo : hi;
}

/** Gráfica de líneas en canvas: eje X lineal o logarítmico, rejilla y lectura con el ratón. */
export function Plot({ series, xUnit, yUnit, logX = false, markers = false, height = 200, label }: PlotProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setWidth(Math.max(200, e.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [x0, x1] = range(series.map((s) => s.x), logX);
  const [yMin, yMax] = range(series.map((s) => s.y), false);
  const yPad = (yMax - yMin) * 0.06;
  const y0 = yMin - yPad;
  const y1 = yMax + yPad;
  const fx = (v: number): number => {
    const t = logX ? (Math.log10(v) - Math.log10(x0)) / (Math.log10(x1) - Math.log10(x0)) : (v - x0) / (x1 - x0);
    return PAD.left + t * (width - PAD.left - PAD.right);
  };
  const fy = (v: number): number => PAD.top + (1 - (v - y0) / (y1 - y0)) * (height - PAD.top - PAD.bottom);
  const invX = (px: number): number => {
    const t = (px - PAD.left) / (width - PAD.left - PAD.right);
    return logX ? 10 ** (Math.log10(x0) + t * (Math.log10(x1) - Math.log10(x0))) : x0 + t * (x1 - x0);
  };

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';

    // Rejilla y marcas.
    ctx.strokeStyle = '#e2e8f0';
    ctx.fillStyle = '#64748b';
    ctx.lineWidth = 1;
    const xt = logX ? logTicks(x0, x1) : niceTicks(x0, x1);
    ctx.textAlign = 'center';
    for (const v of xt) {
      const px = fx(v);
      ctx.beginPath();
      ctx.moveTo(px, PAD.top);
      ctx.lineTo(px, height - PAD.bottom);
      ctx.stroke();
      ctx.fillText(formatEngineering(v, xUnit, 3), px, height - 8);
    }
    ctx.textAlign = 'right';
    for (const v of niceTicks(y0, y1, 5)) {
      const py = fy(v);
      ctx.beginPath();
      ctx.moveTo(PAD.left, py);
      ctx.lineTo(width - PAD.right, py);
      ctx.stroke();
      ctx.fillText(formatEngineering(v, yUnit, 3), PAD.left - 6, py + 4);
    }
    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(PAD.left, PAD.top, width - PAD.left - PAD.right, height - PAD.top - PAD.bottom);

    // Series.
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD.left, PAD.top, width - PAD.left - PAD.right, height - PAD.top - PAD.bottom);
    ctx.clip();
    ctx.lineWidth = 1.5;
    for (const full of series) {
      // Con millones de puntos se dibuja la envolvente: dos por píxel, sin perder ningún pico.
      const s = { color: full.color, ...envelope(full.x, full.y, Math.max(1000, 4 * width), logX) };
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < s.x.length; i++) {
        const xv = s.x[i] ?? 0;
        const yv = s.y[i] ?? 0;
        if (!Number.isFinite(yv) || (logX && xv <= 0)) continue;
        if (started) ctx.lineTo(fx(xv), fy(yv));
        else ctx.moveTo(fx(xv), fy(yv));
        started = true;
      }
      ctx.stroke();
      if (markers) drawMarkers(ctx, s, fx, fy);
    }
    ctx.restore();

    if (hover !== null) {
      ctx.strokeStyle = '#334155';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(fx(hover), PAD.top);
      ctx.lineTo(fx(hover), height - PAD.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  const readout =
    hover === null
      ? null
      : series.filter((s) => !s.quiet).map((s) => {
          const i = nearest(s.x, hover);
          return { name: s.name, color: s.color, value: s.y[i] ?? Number.NaN, at: s.x[i] ?? Number.NaN };
        });

  return (
    <div ref={wrap} className="paper relative w-full rounded-md bg-surface" aria-label={label} role="img">
      <canvas
        ref={canvas}
        style={{ width, height }}
        onMouseMove={(e) => {
          const px = e.nativeEvent.offsetX;
          setHover(px >= PAD.left && px <= width - PAD.right ? invX(px) : null);
        }}
        onMouseLeave={() => setHover(null)}
      />
      {readout && readout[0] ? (
        <div className="pointer-events-none absolute right-3 top-2 rounded bg-surface/95 px-2 py-1 font-mono text-[11px] shadow">
          <div className="text-slate-500">{formatEngineering(readout[0].at, xUnit, 5)}</div>
          {readout.map((r) => (
            <div key={r.name} style={{ color: r.color }}>
              {r.name}: {formatEngineering(r.value, yUnit, 5)}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Punto de 8 px con un borde del color del fondo, para que destaque sobre la línea. */
function drawMarkers(ctx: CanvasRenderingContext2D, s: Pick<Series, 'x' | 'y' | 'color'>, fx: (v: number) => number, fy: (v: number) => number): void {
  ctx.save();
  ctx.fillStyle = s.color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  s.x.forEach((x, i) => {
    const y = s.y[i] ?? Number.NaN;
    if (!Number.isFinite(y)) return;
    ctx.beginPath();
    ctx.arc(fx(x), fy(y), 5, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}

export function logTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
    const v = 10 ** e;
    if (v >= min * 0.999 && v <= max * 1.001) out.push(v);
  }
  return out.length > 0 ? out : [min, max];
}
