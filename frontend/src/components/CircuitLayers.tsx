import type { Circuit } from '@elab/schema';
import { SvgShape } from './SymbolIcon';
import { resolveType } from '../app/catalog';
import { componentBounds, toWorld, wirePath } from '../stores/circuit/geometry';
import { key, type ItemKey } from '../stores/circuit/selection';

/** Cómo pintar un elemento en vez de con sus colores normales. */
export interface ItemPaint {
  readonly color: string;
  readonly dashed?: boolean;
  readonly opacity?: number;
}

export interface CircuitLayersProps {
  readonly circuit: Circuit;
  /** Color de un elemento, `undefined` para el normal o `null` para no dibujarlo. */
  readonly paint?: (item: ItemKey) => ItemPaint | null | undefined;
  /** Dibuja también las uniones y las etiquetas de red. */
  readonly nets?: boolean;
}

const look = (p: ItemPaint | undefined) => (p ? { stroke: p.color, color: p.color, opacity: p.opacity ?? 1, ...(p.dashed ? { strokeDasharray: '0.5 0.35' } : {}) } : {});

/** Cables, símbolos y referencias de un circuito como SVG, en unidades de rejilla. */
export function CircuitLayers({ circuit, paint = () => undefined, nets = false }: CircuitLayersProps) {
  return (
    <>
      {circuit.wires.map((w) => {
        const p = paint(key('w', w.id));
        const path = p === null ? undefined : wirePath(circuit, w, resolveType);
        return path && p !== null ? <polyline key={w.id} points={path.map((q) => `${q.x},${q.y}`).join(' ')} stroke="#2563eb" {...look(p)} /> : null;
      })}
      {nets
        ? circuit.junctions.map((j) => {
            const p = paint(key('j', j.id));
            return p === null ? null : <circle key={j.id} cx={j.position.x} cy={j.position.y} r={0.3} fill={p?.color ?? '#2563eb'} stroke="none" opacity={p?.opacity ?? 1} />;
          })
        : null}
      {circuit.components.map((c) => {
        const def = resolveType(c.typeId);
        const p = paint(key('c', c.id));
        if (!def || p === null) return null;
        const b = componentBounds(c, def);
        const label = { x: b.x + b.width / 2, y: b.y - 0.6 };
        return (
          <g key={c.id} {...look(p)}>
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
            {/* La masa no lleva rótulo, igual que en el lienzo. */}
            {c.typeId === 'power.ground' ? null : (
              <text x={label.x} y={label.y} fontSize={1} fill={p?.color ?? '#334155'} stroke="none" textAnchor="middle">
                {c.ref}
              </text>
            )}
          </g>
        );
      })}
      {nets
        ? circuit.labels.map((l) => {
            const p = paint(key('l', l.id));
            return p === null ? null : (
              <text key={l.id} x={l.position.x + 0.4} y={l.position.y - 0.4} fontSize={1} fontWeight="bold" fill={p?.color ?? '#1d4ed8'} stroke="none" opacity={p?.opacity ?? 1}>
                {l.name}
              </text>
            );
          })
        : null}
    </>
  );
}
