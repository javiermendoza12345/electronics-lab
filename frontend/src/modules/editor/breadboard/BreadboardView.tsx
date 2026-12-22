import { useMemo, type ReactNode } from 'react';
import { t } from '../../../app/i18n';
import type { Point } from '../../../stores/circuit/geometry';
import { bandsForResistance, COLOR_INFO } from '../../tools/calculators';
import { BOARD_STEP, LETTERS, ROW_Y, holeName, holePoint, railColumns, type BoardModel } from './board';
import { isHole, type BreadboardPlan, type PlacedPart, type PlanWire, type WireEndPoint } from './plan';
import type { BuildStep, WireColor } from './steps';

/** Dibujo de la protoboard vista desde arriba. Una unidad es un paso de 2,54 mm. */
const MM = 1 / 2.54;
const n = (v: number): string => String(Math.round(v * 100) / 100);

interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface ExternalBox extends Frame {
  readonly id: string;
  readonly title: string;
  readonly pins: ReadonlyMap<string, Point>;
  readonly labels: readonly { readonly at: Point; readonly text: string }[];
}

const PIN_GAP = 2.6;
const BOX_HEIGHT = 3.4;

const boardFrame = (model: BoardModel): Frame => ({ x: -0.8, y: -1.2, width: model.columns + 2.6, height: (model.count - 1) * BOARD_STEP + 19.4 });

/** Cajas de lo que queda fuera de la placa, encima o debajo según a dónde van sus cables. */
export function externalBoxes(plan: BreadboardPlan): ExternalBox[] {
  const frame = boardFrame(plan.board);
  const middle = frame.y + frame.height / 2;
  const drafts = plan.bench.externals.map((x) => {
    const holes = plan.wires.flatMap((w) => {
      const [a, b] = isHole(w.a) ? [w.b, w.a] : [w.a, w.b];
      return !isHole(a) && a.external === x.id && isHole(b) ? [{ pin: a.pin, p: holePoint(b.hole) }] : [];
    });
    const mean = (f: (p: Point) => number, or: number) => (holes.length > 0 ? holes.reduce((s, h) => s + f(h.p), 0) / holes.length : or);
    // Los pines, en el orden de sus agujeros: así los cables no se cruzan.
    const col = (id: string) => holes.find((h) => h.pin === id)?.p.x ?? 0;
    const pins = [...x.pins].sort((a, b) => col(a.id) - col(b.id));
    const title = `${x.ref} · ${x.value || x.name}`;
    return { x, pins, title, width: Math.max(title.length * 0.5 + 1, pins.length * PIN_GAP + 0.6), cx: mean((p) => p.x, 5), top: mean((p) => p.y, 0) < middle };
  });
  const out: ExternalBox[] = [];
  for (const top of [true, false]) {
    let row = 0;
    let right = frame.x;
    for (const d of drafts.filter((k) => k.top === top).sort((a, b) => a.cx - b.cx)) {
      let x = Math.max(right, d.cx - d.width / 2);
      if (x + d.width > frame.x + frame.width) x = Math.max(right, frame.x + frame.width - d.width);
      if (x + d.width > frame.x + frame.width && right > frame.x) {
        row++;
        x = frame.x;
      }
      right = x + d.width + 1;
      const y = top ? frame.y - 3 - BOX_HEIGHT - row * (BOX_HEIGHT + 2) : frame.y + frame.height + 3 + row * (BOX_HEIGHT + 2);
      const edge = top ? y + BOX_HEIGHT : y;
      const start = x + (d.width - (d.pins.length - 1) * PIN_GAP) / 2;
      const at = d.pins.map((p, i) => ({ id: p.id, text: p.label.length > 5 && p.id.length <= 4 ? p.id.replace(/^-$/, '−') : p.label, at: { x: start + i * PIN_GAP, y: edge } }));
      out.push({ id: d.x.id, title: d.title, x, y, width: d.width, height: BOX_HEIGHT, pins: new Map(at.map((p) => [p.id, p.at])), labels: at.map((p) => ({ text: p.text, at: { x: p.at.x, y: p.at.y + (top ? -0.7 : 1.2) } })) });
    }
  }
  return out;
}

