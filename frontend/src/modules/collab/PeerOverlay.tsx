import { useEffect } from 'react';
import { resolveType } from '../../app/catalog';
import { peerLabel, useCollabStatus, usePeerPresence, type LiveSession } from '../../collab/registry';
import { componentBounds } from '../../stores/circuit/geometry';
import { idsOf } from '../../stores/circuit/selection';
import { GRID_PX } from '../editor/CircuitCanvas';
import { useEditor, useEditorStore } from '../editor/editor-context';

const COLOR = '#c026d3';
const PAD = 5;

/** Cursor y selección de la otra persona, dibujados encima del lienzo. */
export function PeerOverlay({ session }: { readonly session: LiveSession }) {
  const status = useCollabStatus(session);
  const presence = usePeerPresence(session);
  const viewport = useEditor((s) => s.viewport);
  const circuit = useEditor((s) => s.history.present);
  if (status?.state !== 'connected' || !presence) return null;
  const px = GRID_PX * viewport.scale;
  const at = (x: number, y: number) => ({ x: viewport.x + x * px, y: viewport.y + y * px });
  const selected = new Set(presence.selected);
  const cursor = presence.cursor ? at(presence.cursor.x, presence.cursor.y) : null;
  const name = peerLabel(status.peer);
  return (
    <svg className="pointer-events-none absolute inset-0 size-full overflow-hidden" aria-hidden="true" data-testid="peer-overlay">
      {circuit.components.map((c) => {
        const def = selected.has(c.id) ? resolveType(c.typeId) : undefined;
        if (!def) return null;
        const b = componentBounds(c, def);
        const p = at(b.x, b.y);
        return <rect key={c.id} x={p.x - PAD} y={p.y - PAD} width={b.width * px + 2 * PAD} height={b.height * px + 2 * PAD} rx={4} fill="none" stroke={COLOR} strokeWidth={2} strokeDasharray="5 3" />;
      })}
      {cursor ? (
        <g transform={`translate(${cursor.x} ${cursor.y})`}>
          <path d="M0 0 L0 15 L4 11.5 L7 18 L10 16.5 L7 10.5 L12 10 Z" fill={COLOR} stroke="#ffffff" strokeWidth={1} />
          <text x={14} y={22} fontSize={12} fontWeight="bold" fill={COLOR} stroke="#ffffff" strokeWidth={3} paintOrder="stroke">
            {name}
          </text>
        </g>
      ) : null}
    </svg>
  );
}

/** Envía a la otra persona dónde está mi cursor y qué tengo seleccionado. */
export function useSendPresence(session: LiveSession | null, area: React.RefObject<HTMLElement | null>): void {
  const store = useEditorStore();
  useEffect(() => {
    const el = area.current;
    if (!session || !el) return;
    let cursor: { x: number; y: number } | null = null;
    const send = () => session.sendPresence({ cursor, selected: [...idsOf(store.getState().selection, 'c')] });
    const onMove = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const { viewport } = store.getState();
      const px = GRID_PX * viewport.scale;
      cursor = { x: (e.clientX - box.left - viewport.x) / px, y: (e.clientY - box.top - viewport.y) / px };
      send();
    };
    const onLeave = () => {
      cursor = null;
      send();
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    const unsubscribe = store.subscribe((s, prev) => {
      if (s.selection !== prev.selection) send();
    });
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      unsubscribe();
    };
  }, [session, area, store]);
}
