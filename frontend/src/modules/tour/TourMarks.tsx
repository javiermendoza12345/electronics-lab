import type { WireEnd } from '@elab/schema';
import { useEffect, useRef, type RefObject } from 'react';
import { resolveType } from '../../app/catalog';
import { componentBounds, endPosition, type Point, type Rect } from '../../stores/circuit/geometry';
import { sameEnd } from '../../stores/circuit/operations';
import { GRID_PX } from '../editor/CircuitCanvas';
import { useEditor } from '../editor/editor-context';
import { LED_SLOT, LED_TYPE, type Link } from './progress';

const PAD = 6;

/** Marcas sobre el lienzo: el hueco del LED, los dos puntos de un cable o una pieza. */
export function TourMarks({ slot = false, link, component }: { readonly slot?: boolean; readonly link?: Link | undefined; readonly component?: string }) {
  const viewport = useEditor((s) => s.viewport);
  const circuit = useEditor((s) => s.history.present);
  const from = useEditor((s) => s.draft?.from);
  const px = GRID_PX * viewport.scale;
  const at = (p: Point) => ({ x: viewport.x + p.x * px, y: viewport.y + p.y * px });
  const box = (b: Rect | null) => {
    if (!b) return null;
    const p = at(b);
    return <rect x={p.x - PAD} y={p.y - PAD} width={b.width * px + 2 * PAD} height={b.height * px + 2 * PAD} rx={6} className="animate-pulse fill-blue-500/10 stroke-blue-500" strokeWidth={2.5} strokeDasharray="7 4" />;
  };
  const dot = (end: WireEnd, label: string) => {
    const world = endPosition(circuit, end, resolveType);
    if (!world) return null;
    const p = at(world);
    return (
      <g key={label} data-tour-dot={label}>
        <circle cx={p.x} cy={p.y} r={11} className="animate-pulse fill-blue-500/20 stroke-blue-500" strokeWidth={2.5} />
        <circle cx={p.x} cy={p.y - 24} r={9} className="fill-blue-600" />
        <text x={p.x} y={p.y - 20} textAnchor="middle" fontSize={12} fontWeight="bold" className="fill-white">
          {label}
        </text>
      </g>
    );
  };
  // Con el cable ya empezado en uno de los dos puntos, solo queda señalar el otro.
  const started = from !== undefined && link ? link.findIndex((p) => sameEnd(p, from)) : -1;
  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-hidden" aria-hidden="true" data-testid="tour-marks">
      {slot ? box(slotBounds()) : null}
      {component ? box(boundsOf(circuit.components.find((c) => c.id === component))) : null}
      {link?.map((p, i) => (i === started ? null : dot(p, String(i + 1))))}
    </svg>
  );
}

function boundsOf(inst: Parameters<typeof componentBounds>[0] | undefined): Rect | null {
  const def = inst ? resolveType(inst.typeId) : undefined;
  return inst && def ? componentBounds(inst, def) : null;
}

const slotBounds = (): Rect | null => boundsOf({ id: 'slot', typeId: LED_TYPE, typeVersion: 1, ref: '', position: LED_SLOT, rotation: 0, flipped: false, props: {} });

/** Aro alrededor de un elemento del editor. Lo sigue si se mueve y se oculta si no está a la vista. */
export function TourRing({ root, selector }: { readonly root: RefObject<HTMLElement | null>; readonly selector: string }) {
  const ring = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let known: Element | null = null;
    let last = '';
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const el = ring.current;
      const target = root.current?.querySelector(selector) ?? null;
      if (!el) return;
      if (target !== known) {
        known = target;
        target?.scrollIntoView({ block: 'nearest' });
      }
      const box = target ? visibleBox(target) : null;
      const next = box ? `${box.left - 4},${box.top - 4},${box.width + 8},${box.height + 8}` : '';
      if (next === last) return;
      last = next;
      el.hidden = next === '';
      const [left, top, width, height] = next.split(',');
      Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [root, selector]);
  return <div ref={ring} hidden aria-hidden="true" data-testid="tour-ring" className="pointer-events-none fixed z-30 animate-pulse rounded-lg ring-3 ring-blue-500" />;
}

/** Caja del elemento en la ventana, o null si está oculto o fuera de la parte visible de su lista. */
function visibleBox(el: Element): DOMRect | null {
  const box = el.getBoundingClientRect();
  if (box.width === 0) return null;
  const list = el.parentElement?.closest('.overflow-y-auto')?.getBoundingClientRect();
  const middle = box.top + box.height / 2;
  return list && (middle < list.top || middle > list.bottom) ? null : box;
}
