import type { LibraryPin, SymbolShapeData } from '@elab/schema';
import { Circle, MousePointer2, PenLine, Pin, RectangleHorizontal, Trash2, Type } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { t } from '../../../app/i18n';

/**
 * Editor del símbolo de una pieza propia, en unidades de rejilla como los del catálogo:
 * líneas, rectángulos, círculos, textos y pines (los pines van siempre en puntos enteros
 * de la rejilla, donde se enganchan los cables).
 */

export type SymbolTool = 'select' | 'line' | 'rect' | 'circle' | 'text' | 'pin';
type Selected = { readonly kind: 'shape' | 'pin'; readonly index: number } | null;
interface Point {
  readonly x: number;
  readonly y: number;
}

const PX = 22;
const snapHalf = (v: number): number => Math.round(v * 2) / 2;

export interface SymbolValue {
  readonly pins: readonly LibraryPin[];
  readonly shapes: readonly SymbolShapeData[];
}

/** Desplaza un trazo. */
function moveShape(s: SymbolShapeData, dx: number, dy: number): SymbolShapeData {
  if (s.type === 'line' || s.type === 'polygon') return { ...s, points: s.points.map((v, i) => v + (i % 2 === 0 ? dx : dy)) };
  return { ...s, x: s.x + dx, y: s.y + dy };
}

function shapeExtent(s: SymbolShapeData): Point[] {
  switch (s.type) {
    case 'line':
    case 'polygon':
      return s.points.flatMap((v, i) => (i % 2 === 0 ? [{ x: v, y: s.points[i + 1] ?? 0 }] : []));
    case 'rect':
      return [{ x: s.x, y: s.y }, { x: s.x + s.width, y: s.y + s.height }];
    case 'circle':
      return [{ x: s.x - s.radius, y: s.y - s.radius }, { x: s.x + s.radius, y: s.y + s.radius }];
    case 'text':
      return [{ x: s.x, y: s.y }];
  }
}

/** Ancho y alto del símbolo a partir de lo dibujado. */
export function symbolSize(value: SymbolValue): { width: number; height: number } {
  const pts = [...value.shapes.flatMap(shapeExtent), ...value.pins.map((p) => p.position)];
  if (pts.length === 0) return { width: 1, height: 1 };
  const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
  return { width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) };
}

/** Siguiente id libre para un pin nuevo: P1, P2… */
const nextPinId = (pins: readonly LibraryPin[]): string => {
  const used = new Set(pins.map((p) => p.id));
  let n = pins.length + 1;
  while (used.has(`P${n}`)) n++;
  return `P${n}`;
};

