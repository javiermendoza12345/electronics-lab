import { Circle, Group, Line, Rect } from 'react-konva';
import { Label, Lead, PIN_METAL, prop, verticalGradient, type Art, type Bounds } from './art-kit';

/** Piezas de radio: condensador variable de sintonía, antena telescópica y auricular. */

const metal = (x0: number, x1: number, u: number) => ({
  fillLinearGradientStartPoint: { x: x0 * u, y: 0 },
  fillLinearGradientEndPoint: { x: x1 * u, y: 0 },
  fillLinearGradientColorStops: PIN_METAL.flatMap((c, i) => [i / 2, c]),
});

/** Condensador variable de plástico (polivaricón) con el mando girado según su posición. */
const VariableCapacitor: Art = ({ inst, def, u }) => {
  const position = Number(prop(inst, def, 'position'));
  const angle = ((Number.isFinite(position) ? Math.min(100, Math.max(0, position)) : 50) / 100) * 270 - 135;
  const a = (angle * Math.PI) / 180;
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 2, 0, 2, -0.3]} u={u} />
      <Lead points={[6, 0, 4, 0, 4, -0.3]} u={u} />
      <Rect x={1.5 * u} y={-2.5 * u} width={3 * u} height={2.3 * u} cornerRadius={0.2 * u} {...verticalGradient(-2.5, -0.2, u, [0, '#f1f5f9', 1, '#cbd5e1'])} stroke="#94a3b8" strokeWidth={0.6} />
      <Circle x={3 * u} y={-1.35 * u} radius={0.95 * u} fill="#334155" stroke="#0f172a" strokeWidth={0.6} />
      <Line points={[3 * u, -1.35 * u, (3 + Math.sin(a) * 0.8) * u, (-1.35 - Math.cos(a) * 0.8) * u]} stroke="#f8fafc" strokeWidth={0.16 * u} lineCap="round" />
    </Group>
  );
};

/** Antena telescópica sobre su base (rotulada AM o FM), con la toma de tierra abajo. */
const antenna = (band: 'AM' | 'FM'): Art => ({ u }) => (
  <Group listening={false}>
    {[
      [-6, -4.2, 0.12],
      [-4.2, -2.2, 0.18],
      [-2.2, 0.4, 0.24],
    ].map(([y0 = 0, y1 = 0, w = 0]) => (
      <Rect key={y0} x={-w * u} y={y0 * u} width={2 * w * u} height={(y1 - y0) * u} {...metal(-w, w, u)} />
    ))}
    <Circle x={0} y={-6.1 * u} radius={0.25 * u} {...metal(-0.25, 0.25, u)} />
    {[1, 1.6].map((r) => (
      <Group key={r} x={0} y={-5.4 * u}>
        <Line points={arcPoints(r, -40, 40).map((v) => v * u)} stroke="#f59e0b" strokeWidth={0.12 * u} lineCap="round" />
        <Line points={arcPoints(r, 140, 220).map((v) => v * u)} stroke="#f59e0b" strokeWidth={0.12 * u} lineCap="round" />
      </Group>
    ))}
    <Lead points={[0, 5.2, 0, 6]} u={u} color="#16a34a" />
    <Rect x={-1.05 * u} y={0.4 * u} width={2.1 * u} height={4.8 * u} cornerRadius={0.3 * u} {...verticalGradient(0.4, 5.2, u, [0, '#475569', 1, '#1e293b'])} />
    <Label cx={0} cy={1.6} text={band} size={0.75} u={u} fill="#fbbf24" bold />
    <Circle x={0} y={3.3 * u} radius={0.55 * u} fill="#0f172a" stroke="#94a3b8" strokeWidth={0.6} />
    <Label cx={0} cy={4.6} text="GND" size={0.5} u={u} fill="#86efac" />
  </Group>
);

/** Arco (en grados) de radio r centrado en el origen, como polilínea. */
function arcPoints(r: number, from: number, to: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = ((from + ((to - from) * i) / 8) * Math.PI) / 180;
    pts.push(r * Math.cos(a), r * Math.sin(a));
  }
  return pts;
}

/** Auricular de botón con su cable de dos hilos. */
const Earphone: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 2, 0, 2.7, -1.4]} u={u} color="#475569" />
    <Lead points={[6, 0, 4, 0, 3.3, -1.4]} u={u} color="#475569" />
    <Rect x={2.55 * u} y={-1.9 * u} width={0.9 * u} height={0.7 * u} cornerRadius={0.15 * u} fill="#1f2937" />
    <Circle
      x={3 * u}
      y={-3.1 * u}
      radius={1.3 * u}
      fillRadialGradientStartPoint={{ x: -0.4 * u, y: -0.4 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={1.4 * u}
      fillRadialGradientColorStops={[0, '#4b5563', 0.7, '#1f2937', 1, '#0b0f14']}
    />
    <Circle x={3 * u} y={-3.1 * u} radius={0.75 * u} fill="#111827" stroke="#6b7280" strokeWidth={0.6} />
    {[-0.35, 0, 0.35].flatMap((dx) => [-0.35, 0, 0.35].map((dy) => <Circle key={`${dx},${dy}`} x={(3 + dx) * u} y={(-3.1 + dy) * u} radius={0.08 * u} fill="#9ca3af" />))}
  </Group>
);

export const RADIO_ARTS: Readonly<Record<string, Art>> = {
  'passive.capacitor-variable': VariableCapacitor,
  'power.am-antenna': antenna('AM'),
  'power.fm-antenna': antenna('FM'),
  'actuator.earphone': Earphone,
};

export const RADIO_BOUNDS: Readonly<Record<string, Bounds>> = {
  'passive.capacitor-variable': [0, -2.6, 6, 2.9],
  'power.am-antenna': [-1.3, -6.4, 2.6, 12.4],
  'power.fm-antenna': [-1.3, -6.4, 2.6, 12.4],
  'actuator.earphone': [0, -4.5, 6, 4.7],
};
