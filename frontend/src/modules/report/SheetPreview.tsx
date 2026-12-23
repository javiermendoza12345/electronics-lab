import { memo } from 'react';
import type { Prim, Sheet } from '../editor/pcb/sheets';

const n = (v: number): number => Math.round(v * 100) / 100;

/** Una hoja del PDF en pantalla, con los mismos trazos. */
export const SheetPreview = memo(function SheetPreview({ sheet }: { readonly sheet: Sheet }) {
  return (
    <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} role="img" aria-label={sheet.title} className="w-full rounded border border-slate-200 bg-white shadow-sm" fontFamily="Helvetica, Arial, sans-serif" strokeLinecap="round" strokeLinejoin="round" data-report-page>
      {sheet.prims.map((p, i) => (
        // Las hojas se rehacen enteras: el orden de los trazos es su identidad.
        <PrimShape key={i} prim={p} />
      ))}
    </svg>
  );
});

function PrimShape({ prim: p }: { readonly prim: Prim }) {
  switch (p.t) {
    case 'poly': {
      const points = p.pts.map((q) => `${n(q.x)} ${n(q.y)}`).join('L');
      const d = `M${points}${p.close ? 'Z' : ''}`;
      return <path d={d} fill={p.fill ?? 'none'} stroke={p.color} strokeWidth={p.w} {...(p.dash ? { strokeDasharray: p.dash.join(' ') } : {})} />;
    }
    case 'circle':
      return <circle cx={n(p.x)} cy={n(p.y)} r={p.r} fill={p.fill ?? 'none'} stroke={p.stroke ?? 'none'} strokeWidth={p.w ?? 0.25} />;
    case 'text':
      return (
        <text x={n(p.x)} y={n(p.y)} fontSize={p.size} fill={p.color} textAnchor={p.anchor ?? 'start'} fontWeight={p.bold ? 'bold' : 'normal'} {...(p.mono ? { fontFamily: 'Courier, monospace' } : {})} style={{ whiteSpace: 'pre' }}>
          {p.text}
        </text>
      );
  }
}