export function SymbolEditor({ value, onChange }: { readonly value: SymbolValue; readonly onChange: (next: SymbolValue) => void }) {
  const [tool, setTool] = useState<SymbolTool>('select');
  const [selected, setSelected] = useState<Selected>(null);
  const [draft, setDraft] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [textValue, setTextValue] = useState('U');
  const drag = useRef<{ start: Point; origin: SymbolValue; moved: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const pts = [...value.shapes.flatMap(shapeExtent), ...value.pins.map((p) => p.position), { x: 0, y: 0 }];
  const minX = Math.floor(Math.min(...pts.map((p) => p.x))) - 4;
  const minY = Math.floor(Math.min(...pts.map((p) => p.y))) - 4;
  const width = Math.max(22, Math.ceil(Math.max(...pts.map((p) => p.x))) + 4 - minX);
  const height = Math.max(14, Math.ceil(Math.max(...pts.map((p) => p.y))) + 4 - minY);

  const toGrid = (e: { clientX: number; clientY: number }): Point => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };

  const setShapes = (shapes: SymbolShapeData[]) => onChange({ ...value, shapes });
  const choose = (t: SymbolTool) => {
    setTool(t);
    setDraft([]);
    setSelected(null);
  };
  const remove = () => {
    if (!selected) return;
    if (selected.kind === 'shape') onChange({ ...value, shapes: value.shapes.filter((_, i) => i !== selected.index) });
    else onChange({ ...value, pins: value.pins.filter((_, i) => i !== selected.index) });
    setSelected(null);
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = toGrid(e);
    const p = { x: snapHalf(raw.x), y: snapHalf(raw.y) };
    if (tool === 'select') {
      setSelected(null);
      return;
    }
    if (tool === 'line') {
      setDraft((d) => [...d, p]);
      return;
    }
    if (tool === 'text') {
      if (textValue.trim() === '') return;
      setShapes([...value.shapes, { type: 'text', x: p.x, y: p.y, text: textValue.trim().slice(0, 40), size: 10 }]);
      return;
    }
    if (tool === 'pin') {
      const at = { x: Math.round(raw.x), y: Math.round(raw.y) };
      if (value.pins.some((q) => q.position.x === at.x && q.position.y === at.y)) return;
      const id = nextPinId(value.pins);
      onChange({ ...value, pins: [...value.pins, { id, label: id, position: at }] });
      setSelected({ kind: 'pin', index: value.pins.length });
      return;
    }
    setDraft([p]);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const raw = toGrid(e);
    const p = { x: snapHalf(raw.x), y: snapHalf(raw.y) };
    setCursor(p);
    const d = drag.current;
    if (d && selected) {
      const dx = selected.kind === 'pin' ? Math.round(raw.x - d.start.x) : snapHalf(raw.x - d.start.x);
      const dy = selected.kind === 'pin' ? Math.round(raw.y - d.start.y) : snapHalf(raw.y - d.start.y);
      if (dx === 0 && dy === 0 && !d.moved) return;
      d.moved = true;
      if (selected.kind === 'shape') onChange({ ...d.origin, shapes: d.origin.shapes.map((s, i) => (i === selected.index ? moveShape(s, dx, dy) : s)) });
      else onChange({ ...d.origin, pins: d.origin.pins.map((q, i) => (i === selected.index ? { ...q, position: { x: q.position.x + dx, y: q.position.y + dy } } : q)) });
    }
  };

  const onUp = () => {
    drag.current = null;
    const [a] = draft;
    if (!a || !cursor || (tool !== 'rect' && tool !== 'circle')) return;
    if (tool === 'rect' && cursor.x !== a.x && cursor.y !== a.y) {
      setShapes([...value.shapes, { type: 'rect', x: Math.min(a.x, cursor.x), y: Math.min(a.y, cursor.y), width: Math.abs(cursor.x - a.x), height: Math.abs(cursor.y - a.y) }]);
    }
    if (tool === 'circle') {
      const r = snapHalf(Math.hypot(cursor.x - a.x, cursor.y - a.y));
      if (r > 0) setShapes([...value.shapes, { type: 'circle', x: a.x, y: a.y, radius: r }]);
    }
    setDraft([]);
  };

  const finishLine = () => {
    if (tool === 'line' && draft.length >= 2) setShapes([...value.shapes, { type: 'line', points: draft.flatMap((q) => [q.x, q.y]) }]);
    setDraft([]);
  };

  const grab = (kind: 'shape' | 'pin', index: number) => (e: React.PointerEvent) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    setSelected({ kind, index });
    drag.current = { start: toGrid(e), origin: value, moved: false };
    svg.current?.setPointerCapture(e.pointerId);
  };

  const sel = (kind: 'shape' | 'pin', i: number): boolean => selected?.kind === kind && selected.index === i;
  const selectedPin = selected?.kind === 'pin' ? value.pins[selected.index] : undefined;
  const selectedShape = selected?.kind === 'shape' ? value.shapes[selected.index] : undefined;

  const toolButton = (t: SymbolTool, label: string, icon: ReactNode) => (
    <button type="button" aria-label={label} title={label} aria-pressed={tool === t} onClick={() => choose(t)} className={`tool-btn ${tool === t ? 'bg-blue-50 text-blue-800' : ''}`}>
      {icon}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={t('Herramientas del símbolo')}>
        {toolButton('select', t('Seleccionar y mover'), <MousePointer2 size={16} />)}
        {toolButton('line', t('Línea (clic en cada punto, doble clic para terminar)'), <PenLine size={16} />)}
        {toolButton('rect', t('Rectángulo (arrastrar)'), <RectangleHorizontal size={16} />)}
        {toolButton('circle', t('Círculo (arrastrar desde el centro)'), <Circle size={16} />)}
        {toolButton('text', t('Texto (clic para colocar)'), <Type size={16} />)}
        {toolButton('pin', t('Pin (clic en un punto de la rejilla)'), <Pin size={16} />)}
        {tool === 'text' ? (
          <input aria-label={t('Texto a colocar')} value={textValue} maxLength={40} onChange={(e) => setTextValue(e.target.value)} className="ml-1 w-28 rounded border border-slate-300 bg-surface px-2 py-1 text-xs" />
        ) : null}
        <button type="button" className="tool-btn ml-auto" aria-label={t('Borrar lo seleccionado')} title={t('Borrar lo seleccionado')} disabled={!selected} onClick={remove}>
          <Trash2 size={16} />
        </button>
      </div>
      <svg
        ref={svg}
        role="application"
        aria-roledescription={t('lienzo de dibujo')}
        aria-label={t('Símbolo de la pieza')}
        viewBox={`${minX} ${minY} ${width} ${height}`}
        width={width * PX}
        height={height * PX}
        className="max-w-full touch-none rounded-md border border-slate-300 bg-surface text-slate-800 select-none"
        style={{ cursor: tool === 'select' ? 'default' : 'crosshair' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setCursor(null)}
        onDoubleClick={finishLine}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft([]);
          if (e.key === 'Delete' || e.key === 'Backspace') remove();
        }}
        tabIndex={0}
      >
        <defs>
          <pattern id="sym-grid" width={1} height={1} patternUnits="userSpaceOnUse" x={0} y={0}>
            <circle cx={0} cy={0} r={0.06} className="fill-slate-300" />
          </pattern>
        </defs>
        <rect x={minX} y={minY} width={width} height={height} fill="url(#sym-grid)" />
        <g fill="none" stroke="currentColor" strokeWidth={0.12} strokeLinecap="round" strokeLinejoin="round">
          {value.shapes.map((s, i) => (
            <g key={i} role="button" tabIndex={-1} aria-label={t('Trazo {0}', { 0: i + 1 })} onKeyDown={(e) => e.key === 'Enter' && setSelected({ kind: 'shape', index: i })} onPointerDown={grab('shape', i)} className={sel('shape', i) ? 'text-blue-600' : ''} style={{ cursor: tool === 'select' ? 'move' : undefined }}>
              <ShapeSvg shape={s} />
              {s.type === 'line' || s.type === 'polygon' ? <polyline points={s.points.join(' ')} stroke="transparent" strokeWidth={0.8} /> : null}
            </g>
          ))}
          {value.pins.map((p, i) => (
            <g key={p.id} role="button" tabIndex={-1} aria-label={t('Pin {0}', { 0: p.id })} onKeyDown={(e) => e.key === 'Enter' && setSelected({ kind: 'pin', index: i })} onPointerDown={grab('pin', i)} style={{ cursor: tool === 'select' ? 'move' : undefined }}>
              <circle cx={p.position.x} cy={p.position.y} r={0.3} className={sel('pin', i) ? 'fill-blue-600 stroke-blue-600' : 'fill-red-500 stroke-red-500'} />
              <text x={p.position.x} y={p.position.y - 0.6} fontSize={0.7} textAnchor="middle" stroke="none" className="fill-red-700">
                {p.id}
              </text>
            </g>
          ))}
          {draft.length > 0 && cursor ? <DraftShape tool={tool} draft={draft} cursor={cursor} /> : null}
        </g>
      </svg>
      <div className="flex min-h-9 flex-wrap items-center gap-2 text-xs text-slate-600">
        {selectedPin && selected ? (
          <>
            <label className="flex items-center gap-1">
              <span>{t('Id del pin')}</span>
              <input
                aria-label={t('Id del pin')}
                value={selectedPin.id}
                maxLength={16}
                onChange={(e) => {
                  const id = e.target.value.replace(/[^A-Za-z0-9_+-]/g, '');
                  if (id === '' || value.pins.some((q, i) => q.id === id && i !== selected.index)) return;
                  onChange({ ...value, pins: value.pins.map((q, i) => (i === selected.index ? { ...q, id } : q)) });
                }}
                className="w-20 rounded border border-slate-300 bg-surface px-1.5 py-0.5"
              />
            </label>
            <label className="flex items-center gap-1">
              <span>{t('Nombre')}</span>
              <input
                aria-label={t('Nombre del pin')}
                value={selectedPin.label}
                maxLength={32}
                onChange={(e) => onChange({ ...value, pins: value.pins.map((q, i) => (i === selected.index ? { ...q, label: e.target.value } : q)) })}
                className="w-32 rounded border border-slate-300 bg-surface px-1.5 py-0.5"
              />
            </label>
            <span>
              {t('en ({0}, {1})', { 0: selectedPin.position.x, 1: selectedPin.position.y })}
            </span>
          </>
        ) : null}
        {selectedShape?.type === 'text' && selected ? (
          <label className="flex items-center gap-1">
            <span>{t('Texto')}</span>
            <input
              aria-label={t('Texto seleccionado')}
              value={selectedShape.text}
              maxLength={40}
              onChange={(e) => e.target.value !== '' && setShapes(value.shapes.map((s, i) => (i === selected.index && s.type === 'text' ? { ...s, text: e.target.value } : s)))}
              className="w-32 rounded border border-slate-300 bg-surface px-1.5 py-0.5"
            />
          </label>
        ) : null}
        {!selected ? <span>{t('Los puntos rojos son los pines: ahí se conectan los cables. Arrastra para mover; Supr borra.')}</span> : null}
      </div>
    </div>
  );
}

