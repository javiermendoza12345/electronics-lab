import type { Circuit } from '@elab/schema';
import { SvgShape } from '../../components/SymbolIcon';
import { resolveType } from '../../app/catalog';
import { circuitBounds, componentBounds, toWorld, wirePath } from '../../stores/circuit/geometry';

/** Esquema de solo lectura del tutorial, dibujado con los mismos símbolos que el editor. */
export function CircuitDiagram({ circuit, title }: { readonly circuit: Circuit; readonly title: string }) {
  const bounds = circuitBounds(circuit, resolveType);
  if (!bounds) return null;
  const pad = 3;
  const viewBox = `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + 2 * pad} ${bounds.height + 2 * pad}`;
  return (
    <svg
      viewBox={viewBox}
      role="img"
      aria-label={title}
      className="h-auto max-h-96 w-full rounded border border-slate-200 bg-surface text-slate-800"
      fill="none"
      stroke="currentColor"
      strokeWidth={0.15}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {circuit.wires.map((w) => {
        const path = wirePath(circuit, w, resolveType);
        return path ? <polyline key={w.id} points={path.map((p) => `${p.x},${p.y}`).join(' ')} stroke="#2563eb" /> : null;
      })}
      {circuit.components.map((c) => {
        const def = resolveType(c.typeId);
        if (!def) return null;
        const b = componentBounds(c, def);
        const label = { x: b.x + b.width / 2, y: b.y - 0.6 };
        return (
          <g key={c.id}>
            <g transform={`translate(${c.position.x} ${c.position.y}) rotate(${c.rotation}) scale(${c.flipped ? -1 : 1} 1)`}>
              {def.symbol.shapes.map((shape, i) =>
                // Las formas del símbolo no tienen identidad propia: su orden es fijo.
                shape.type === 'text' ? null : <SvgShape key={i} shape={shape} fontSize={1} />,
              )}
            </g>
            {def.symbol.shapes.map((shape, i) => {
              // Los textos del símbolo (V, A, +…) se dibujan sin girar para que se lean.
              if (shape.type !== 'text') return null;
              const at = toWorld(c, { x: shape.x, y: shape.y });
              return <SvgShape key={i} shape={{ ...shape, x: at.x, y: at.y }} fontSize={1} />;
            })}
            {def.socket === true
              ? def.pins.map((pin) => {
                  const at = toWorld(c, pin.position);
                  return <circle key={pin.id} cx={at.x} cy={at.y} r={0.2} fill="#cbd5e1" stroke="none" />;
                })
              : null}
            <text x={label.x} y={label.y} fontSize={1} fill="#334155" stroke="none" textAnchor="middle">
              {c.ref}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
