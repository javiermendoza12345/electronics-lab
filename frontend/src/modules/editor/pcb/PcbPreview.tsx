import { useMemo } from 'react';
import type { Point } from '../../../stores/circuit/geometry';
import { t } from '../../../app/i18n';
import type { DrcIssue } from './drc';
import { PITCH_MM, type PcbLayout, type PcbSegment } from './layout';
import { PLANE_BRUSH_MM } from './plane';
import { TRACE_MM } from './sheets';
import { layoutSilk } from './silk';

export interface PreviewLayers {
  readonly top: boolean;
  readonly bottom: boolean;
  readonly silk: boolean;
  /** Capas interiores (solo en placas importadas). */
  readonly inner?: boolean;
}

const n = (v: number): string => (Math.round(v * 100) / 100).toString();

/** Placa vista desde arriba: abajo en azul, arriba en rojo (los colores de KiCad), en milímetros. */
export function PcbPreview({ layout, name, layers, issues, selected }: { readonly layout: PcbLayout; readonly name: string; readonly layers: PreviewLayers; readonly issues: readonly DrcIssue[]; readonly selected: DrcIssue | null }) {
  const { board } = layout;
  const width = board.width * PITCH_MM;
  const height = board.height * PITCH_MM;
  const drawing = useMemo(() => {
    const at = (p: Point): Point => ({ x: (p.x - board.x) * PITCH_MM, y: (p.y - board.y) * PITCH_MM });
    const line = (pts: readonly Point[]) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${n(at(p).x)} ${n(at(p).y)}`).join('');
    // Una sola línea por grosor: una placa importada puede traer miles de tramos.
    const traces = (list: readonly PcbSegment[]) => {
      const byWidth = new Map<number, string[]>();
      for (const s of list) {
        const w = s.width ?? TRACE_MM;
        const same = byWidth.get(w);
        if (same) same.push(line([s.a, s.b]));
        else byWidth.set(w, [line([s.a, s.b])]);
      }
      return [...byWidth].map(([w, d]) => <path key={w} d={d.join('')} strokeWidth={w} />);
    };
    const { imported } = layout;
    const areas = (polys: readonly (readonly Point[])[]): string => polys.map((p) => `${line(p)}Z`).join('');
    const fills = (layer: 'top' | 'bottom') => areas((imported?.fills ?? []).filter((f) => f.layer === layer).map((f) => f.pts));
    const rect = `M3 0H${n(board.width * PITCH_MM)}V${n(board.height * PITCH_MM)}H0V3Z`;
    return {
      at,
      areas,
      outline: imported ? areas(imported.outline.map((o) => o.pts)) : rect,
      topFill: fills('top'),
      bottomFill: fills('bottom'),
      inner: (imported?.inner ?? []).map((l) => (
        <g key={l.name}>
          <path d={areas(l.fills.map((f) => f.pts))} fill="#a16207" fillOpacity={0.35} stroke="none" />
          {traces(l.traces)}
        </g>
      )),
      plane: layout.plane ? [...layout.plane.runs, ...layout.plane.spokes].map((r) => line([r.a, r.b])).join('') : '',
      bottom: traces(layout.traces.filter((s) => s.layer !== 'top')),
      top: traces(layout.traces.filter((s) => s.layer === 'top')),
      silk: layoutSilk(layout).flatMap((part) =>
        part.shapes.map((s, i) => {
          const key = `${part.ref}-${i}`;
          if (s.t === 'poly') return <path key={key} d={`${line(s.pts)}${s.close ? 'Z' : ''}`} {...(s.width === undefined ? {} : { strokeWidth: s.width })} {...(s.fill ? { fill: '#e2e8f0' } : {})} {...(s.side ? { opacity: 0.45 } : {})} />;
          if (s.t === 'circle') return <circle key={key} cx={at(s.c).x} cy={at(s.c).y} r={s.r * PITCH_MM} />;
          return (
            <text key={key} x={at(s.at).x} y={at(s.at).y} fontSize={2} textAnchor={s.anchor} fill="#f8fafc" stroke="none">
              {s.text}
            </text>
          );
        }),
      ),
    };
  }, [layout, board]);
  const { at } = drawing;
  return (
    <svg viewBox={`-1 -1 ${n(width + 2)} ${n(height + 2)}`} role="img" aria-label={t('Placa de {0}', { 0: name })} className="max-h-[56vh] w-full rounded bg-slate-900" strokeLinecap="round" strokeLinejoin="round" fill="none" data-pcb-preview>
      <path d={drawing.outline} fillRule="evenodd" fill="#0f2f24" stroke="#facc15" strokeWidth={0.2} />
      {layers.bottom ? (
        <g stroke="#2563eb">
          {drawing.bottomFill ? <path d={drawing.bottomFill} stroke="none" fill="#1e40af" fillOpacity={0.7} data-fill /> : null}
          {drawing.plane ? <path d={drawing.plane} strokeWidth={PLANE_BRUSH_MM} stroke="#1e40af" data-plane /> : null}
          {drawing.bottom}
        </g>
      ) : null}
      {layers.inner ? <g stroke="#ca8a04">{drawing.inner}</g> : null}
      {layers.top ? (
        <g stroke="#dc2626" strokeOpacity={0.85}>
          {drawing.topFill ? <path d={drawing.topFill} stroke="none" fill="#991b1b" fillOpacity={0.6} data-fill /> : null}
          {drawing.top}
        </g>
      ) : null}
      {layout.pads.map((p, i) => {
        const c = at(p);
        // Los de superficie, solo con su cara a la vista.
        if (p.layers && p.drill === 0 && !p.layers.some((l) => layers[l])) return null;
        const hole = p.slot ? { x: p.slot.x * PITCH_MM, y: p.slot.y * PITCH_MM } : null;
        return (
          <g key={i} data-pad>
            <title>{p.pins.join(', ')}</title>
            {p.shape ? <path d={drawing.areas(p.shape)} fill={p.drill === 0 && !p.layers?.includes('top') ? '#8aa4d6' : '#d4a94a'} /> : <circle cx={c.x} cy={c.y} r={p.diameter / 2} fill="#d4a94a" />}
            {hole ? <path d={`M${n(c.x - hole.x)} ${n(c.y - hole.y)}L${n(c.x + hole.x)} ${n(c.y + hole.y)}`} stroke="#0f172a" strokeWidth={p.drill} /> : p.drill > 0 ? <circle cx={c.x} cy={c.y} r={p.drill / 2} fill="#0f172a" /> : null}
          </g>
        );
      })}
      {layout.vias.map((v, i) => (
        <g key={i} data-via>
          <circle cx={at(v).x} cy={at(v).y} r={v.diameter / 2} fill="#94a3b8" />
          <circle cx={at(v).x} cy={at(v).y} r={v.drill / 2} fill="#0f172a" />
        </g>
      ))}
      {layout.jumpers.map((j, i) => (
        <line key={i} x1={at(j.a).x} y1={at(j.a).y} x2={at(j.b).x} y2={at(j.b).y} stroke="#fb923c" strokeWidth={0.6} strokeDasharray="1.2 0.9" />
      ))}
      {layers.silk ? (
        <g stroke="#e2e8f0" strokeWidth={0.2}>
          {drawing.silk}
        </g>
      ) : null}
      {issues.map((issue, i) => (
        <circle key={i} cx={at(issue.at).x} cy={at(issue.at).y} r={issue === selected ? 3 : 1.6} stroke={issue.severity === 'error' ? '#f43f5e' : '#fbbf24'} strokeWidth={issue === selected ? 0.8 : 0.35} />
      ))}
    </svg>
  );
}
