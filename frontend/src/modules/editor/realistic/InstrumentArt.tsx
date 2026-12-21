import { Circle, Group, Line, Rect } from 'react-konva';
import { Label, Lead, PIN_METAL, prop, verticalGradient, type Art, type Bounds } from './art-kit';

/** Fusible de cartucho, multímetro de mano y generador de funciones de banco. */

const metalX = (x0: number, x1: number, u: number) => ({
  fillLinearGradientStartPoint: { x: 0, y: x0 * u },
  fillLinearGradientEndPoint: { x: 0, y: x1 * u },
  fillLinearGradientColorStops: PIN_METAL.flatMap((c, i) => [i / 2, c]),
});

/** Cartucho de vidrio con casquillos metálicos y el hilo fusible dentro; fundido, el hilo está roto y ennegrecido. */
const Fuse: Art = ({ u, live }) => {
  const blown = live?.active === true;
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 1.4, 0]} u={u} />
      <Lead points={[6, 0, 4.6, 0]} u={u} />
      <Rect x={1.3 * u} y={-0.55 * u} width={0.7 * u} height={1.1 * u} cornerRadius={0.1 * u} {...metalX(-0.55, 0.55, u)} stroke="#475569" strokeWidth={0.5} />
      <Rect x={4 * u} y={-0.55 * u} width={0.7 * u} height={1.1 * u} cornerRadius={0.1 * u} {...metalX(-0.55, 0.55, u)} stroke="#475569" strokeWidth={0.5} />
      <Rect x={2 * u} y={-0.45 * u} width={2 * u} height={0.9 * u} fill={blown ? 'rgba(68,64,60,0.55)' : 'rgba(226,232,240,0.35)'} stroke="#94a3b8" strokeWidth={0.6} />
      {blown ? (
        <>
          <Line points={[2 * u, 0, 2.75 * u, 0.1 * u]} stroke="#57534e" strokeWidth={0.07 * u} />
          <Line points={[3.3 * u, -0.1 * u, 4 * u, 0]} stroke="#57534e" strokeWidth={0.07 * u} />
          <Circle x={3 * u} y={0} radius={0.25 * u} fill="rgba(41,37,36,0.7)" />
        </>
      ) : (
        <Line points={[2 * u, 0, 4 * u, 0]} stroke="#e2e8f0" strokeWidth={0.07 * u} />
      )}
      <Rect x={2.05 * u} y={-0.4 * u} width={1.9 * u} height={0.18 * u} fill="rgba(255,255,255,0.35)" />
    </Group>
  );
};

/** Modo abreviado como en el selector de un multímetro. */
const MODE_SHORT: Readonly<Record<string, string>> = {
  'V continua': 'V⎓',
  'V alterna (RMS)': 'V~',
  'A continua': 'A⎓',
  'A alterna (RMS)': 'A~',
};