function BoardArt({ model, board }: { readonly model: BoardModel; readonly board: number }) {
  const last = model.columns;
  const rails = railColumns(model);
  const holes = [
    ...LETTERS.flatMap((row) => Array.from({ length: last }, (_, i) => [i + 1, ROW_Y[row] ?? 0] as const)),
    ...['TN', 'TP', 'BP', 'BN'].flatMap((row) => rails.map((c) => [c, ROW_Y[row] ?? 0] as const)),
  ];
  const stripe = (y: number, color: string) => <line key={y} x1={1} x2={last} y1={y} y2={y} stroke={color} strokeWidth={0.12} />;
  const label = (x: number, y: number, text: string, color = '#78716c') => (
    <text key={`${x},${y}`} x={x} y={y + 0.27} fontSize={0.8} fill={color} textAnchor="middle">
      {text}
    </text>
  );
  const numbers = Array.from({ length: last }, (_, i) => i + 1).filter((c) => c === 1 || c % 5 === 0);
  return (
    <g transform={`translate(0 ${board * BOARD_STEP})`}>
      <rect x={-0.8} y={-1.2} width={last + 2.6} height={19.4} rx={0.6} fill="#f5f5f0" stroke="#d6d3d1" strokeWidth={0.1} />
      <rect x={0.2} y={8.1} width={last + 0.6} height={0.8} rx={0.2} fill="#d9d6cf" />
      {stripe(-0.65, '#2563eb')}
      {stripe(1.65, '#dc2626')}
      {stripe(15.35, '#dc2626')}
      {stripe(17.65, '#2563eb')}
      <path d={holes.map(([x, y]) => `M${x - 0.2} ${y - 0.2}h.4v.4h-.4z`).join('')} fill="#52525b" />
      {[0, last + 1].flatMap((x) => [label(x, 0, '−', '#2563eb'), label(x, 1, '+', '#dc2626'), label(x, 16, '+', '#dc2626'), label(x, 17, '−', '#2563eb'), ...LETTERS.map((r) => label(x, ROW_Y[r] ?? 0, r))])}
      {numbers.flatMap((c) => [label(c, 2.25, String(c)), label(c, 14.75, String(c))])}
      {model.count > 1 ? label(last / 2, 8.5, t('Placa {0}', { 0: board + 1 })) : null}
    </g>
  );
}

function resistorBands(p: PlacedPart): string[] {
  const v = p.part.inst.props['resistance'];
  const bands = typeof v === 'number' ? bandsForResistance(v, 4, 5) : null;
  return (bands ?? []).map((c) => COLOR_INFO[c].hex);
}

/** Cuerpo visto desde arriba, dibujado con su eje largo en horizontal. */
function bodyArt(p: PlacedPart): ReactNode {
  const { style, length, width, color, mark, axis } = p.body;
  const L = length * MM;
  const W = width * MM;
  // La marca, en el marco del cuerpo: a lo largo del eje y hacia un lado.
  const m = mark ? { x: mark.x * axis.x + mark.y * axis.y, y: -mark.x * axis.y + mark.y * axis.x } : { x: 0, y: 0 };
  const box = (extra: ReactNode = null, rx = 0.15) => (
    <>
      <rect x={-L / 2} y={-W / 2} width={L} height={W} rx={rx} fill={color} stroke="#0f172a" strokeOpacity={0.5} strokeWidth={0.06} />
      {extra}
    </>
  );
  const round = (extra: ReactNode = null) => (
    <>
      <circle r={L / 2} fill={color} stroke="#0f172a" strokeOpacity={0.5} strokeWidth={0.06} />
      {extra}
    </>
  );
  switch (style) {
    case 'resistor':
      return box(resistorBands(p).map((c, i, all) => <rect key={i} x={i === all.length - 1 ? L * 0.3 : -L * 0.36 + i * L * 0.18} y={-W / 2} width={L * 0.08} height={W} fill={c} />), 0.3);
    case 'diode':
    case 'glass-diode':
      return box(<rect x={(m.x > 0 ? 0.28 : -0.42) * L} y={-W / 2} width={L * 0.14} height={W} fill={style === 'diode' ? '#e5e7eb' : '#111827'} />);
    case 'inductor':
      return box(null, 0.5);
    case 'disc':
    case 'ldr':
      return <ellipse rx={L / 2} ry={W / 2} fill={color} stroke="#0f172a" strokeOpacity={0.5} strokeWidth={0.06} />;
    case 'electrolytic':
    case 'buzzer':
      return round(
        <>
          <path d={`M${n(m.x * L * 0.28)} ${n(-L * 0.41)}A${n(L / 2)} ${n(L / 2)} 0 0 ${m.x > 0 ? 1 : 0} ${n(m.x * L * 0.28)} ${n(L * 0.41)}Z`} fill="#cbd5e1" />
          <text x={-m.x * L * 0.24} y={0.3} fontSize={0.9} fill="#fff" textAnchor="middle">
            +
          </text>
        </>,
      );
    case 'led':
      return round(
        <>
          <circle cx={-L * 0.12} cy={-L * 0.14} r={L * 0.14} fill="#fff" fillOpacity={0.6} />
          {mark ? <line x1={m.x * L * 0.42} x2={m.x * L * 0.42} y1={-L * 0.27} y2={L * 0.27} stroke="#0f172a" strokeWidth={0.18} /> : null}
        </>,
      );
    case 'dip':
      return box(
        <>
          <circle cx={(m.x < 0 ? -1 : 1) * (L / 2)} r={0.4} fill="#64748b" />
          <circle cx={-L / 2 + 0.45} cy={W / 2 - 0.45} r={0.16} fill="#e2e8f0" />
        </>,
      );
    case 'seven-segment':
      return box(
        <text y={1.7} fontSize={4.8} textAnchor="middle" fill="#ef4444" fontFamily="monospace">
          8.
        </text>,
      );
    case 'to92':
      return <path d={`M${n(-L / 2)} ${n(m.y * W * 0.35)}H${n(L / 2)}A${n(L / 2)} ${n(L / 2)} 0 0 ${m.y > 0 ? 0 : 1} ${n(-L / 2)} ${n(m.y * W * 0.35)}Z`} fill={color} stroke="#0f172a" strokeWidth={0.06} />;
    case 'to220':
      return box(<rect x={-L / 2} y={m.y > 0 ? -W / 2 : W / 2 - 0.5} width={L} height={0.5} fill="#cbd5e1" />);
    case 'button':
      return box(<circle r={W * 0.3} fill="#ef4444" />);
    case 'pot':
      return box(
        <>
          <circle r={W * 0.32} fill="#f8fafc" />
          <line y2={-W * 0.3} stroke="#0f172a" strokeWidth={0.2} />
        </>,
      );
    case 'slide-switch':
      return box(<rect x={-L * 0.05} y={-W * 0.25} width={L * 0.3} height={W * 0.5} fill="#f8fafc" />);
    default:
      return box();
  }
}

