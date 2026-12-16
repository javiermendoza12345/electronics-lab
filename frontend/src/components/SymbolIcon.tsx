import type { ComponentDefinition, SymbolShape } from '@elab/component-sdk';
import { localBounds } from '../stores/circuit/geometry';

/** Miniatura SVG del símbolo de un componente, para la biblioteca. */
export function SymbolIcon({ def, size = 40 }: { readonly def: ComponentDefinition; readonly size?: number }) {
  const b = localBounds(def);
  const pad = 0.6;
  const side = Math.max(b.width, b.height) + 2 * pad;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${cx - side / 2} ${cy - side / 2} ${side} ${side}`}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth={side / 28}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {def.symbol.shapes.map((shape, i) => (
        <SvgShape key={i} shape={shape} fontSize={side / 6} />
      ))}
    </svg>
  );
}

export function SvgShape({ shape, fontSize }: { readonly shape: SymbolShape; readonly fontSize: number }) {
  switch (shape.type) {
    case 'line':
      return <polyline points={shape.points.join(' ')} />;
    case 'polygon':
      return <polygon points={shape.points.join(' ')} fill={shape.filled ? 'currentColor' : 'none'} />;
    case 'rect':
      return <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} />;
    case 'circle':
      return <circle cx={shape.x} cy={shape.y} r={shape.radius} />;
    case 'text':
      return (
        <text x={shape.x} y={shape.y} fontSize={fontSize} fill="currentColor" stroke="none" textAnchor="middle" dominantBaseline="central">
          {shape.text}
        </text>
      );
  }
}