/** Multímetro de mano con la lectura en la pantalla y las puntas roja (V/A) y negra (COM) hacia abajo. */
const Multimeter: Art = ({ inst, def, u, live }) => {
  const mode = String(prop(inst, def, 'mode'));
  const short = MODE_SHORT[mode] ?? 'V⎓';
  const shown = live?.reading?.split('\n')[0] ?? `0.000 ${short[0] ?? 'V'}`;
  const knob = ['V continua', 'V alterna (RMS)', 'A continua', 'A alterna (RMS)'].indexOf(mode);
  const a = ((-60 + Math.max(0, knob) * 40) * Math.PI) / 180;
  return (
    <Group listening={false}>
      <Lead points={[0, 6, 0, 4.9]} u={u} color="#dc2626" />
      <Lead points={[4, 6, 4, 4.9]} u={u} color="#27272a" />
      <Rect x={-0.6 * u} y={-0.6 * u} width={5.2 * u} height={5.6 * u} cornerRadius={0.5 * u} {...verticalGradient(-0.6, 5, u, [0, '#facc15', 1, '#ca8a04'])} stroke="#854d0e" strokeWidth={0.8} />
      <Rect x={-0.3 * u} y={-0.3 * u} width={4.6 * u} height={5 * u} cornerRadius={0.3 * u} fill="#27272a" />
      <Rect x={0 * u} y={0 * u} width={4 * u} height={1.5 * u} cornerRadius={0.12 * u} fill="#a3b18a" stroke="#3f3f46" strokeWidth={0.6} />
      <Label cx={2} cy={0.75} text={shown} size={shown.length > 9 ? 0.5 : 0.62} u={u} fill="#1c1917" bold />
      <Circle x={2 * u} y={3 * u} radius={0.95 * u} fillRadialGradientStartPoint={{ x: -0.3 * u, y: -0.3 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={u} fillRadialGradientColorStops={[0, '#71717a', 1, '#18181b']} />
      <Line points={[2 * u, 3 * u, (2 + Math.sin(a) * 0.85) * u, (3 - Math.cos(a) * 0.85) * u]} stroke="#fafafa" strokeWidth={0.14 * u} lineCap="round" />
      <Label cx={2} cy={1.85} text={short} size={0.45} u={u} fill="#fde047" bold />
      <Circle x={0} y={4.6 * u} radius={0.25 * u} fill="#dc2626" stroke="#450a0a" strokeWidth={0.6} />
      <Circle x={4 * u} y={4.6 * u} radius={0.25 * u} fill="#18181b" stroke="#000" strokeWidth={0.6} />
    </Group>
  );
};

/** Dibujo pequeño de la forma de onda elegida en la pantalla del generador. */
function wavePoints(shape: string, u: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const phase = (t * 2) % 1;
    let v: number;
    if (shape === 'cuadrada') v = phase < 0.5 ? 1 : -1;
    else if (shape === 'triangular') v = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    else if (shape === 'diente de sierra') v = 2 * phase - 1;
    else if (shape === 'barrido') v = Math.sin(2 * Math.PI * (1 * t + 2.5 * t * t));
    else v = Math.sin(2 * Math.PI * 2 * t);
    pts.push((2.3 + 3.2 * t) * u, (0.9 - 0.55 * v) * u);
  }
  return pts;
}

/** Generador de funciones de banco: pantalla con la onda, mando de frecuencia y bornes de salida. */
const FunctionGenerator: Art = ({ inst, def, u }) => {
  const shape = String(prop(inst, def, 'shape'));
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 1.2, 0]} u={u} color="#dc2626" />
      <Lead points={[0, 4, 1.2, 4]} u={u} color="#27272a" />
      <Rect x={0.9 * u} y={-1 * u} width={6.1 * u} height={6 * u} cornerRadius={0.35 * u} {...verticalGradient(-1, 5, u, [0, '#e2e8f0', 1, '#94a3b8'])} stroke="#334155" strokeWidth={0.8} />
      <Rect x={2 * u} y={-0.5 * u} width={3.8 * u} height={2.8 * u} cornerRadius={0.15 * u} fill="#052e16" stroke="#14532d" strokeWidth={0.8} />
      <Line points={wavePoints(shape, u)} stroke="#4ade80" strokeWidth={0.1 * u} lineJoin="round" />
      <Label cx={3.9} cy={1.9} text={shape === 'diente de sierra' ? 'sierra' : shape} size={0.42} u={u} fill="#86efac" />
      <Circle x={5.9 * u} y={3.6 * u} radius={0.7 * u} fillRadialGradientStartPoint={{ x: -0.2 * u, y: -0.2 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={0.75 * u} fillRadialGradientColorStops={[0, '#64748b', 1, '#0f172a']} />
      {[0, 4].map((y) => (
        <Group key={y}>
          <Circle x={1.5 * u} y={y * u} radius={0.42 * u} fill={y === 0 ? '#dc2626' : '#18181b'} stroke="#0f172a" strokeWidth={0.6} />
          <Circle x={1.5 * u} y={y * u} radius={0.16 * u} fill="#cbd5e1" />
        </Group>
      ))}
      <Label cx={3.3} cy={3.4} text="FG" size={0.6} u={u} fill="#1e293b" bold />
    </Group>
  );
};

export const INSTRUMENT_ARTS: Readonly<Record<string, Art>> = {
  'passive.fuse': Fuse,
  'instrument.multimeter': Multimeter,
  'instrument.function-generator': FunctionGenerator,
};

export const INSTRUMENT_BOUNDS: Readonly<Record<string, Bounds>> = {
  'passive.fuse': [0, -0.6, 6, 1.2],
  'instrument.multimeter': [-0.6, -0.6, 5.2, 6.6],
  'instrument.function-generator': [0, -1, 7, 6],
};