function PartArt({ placed }: { readonly placed: PlacedPart }) {
  const { center, axis, style } = placed.body;
  const angle = (Math.atan2(axis.y, axis.x) * 180) / Math.PI;
  const lying = placed.legs.length === 2;
  const light = style === 'resistor' || style === 'led' || style === 'disc' || style === 'ldr';
  // El nombre va dentro de los chips y al lado de lo demás.
  const chip = style === 'dip';
  const half = (Math.abs(axis.y) > 0.5 ? placed.body.length : placed.body.width) * MM * 0.5;
  return (
    <g>
      {placed.legs.map((l, i) => {
        const p = holePoint(l.hole);
        const to = lying ? center : { x: p.x, y: style === 'dip' || style === 'seven-segment' || style === 'button' ? p.y + Math.sign(center.y - p.y) * 0.5 : center.y };
        return <line key={i} x1={p.x} y1={p.y} x2={to.x} y2={to.y} stroke="#94a3b8" strokeWidth={0.18} strokeLinecap="round" />;
      })}
      <g transform={`translate(${n(center.x)} ${n(center.y)}) rotate(${n(angle)})`}>{bodyArt(placed)}</g>
      <text x={center.x} y={chip ? center.y + 0.3 : center.y - half - 0.2} fontSize={0.85} fontWeight={700} textAnchor="middle" fill={chip ? '#f8fafc' : '#0f172a'} stroke={chip ? 'none' : '#f5f5f0'} strokeWidth={0.22} paintOrder="stroke">
        {chip && placed.part.chip ? `${placed.part.ref} ${placed.part.name}` : placed.part.ref}
      </text>
      {light ? null : <title>{placed.part.name}</title>}
    </g>
  );
}

/** Cable con una curva suave, para que se distinga de los que van paralelos. */
function wirePathOf(a: Point, b: Point): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const bend = Math.min(1.6, l * 0.12);
  return `M${n(a.x)} ${n(a.y)}Q${n((a.x + b.x) / 2 - (dy / l) * bend)} ${n((a.y + b.y) / 2 + (dx / l) * bend)} ${n(b.x)} ${n(b.y)}`;
}

/** Zona que se enseña al acercar: el paso con algo de placa alrededor. */
function focusFrame(points: readonly Point[], whole: Frame): Frame {
  const width = Math.min(whole.width, Math.max(22, Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)) + 8));
  const height = Math.min(whole.height, Math.max(16, Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)) + 7));
  const cx = (Math.max(...points.map((p) => p.x)) + Math.min(...points.map((p) => p.x))) / 2;
  const cy = (Math.max(...points.map((p) => p.y)) + Math.min(...points.map((p) => p.y))) / 2;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  return { x: clamp(cx - width / 2, whole.x, whole.x + whole.width - width), y: clamp(cy - height / 2, whole.y, whole.y + whole.height - height), width, height };
}

