import { isFbdFunctionBlock } from '@elab/plc';
import { FBD_BLOCK_TYPES, type FbdBlock, type FbdBlockType, type FbdPinRef, type FbdWire } from '@elab/schema';
import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BLOCK_HELP, BLOCK_LABEL, UNIT, blockBox, freeSpot, wirePath } from './fbd-geometry';
import { usePlc, usePlcStore } from './plc-context';
import { useIsActiveTab } from '../../app/active-tab';
import { t } from '../../app/i18n';

/** Valor de una señal durante el RUN, por nombre de variable, dirección o «instancia.salida». */
export type SignalValue = (name: string) => number | undefined;

const GRID = 200;

/** Editor de diagramas de bloques de función: bloques sobre una rejilla y cables entre pines. */
export function FbdEditor({ valueOf, highlight }: { readonly valueOf: SignalValue | null; readonly highlight: ReadonlySet<string> }) {
  const blocks = usePlc((s) => s.plc.blocks);
  const wires = usePlc((s) => s.plc.wires);
  const selection = usePlc((s) => s.fbdSelection);
  const store = usePlcStore();
  const update = (fn: (b: readonly FbdBlock[], w: readonly FbdWire[]) => { blocks: FbdBlock[]; wires: FbdWire[] }) => store.getState().update((p) => ({ ...p, ...fn(p.blocks, p.wires) }));
  const [pending, setPending] = useState<{ side: 'in' | 'out'; ref: FbdPinRef } | null>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null);
  const activeTab = useIsActiveTab();
  const svg = useRef<SVGSVGElement>(null);
  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);
  const selectedBlock = selection && !selection.startsWith('w:') ? byId.get(selection) : undefined;

  const add = (type: FbdBlockType) => {
    const spot = freeSpot(blocks);
    const id = nextId(blocks, type);
    const block: FbdBlock = { id, type, ...spot, ...(isFbdFunctionBlock(type) ? { instance: nextInstance(blocks, type) } : {}), ...(type === 'input' || type === 'output' ? { operand: '' } : {}) };
    update((b, w) => ({ blocks: [...b, block], wires: [...w] }));
    store.getState().selectBlock(id);
  };

  const removeSelection = () => {
    if (!selection) return;
    if (selection.startsWith('w:')) {
      const index = Number(selection.slice(2));
      update((b, w) => ({ blocks: [...b], wires: w.filter((_, i) => i !== index) }));
    } else {
      update((b, w) => ({ blocks: b.filter((x) => x.id !== selection), wires: w.filter((x) => x.from.block !== selection && x.to.block !== selection) }));
    }
    store.getState().selectBlock(null);
  };

  const connect = (side: 'in' | 'out', ref: FbdPinRef) => {
    if (!pending || pending.side === side) {
      setPending({ side, ref });
      return;
    }
    const from = side === 'out' ? ref : pending.ref;
    const to = side === 'in' ? ref : pending.ref;
    setPending(null);
    if (from.block === to.block && isFbdFunctionBlock(byId.get(from.block)?.type ?? 'input') === false) return;
    // Una entrada solo tiene un origen: el cable nuevo sustituye al anterior.
    update((b, w) => ({ blocks: [...b], wires: [...w.filter((x) => !(x.to.block === to.block && x.to.pin === to.pin)), { from, to }] }));
  };

  useEffect(() => {
    if (!activeTab) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') setPending(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab]);

  const gridPoint = (e: ReactPointerEvent): { x: number; y: number } => {
    const r = svg.current?.getBoundingClientRect();
    return { x: (e.clientX - (r?.left ?? 0)) / UNIT, y: (e.clientY - (r?.top ?? 0)) / UNIT };
  };

  const shown = drag ? blocks.map((b) => (b.id === drag.id ? { ...b, x: drag.x, y: drag.y } : b)) : blocks;
  const shownById = new Map(shown.map((b) => [b.id, b]));
  const extent = shown.reduce((m, b) => ({ x: Math.max(m.x, b.x + blockBox(b.type).width + 8), y: Math.max(m.y, b.y + blockBox(b.type).height + 6) }), { x: 60, y: 30 });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div role="toolbar" aria-label={t('Bloques de FBD')} className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-2 py-1.5">
        {FBD_BLOCK_TYPES.map((ty) => (
          <button key={ty} type="button" title={BLOCK_HELP[ty]} aria-label={t('Añadir bloque {0}', { 0: BLOCK_HELP[ty] })} onClick={() => add(ty)} className="rounded-md border border-slate-300 bg-surface px-1.5 py-0.5 font-mono text-[11px] hover:bg-blue-50">
            {BLOCK_LABEL[ty]}
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <button type="button" disabled={!selection} onClick={removeSelection} aria-label={t('Borrar la selección')} className="flex items-center gap-1 rounded-md border border-slate-300 bg-surface px-1.5 py-0.5 text-[11px] hover:bg-red-50 disabled:opacity-40">
          <Trash2 size={12} /> {t('Borrar')}
        </button>
      </div>
      {selectedBlock ? <BlockProperties block={selectedBlock} onChange={(nb) => update((b, w) => ({ blocks: b.map((x) => (x.id === nb.id ? nb : x)), wires: [...w] }))} /> : null}
      <p className="border-b border-slate-100 px-2 py-1 text-[11px] text-slate-500">
        {pending ? t('Ahora haz clic en el pin que quieres unir (Esc: cancelar).') : t('Arrastra los bloques para moverlos. Para cablear, haz clic en un pin de salida (derecha) y luego en uno de entrada (izquierda).')}
      </p>
      <div className="min-h-0 flex-1 overflow-auto bg-surface">
        <svg
          ref={svg}
          width={Math.min(GRID, extent.x) * UNIT}
          height={Math.min(GRID, extent.y) * UNIT}
          role="img"
          aria-label={t('Diagrama de bloques de función')}
          data-testid={activeTab ? 'fbd-canvas' : undefined}
          onPointerMove={(e) => {
            if (!drag) return;
            const p = gridPoint(e);
            setDrag({ ...drag, x: clamp(Math.round(p.x - drag.dx)), y: clamp(Math.round(p.y - drag.dy)) });
          }}
          onPointerUp={() => {
            if (!drag) return;
            const { id, x, y } = drag;
            setDrag(null);
            update((b, w) => ({ blocks: b.map((x0) => (x0.id === id && (x0.x !== x || x0.y !== y) ? { ...x0, x, y } : x0)), wires: [...w] }));
          }}
          onPointerDown={(e) => {
            if (e.target === svg.current) {
              store.getState().selectBlock(null);
              setPending(null);
            }
          }}
        >
          <defs>
            <pattern id="fbd-grid" width={UNIT} height={UNIT} patternUnits="userSpaceOnUse">
              <circle cx="0.5" cy="0.5" r="0.8" fill="#cbd5e1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#fbd-grid)" pointerEvents="none" />
          {wires.map((w, i) => {
            const d = wirePath(shownById, w);
            if (!d) return null;
            const sel = selection === `w:${i}`;
            const value = valueOf ? sourceValue(shownById.get(w.from.block), w.from.pin, valueOf) : undefined;
            return (
              <g key={`${w.from.block}.${w.from.pin}>${w.to.block}.${w.to.pin}`} data-wire={`${w.from.block}.${w.from.pin}>${w.to.block}.${w.to.pin}`}>
                <path d={d} fill="none" stroke="transparent" strokeWidth={10} onPointerDown={() => store.getState().selectBlock(`w:${i}`)} />
                <path d={d} fill="none" stroke={wireColor(sel, value)} strokeWidth={sel ? 2.5 : 1.6} pointerEvents="none" />
              </g>
            );
          })}
          {shown.map((b) => (
            <BlockView
              key={b.id}
              block={b}
              selected={selection === b.id}
              error={highlight.has(`b:${b.id}`)}
              pending={pending}
              valueOf={valueOf}
              onPin={connect}
              onGrab={(e) => {
                e.stopPropagation();
                store.getState().selectBlock(b.id);
                const p = gridPoint(e);
                (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
                setDrag({ id: b.id, dx: p.x - b.x, dy: p.y - b.y, x: b.x, y: b.y });
              }}
            />
          ))}
        </svg>
      </div>
    </div>
  );
}

const clamp = (v: number): number => Math.max(0, Math.min(GRID - 10, v));

function wireColor(selected: boolean, value: number | undefined): string {
  if (selected) return '#2563eb';
  if (value === undefined) return '#334155';
  return value ? '#16a34a' : '#94a3b8';
}

/** Valor de una salida durante el RUN: solo de las entradas, salidas y bloques de función (las compuertas no guardan su valor). */
function sourceValue(block: FbdBlock | undefined, pin: string, valueOf: SignalValue): number | undefined {
  if (!block) return undefined;
  if (block.type === 'input') return block.operand ? valueOf(block.operand.trim()) : undefined;
  if (isFbdFunctionBlock(block.type) && block.instance) return valueOf(`${block.instance}.${pin}`);
  return undefined;
}

interface BlockViewProps {
  readonly block: FbdBlock;
  readonly selected: boolean;
  readonly error: boolean;
  readonly pending: { side: 'in' | 'out'; ref: FbdPinRef } | null;
  readonly valueOf: SignalValue | null;
  readonly onPin: (side: 'in' | 'out', ref: FbdPinRef) => void;
  readonly onGrab: (e: ReactPointerEvent<SVGGElement>) => void;
}

function BlockView({ block, selected, error, pending, valueOf, onPin, onGrab }: BlockViewProps) {
  const box = blockBox(block.type);
  const x = block.x * UNIT;
  const y = block.y * UNIT;
  const terminal = block.type === 'input' || block.type === 'output';
  let stroke = '#334155';
  if (error) stroke = '#dc2626';
  else if (selected) stroke = '#2563eb';
  const value = valueOf && terminal && block.operand ? valueOf(block.operand.trim()) : undefined;
  const title = terminal ? block.operand || '?' : BLOCK_LABEL[block.type];
  return (
    <g data-block={block.id} aria-label={t('Bloque {0}{1}{2}', { 0: BLOCK_HELP[block.type], 1: block.instance ? ` ${block.instance}` : '', 2: terminal ? ` ${block.operand ?? ''}` : '' })}>
      <g onPointerDown={onGrab} style={{ cursor: 'move' }}>
        <rect x={x} y={y} width={box.width * UNIT} height={box.height * UNIT} rx={terminal ? 8 : 2} fill={value ? '#dcfce7' : '#ffffff'} stroke={stroke} strokeWidth={selected || error ? 2 : 1.3} />
        <text x={x + (box.width * UNIT) / 2} y={terminal ? y + UNIT + 4 : y + 12} textAnchor="middle" fontSize="11" fontFamily="ui-monospace, monospace" fill={terminal && !block.operand ? '#dc2626' : '#0f172a'} fontWeight="600">
          {title}
        </text>
        {block.instance ? (
          <text x={x + (box.width * UNIT) / 2} y={y - 4} textAnchor="middle" fontSize="10" fill="#475569">
            {block.instance}
          </text>
        ) : null}
        {!terminal
          ? box.inputs.map((p) =>
              box.inputs.length > 1 || isFbdFunctionBlock(block.type) ? (
                <text key={`l-${p.pin}`} x={x + 8} y={y + p.y * UNIT + 4} fontSize="9" fill="#64748b">
                  {p.pin}
                </text>
              ) : null,
            )
          : null}
        {!terminal && isFbdFunctionBlock(block.type)
          ? box.outputs.map((p) => (
              <text key={`r-${p.pin}`} x={x + box.width * UNIT - 8} y={y + p.y * UNIT + 4} fontSize="9" fill="#64748b" textAnchor="end">
                {p.pin}
              </text>
            ))
          : null}
      </g>
      {box.inputs.map((p) => (
        <Pin key={`i-${p.pin}`} cx={x + p.x * UNIT} cy={y + p.y * UNIT} active={pending?.ref.block === block.id && pending.ref.pin === p.pin} label={t('Entrada {0} de {1}', { 0: p.pin, 1: block.instance ?? block.id })} onClick={() => onPin('in', { block: block.id, pin: p.pin })} />
      ))}
      {box.outputs.map((p) => (
        <Pin key={`o-${p.pin}`} cx={x + p.x * UNIT} cy={y + p.y * UNIT} active={pending?.ref.block === block.id && pending.ref.pin === p.pin} label={t('Salida {0} de {1}', { 0: p.pin, 1: block.instance ?? block.id })} onClick={() => onPin('out', { block: block.id, pin: p.pin })} />
      ))}
    </g>
  );
}

function Pin({ cx, cy, active, label, onClick }: { readonly cx: number; readonly cy: number; readonly active: boolean; readonly label: string; readonly onClick: () => void }) {
  return (
    <circle
      cx={cx}
      cy={cy}
      r={5}
      fill={active ? '#2563eb' : '#ffffff'}
      stroke="#334155"
      strokeWidth={1.3}
      role="button"
      aria-label={label}
      data-pin={label}
      style={{ cursor: 'crosshair' }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onClick();
      }}
    />
  );
}

function BlockProperties({ block, onChange }: { readonly block: FbdBlock; readonly onChange: (b: FbdBlock) => void }) {
  const field = 'rounded-md border border-slate-300 px-1.5 py-0.5 font-mono text-xs';
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-surface px-2 py-1.5 text-xs" aria-label={t('Propiedades del bloque')}>
      <span className="text-slate-500">
        {BLOCK_HELP[block.type]} ({block.id})
      </span>
      {block.type === 'input' || block.type === 'output' ? (
        <label className="flex items-center gap-1">
          {block.type === 'input' ? t('Variable, dirección o constante') : t('Variable o dirección')}
          <input value={block.operand ?? ''} onChange={(e) => onChange({ ...block, operand: e.target.value })} placeholder={block.type === 'input' ? t('marcha, %IX0.0, T#2s') : t('motor, %QX0.0')} maxLength={64} className={`${field} w-36`} />
        </label>
      ) : null}
      {isFbdFunctionBlock(block.type) ? (
        <label className="flex items-center gap-1">
          <span>{t('Instancia')}</span>
          <input value={block.instance ?? ''} onChange={(e) => onChange({ ...block, instance: e.target.value })} maxLength={32} className={`${field} w-20`} />
        </label>
      ) : null}
    </div>
  );
}

function nextId(blocks: readonly FbdBlock[], type: FbdBlockType): string {
  const base = type.toLowerCase().replaceAll('_', '');
  const used = new Set(blocks.map((b) => b.id));
  let n = 1;
  while (used.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

function nextInstance(blocks: readonly FbdBlock[], type: FbdBlockType): string {
  let prefix = 'FB';
  if (type === 'TON' || type === 'TOF' || type === 'TP') prefix = 'T';
  else if (type === 'CTU' || type === 'CTD') prefix = 'C';
  const used = new Set(blocks.map((b) => b.instance?.toUpperCase()));
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}
