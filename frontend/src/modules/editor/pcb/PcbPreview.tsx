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
    const traces = (list: readonly PcbSegment[]) => list.map((s, i) => <path key={i} d={line([s.a, s.b])} strokeWidth={s.width ?? TRACE_MM} />);
    return {
      at,
      plane: layout.plane ? [...layout.plane.runs, ...layout.plane.spokes].map((r) => line([r.a, r.b])).join('') : '',
      bottom: traces(layout.traces.filter((s) => s.layer !== 'top')),
      top: traces(layout.traces.filter((s) => s.layer === 'top')),
      silk: layoutSilk(layout).flatMap((part) =>
        part.shapes.map((s, i) => {
          const key = `${part.ref}-${i}`;
          if (s.t === 'poly') return <path key={key} d={`${line(s.pts)}${s.close ? 'Z' : ''}`} />;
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
      <path d={`M3 0H${n(width)}V${n(height)}H0V3Z`} fill="#0f2f24" stroke="#facc15" strokeWidth={0.2} />
      {layers.bottom ? (
        <g stroke="#2563eb">
          {drawing.plane ? <path d={drawing.plane} strokeWidth={PLANE_BRUSH_MM} stroke="#1e40af" data-plane /> : null}
          {drawing.bottom}
        </g>
      ) : null}
      {layers.top ? (
        <g stroke="#dc2626" strokeOpacity={0.85}>
          {drawing.top}
        </g>
      ) : null}
      {layout.pads.map((p, i) => (
        <g key={i}>
          <title>{p.pins.join(', ')}</title>
          <circle cx={at(p).x} cy={at(p).y} r={p.diameter / 2} fill="#d4a94a" />
          <circle cx={at(p).x} cy={at(p).y} r={p.drill / 2} fill="#0f172a" />
        </g>
      ))}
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