export function ShapeSvg({ shape }: { readonly shape: SymbolShapeData }) {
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
      // El tamaño de texto del SDK está en píxeles de pantalla a 10 px por celda.
      return (
        <text x={shape.x} y={shape.y} fontSize={(shape.size ?? 13) / 10} textAnchor="middle" dominantBaseline="central" fill="currentColor" stroke="none">
          {shape.text}
        </text>
      );
  }
}

function DraftShape({ tool, draft, cursor }: { readonly tool: SymbolTool; readonly draft: readonly Point[]; readonly cursor: Point }) {
  const [a] = draft;
  if (!a) return null;
  if (tool === 'line') return <polyline points={[...draft, cursor].flatMap((p) => [p.x, p.y]).join(' ')} strokeDasharray="0.3 0.2" className="text-blue-600" stroke="currentColor" />;
  if (tool === 'rect') return <rect x={Math.min(a.x, cursor.x)} y={Math.min(a.y, cursor.y)} width={Math.abs(cursor.x - a.x)} height={Math.abs(cursor.y - a.y)} strokeDasharray="0.3 0.2" />;
  if (tool === 'circle') return <circle cx={a.x} cy={a.y} r={Math.hypot(cursor.x - a.x, cursor.y - a.y)} strokeDasharray="0.3 0.2" />;
  return null;
}