export function BreadboardView({ plan, colors, done, step, zoom, name }: { readonly plan: BreadboardPlan; readonly colors: ReadonlyMap<string, WireColor>; /** Pasos terminados. */ readonly done: readonly BuildStep[]; /** Paso actual; null enseña el montaje acabado. */ readonly step: BuildStep | null; readonly zoom: boolean; readonly name: string }) {
  const boxes = useMemo(() => externalBoxes(plan), [plan]);
  const board = useMemo(() => Array.from({ length: plan.board.count }, (_, i) => <BoardArt key={i} model={plan.board} board={i} />), [plan]);
  const at = (e: WireEndPoint): Point => (isHole(e) ? holePoint(e.hole) : (boxes.find((b) => b.id === e.external)?.pins.get(e.pin) ?? { x: 0, y: 0 }));
  const whole = useMemo(() => {
    const f = boardFrame(plan.board);
    const x0 = Math.min(f.x, ...boxes.map((b) => b.x)) - 0.5;
    const y0 = Math.min(f.y, ...boxes.map((b) => b.y)) - 0.5;
    const x1 = Math.max(f.x + f.width, ...boxes.map((b) => b.x + b.width)) + 0.5;
    const y1 = Math.max(f.y + f.height, ...boxes.map((b) => b.y + b.height)) + 0.5;
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }, [plan, boxes]);
  const isDone = new Set(done.map((s) => s.id));
  const shown = (id: string) => step === null || isDone.has(id) || step.id === id;
  const part = plan.parts.find((p) => p.part.id === step?.part);
  const wire = plan.wires.find((w) => w.id === step?.wire);
  const spots = [...(part?.legs.map((l) => ({ p: holePoint(l.hole), name: holeName(l.hole, { ...plan.board, count: 1 }) })) ?? []), ...(wire ? [wire.a, wire.b].map((e) => ({ p: at(e), name: isHole(e) ? holeName(e.hole, { ...plan.board, count: 1 }) : '' })) : [])];
  const frame = zoom && spots.length > 0 ? focusFrame(spots.map((s) => s.p), whole) : whole;
  const cable = (w: PlanWire, current: boolean) => {
    const d = wirePathOf(at(w.a), at(w.b));
    return (
      <g key={w.id} fill="none" strokeLinecap="round" opacity={step !== null && !current ? 0.55 : 1} data-wire={w.id}>
        <path d={d} stroke="#0f172a" strokeWidth={current ? 0.62 : 0.46} strokeOpacity={0.55} />
        <path d={d} stroke={colors.get(w.id)?.hex} strokeWidth={current ? 0.46 : 0.32} />
      </g>
    );
  };
  return (
    <svg viewBox={[frame.x, frame.y, frame.width, frame.height].map(n).join(' ')} role="img" aria-label={t('Protoboard de {0}', { 0: name })} className="h-[56vh] w-full rounded bg-slate-200" fontFamily="Inter, Arial, sans-serif" data-breadboard>
      {board}
      {boxes.map((b) => (
        <g key={b.id} opacity={step === null || plan.wires.some((w) => shown(`w:${w.id}`) && [w.a, w.b].some((e) => !isHole(e) && e.external === b.id)) ? 1 : 0.35}>
          <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={0.5} fill="#1e3a5f" stroke="#0f172a" strokeWidth={0.1} />
          <text x={b.x + b.width / 2} y={b.y + (b.y < 0 ? 1.2 : 2.7)} fontSize={0.85} fontWeight={700} fill="#f8fafc" textAnchor="middle">
            {b.title}
          </text>
          {b.labels.map((l) => (
            <text key={`${l.text}${l.at.x}`} x={l.at.x} y={l.at.y} fontSize={0.75} fill="#bfdbfe" textAnchor="middle">
              {l.text}
            </text>
          ))}
          {[...b.pins].map(([id, p]) => (
            <circle key={id} cx={p.x} cy={p.y} r={0.28} fill="#d4a94a" stroke="#0f172a" strokeWidth={0.06} />
          ))}
        </g>
      ))}
      {plan.parts.filter((p) => shown(`p:${p.part.id}`)).map((p) => (
        <g key={p.part.id} data-part={p.part.ref}>
          <PartArt placed={p} />
        </g>
      ))}
      {plan.wires.filter((w) => shown(`w:${w.id}`) && w !== wire).map((w) => cable(w, false))}
      {wire ? cable(wire, true) : null}
      {spots.map((s, i) => (
        <g key={i} data-spot={s.name}>
          <circle cx={s.p.x} cy={s.p.y} r={0.55} fill="none" stroke="#db2777" strokeWidth={0.18} />
        </g>
      ))}
    </svg>
  );
}
