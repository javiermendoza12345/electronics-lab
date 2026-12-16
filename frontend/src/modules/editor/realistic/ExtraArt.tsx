import { Circle, Ellipse, Group, Line, Path, Rect } from 'react-konva';
import { CHIP_BODY, Chip, Label, Lead, PIN_METAL, prop, verticalGradient, type Art, type ArtLive, type Bounds } from './art-kit';

/**
 * Tercera tanda de piezas realistas: Zener, puente, 555, reguladores, transformador,
 * relés, displays de 7 segmentos, LED RGB, matriz 8×8, potenciómetro deslizante, joystick
 * y PIR. Los que emiten luz la toman del estado de la simulación (`live.parts`).
 */

const metal = (y0: number, y1: number, u: number) => verticalGradient(y0, y1, u, PIN_METAL.flatMap((c, i) => [i / 2, c]));

/** Colores encendido y apagado de cada color de LED. */
const LIGHT: Readonly<Record<string, readonly [string, string]>> = {
  rojo: ['#ff3b30', '#3f0d0d'],
  verde: ['#4ade80', '#0f2e1a'],
  amarillo: ['#fde047', '#3a3208'],
  azul: ['#60a5fa', '#0c1d3a'],
  blanco: ['#f8fafc', '#2a2f36'],
};

const brightness = (live: ArtLive | undefined, part: string): number => live?.parts?.get(part) ?? 0;

/** Color de un segmento entre apagado y encendido según su brillo. */
function lit(color: string, b: number): string {
  const [on, off] = LIGHT[color] ?? LIGHT['rojo'] ?? ['#f00', '#300'];
  return b > 0.02 ? on : off;
}

// ───────────────────────── Semiconductores ─────────────────────────

/** Zener en cápsula de vidrio DO-35, con la banda negra del cátodo junto a K. */
const Zener: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 2, 0]} u={u} />
    <Lead points={[4, 0, 6, 0]} u={u} />
    <Rect x={1.9 * u} y={-0.5 * u} width={2.2 * u} height={1 * u} cornerRadius={0.45 * u} {...verticalGradient(-0.5, 0.5, u, [0, '#fed7aa', 0.4, '#fb923c', 1, '#9a3412'])} opacity={0.92} stroke="#7c2d12" strokeWidth={0.5} />
    <Rect x={2.3 * u} y={-0.18 * u} width={1.2 * u} height={0.36 * u} fill="#78350f" opacity={0.6} />
    <Rect x={3.55 * u} y={-0.5 * u} width={0.3 * u} height={1 * u} fill="#111827" />
    <Rect x={2.1 * u} y={-0.4 * u} width={1.6 * u} height={0.15 * u} cornerRadius={0.07 * u} fill="rgba(255,255,255,0.5)" />
  </Group>
);

/** Puente rectificador en bloque negro, con las marcas ~, + y − serigrafiadas. */
const Bridge: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 1.2, 0]} u={u} />
    <Lead points={[0, 4, 1.2, 4]} u={u} />
    <Lead points={[6, 0, 4.8, 0]} u={u} />
    <Lead points={[6, 4, 4.8, 4]} u={u} />
    <Rect x={1 * u} y={-0.9 * u} width={4 * u} height={5.8 * u} cornerRadius={0.3 * u} {...verticalGradient(-0.9, 4.9, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
    <Label cx={1.75} cy={0} text="~" size={0.7} u={u} fill="#e4e4e7" bold />
    <Label cx={1.75} cy={4} text="~" size={0.7} u={u} fill="#e4e4e7" bold />
    <Label cx={4.25} cy={0} text="+" size={0.7} u={u} fill="#e4e4e7" bold />
    <Label cx={4.25} cy={4} text="−" size={0.7} u={u} fill="#e4e4e7" bold />
    <Label cx={3} cy={2} text="KBP" size={0.45} u={u} fill="#a1a1aa" />
  </Group>
);

const Timer555: Art = ({ u }) => (
  <Chip
    spec={{
      x: 1,
      y: -1,
      w: 6,
      h: 8,
      label: '555',
      part: 'NE555',
      leads: [0, 2, 4, 6].flatMap((y) => [
        [0, y, 1, y],
        [8, y, 7, y],
      ]),
    }}
    u={u}
  />
);

// ───────────────────────── Alimentación ─────────────────────────

/** Regulador en TO-220 con aleta: IN a la izquierda, OUT a la derecha y GND/ADJ abajo. */
function regulator(label: string): Art {
  return function Regulator({ u }) {
    return (
      <Group listening={false}>
        <Lead points={[0, 0, 1.7, 0]} u={u} />
        <Lead points={[6, 0, 4.3, 0]} u={u} />
        <Lead points={[3, 3, 3, 0.7]} u={u} />
        <Rect x={1.6 * u} y={-3.6 * u} width={2.8 * u} height={1.3 * u} cornerRadius={0.1 * u} {...metal(-3.6, -2.3, u)} stroke="#64748b" strokeWidth={0.6} />
        <Circle x={3 * u} y={-2.95 * u} radius={0.38 * u} fill="#334155" />
        <Rect x={1.7 * u} y={-2.4 * u} width={2.6 * u} height={3.1 * u} cornerRadius={0.12 * u} {...verticalGradient(-2.4, 0.7, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
        <Label cx={3} cy={-1.3} text={label} size={0.55} u={u} fill="#e4e4e7" bold />
        <Label cx={2.25} cy={-0.2} text="IN" size={0.34} u={u} fill="#a1a1aa" />
        <Label cx={3.75} cy={-0.2} text="OUT" size={0.34} u={u} fill="#a1a1aa" />
      </Group>
    );
  };
}

/** Transformador de chapas E-I con el carrete de cobre y bornes a cada lado. */
const Transformer: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 1.6, 0]} u={u} />
    <Lead points={[0, 4, 1.6, 4]} u={u} />
    <Lead points={[6, 0, 4.4, 0]} u={u} />
    <Lead points={[6, 4, 4.4, 4]} u={u} />
    <Rect x={0.9 * u} y={-1 * u} width={4.2 * u} height={6 * u} cornerRadius={0.15 * u} {...verticalGradient(-1, 5, u, [0, '#9ca3af', 0.5, '#6b7280', 1, '#374151'])} stroke="#1f2937" strokeWidth={0.6} />
    {Array.from({ length: 9 }, (_, i) => (
      <Line key={i} points={[0.9 * u, (-0.4 + i * 0.6) * u, 5.1 * u, (-0.4 + i * 0.6) * u]} stroke="rgba(0,0,0,0.18)" strokeWidth={0.6} />
    ))}
    <Rect x={1.6 * u} y={-0.2 * u} width={2.8 * u} height={4.4 * u} cornerRadius={0.3 * u} fillLinearGradientStartPoint={{ x: 1.6 * u, y: 0 }} fillLinearGradientEndPoint={{ x: 4.4 * u, y: 0 }} fillLinearGradientColorStops={[0, '#7c2d12', 0.3, '#f59e0b', 0.6, '#c2410c', 1, '#7c2d12']} />
    <Line points={[3 * u, -0.2 * u, 3 * u, 4.2 * u]} stroke="#451a03" strokeWidth={0.12 * u} />
    <Label cx={2.3} cy={2} text="P" size={0.55} u={u} fill="#fff7ed" bold />
    <Label cx={3.7} cy={2} text="S" size={0.55} u={u} fill="#fff7ed" bold />
  </Group>
);

// ───────────────────────── Relés ─────────────────────────

/** Cápsula azul de un relé de 5 V con su contacto dibujado según el estado. */
function RelayCube({ x, y, w, h, u, active }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly u: number; readonly active: boolean }) {
  return (
    <Group listening={false}>
      <Rect x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={0.2 * u} {...verticalGradient(y, y + h, u, [0, '#3b82f6', 0.5, '#1d4ed8', 1, '#1e3a8a'])} stroke="#172554" strokeWidth={0.6} />
      <Label cx={x + w / 2} cy={y + 0.8} text="5VDC" size={0.45} u={u} fill="#dbeafe" bold />
      <Label cx={x + w / 2} cy={y + 1.5} text="10A 250VAC" size={0.32} u={u} fill="#bfdbfe" />
      {/* Esquema del contacto: COM bascula hacia NA cuando la bobina está activada. */}
      <Line points={[(x + w - 0.6) * u, (y + h / 2) * u, (x + 0.9) * u, (y + h / 2 + (active ? -0.9 : 0.9)) * u]} stroke="#e0f2fe" strokeWidth={0.12 * u} lineCap="round" />
      <Circle x={(x + 0.7) * u} y={(y + h / 2 - 1) * u} radius={0.14 * u} fill="#e0f2fe" />
      <Circle x={(x + 0.7) * u} y={(y + h / 2 + 1) * u} radius={0.14 * u} fill="#e0f2fe" />
    </Group>
  );
}

const Relay: Art = ({ u, live }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 1.2, 0]} u={u} />
    <Lead points={[0, 4, 1.2, 4]} u={u} />
    {[0, 2, 4].map((y) => (
      <Lead key={y} points={[8, y, 6.8, y]} u={u} />
    ))}
    <RelayCube x={1} y={-1} w={6} h={6} u={u} active={live?.active === true} />
  </Group>
);

const RelayModule: Art = ({ u, live }) => {
  const active = live?.active === true;
  return (
    <Group listening={false}>
      {[0, 2, 4].map((y) => (
        <Lead key={`l${y}`} points={[0, y, 1.1, y]} u={u} />
      ))}
      {[0, 2, 4].map((y) => (
        <Lead key={`r${y}`} points={[8, y, 7.4, y]} u={u} />
      ))}
      <Rect x={0.6 * u} y={-1.2 * u} width={7 * u} height={6.4 * u} cornerRadius={0.3 * u} {...verticalGradient(-1.2, 5.2, u, [0, '#1e40af', 1, '#172554'])} stroke="#0b1533" strokeWidth={0.8} />
      {[0, 2, 4].map((y) => (
        <Rect key={y} x={0.85 * u} y={(y - 0.35) * u} width={0.7 * u} height={0.7 * u} cornerRadius={0.1 * u} fill="#eab308" stroke="#a16207" strokeWidth={0.5} />
      ))}
      <RelayCube x={2.2} y={-0.8} w={3.6} h={5.6} u={u} active={active} />
      <Rect x={6 * u} y={-0.8 * u} width={1.5 * u} height={5.6 * u} cornerRadius={0.15 * u} {...verticalGradient(-0.8, 4.8, u, [0, '#22c55e', 1, '#15803d'])} stroke="#14532d" strokeWidth={0.6} />
      {[0, 2, 4].map((y) => (
        <Group key={y}>
          <Circle x={6.75 * u} y={y * u} radius={0.45 * u} {...metal(y - 0.45, y + 0.45, u)} stroke="#475569" strokeWidth={0.5} />
          <Line points={[6.45 * u, y * u, 7.05 * u, y * u]} stroke="#334155" strokeWidth={0.1 * u} />
        </Group>
      ))}
      <Circle x={1.2 * u} y={-0.6 * u} radius={0.22 * u} fill={active ? '#ef4444' : '#450a0a'} />
      <Label cx={1.65} cy={0} text="VCC" size={0.3} u={u} fill="#dbeafe" />
      <Label cx={1.65} cy={2} text="GND" size={0.3} u={u} fill="#dbeafe" />
      <Label cx={1.65} cy={4} text="IN" size={0.3} u={u} fill="#dbeafe" />
    </Group>
  );
};

// ───────────────────────── Displays y LED ─────────────────────────

/** Segmentos a–g (x, y, ancho, alto) de un dígito de 6,4 × 4 unidades, sin inclinar. */
const DIGIT: Readonly<Record<string, readonly [number, number, number, number]>> = {
  a: [0.5, 0, 2.6, 0.5],
  b: [3.1, 0.45, 0.5, 2.6],
  c: [3.1, 3.35, 0.5, 2.6],
  d: [0.5, 5.9, 2.6, 0.5],
  e: [0, 3.35, 0.5, 2.6],
  f: [0, 0.45, 0.5, 2.6],
  g: [0.5, 2.95, 2.6, 0.5],
};

const SevenSegment: Art = ({ inst, def, u, live }) => {
  const color = String(prop(inst, def, 'color'));
  return (
    <Group listening={false}>
      {[0, 2, 4, 6, 8].flatMap((x) => [<Lead key={`t${x}`} points={[x, 0, x, 1]} u={u} />, <Lead key={`b${x}`} points={[x, 10, x, 9]} u={u} />])}
      <Rect x={-0.8 * u} y={0.9 * u} width={9.6 * u} height={8.2 * u} cornerRadius={0.2 * u} {...verticalGradient(0.9, 9.1, u, [0, '#3f3f46', 1, '#18181b'])} stroke="#000" strokeWidth={0.6} />
      <Group x={2.4 * u} y={1.8 * u} skewX={-0.1}>
        {Object.entries(DIGIT).map(([seg, [x, y, w, h]]) => (
          <Rect key={seg} x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={0.2 * u} fill={lit(color, brightness(live, seg))} shadowColor={lit(color, 1)} shadowBlur={brightness(live, seg) > 0.02 ? 0.8 * u : 0} />
        ))}
      </Group>
      <Circle x={6.6 * u} y={8.1 * u} radius={0.3 * u} fill={lit(color, brightness(live, 'dp'))} />
    </Group>
  );
};

const RgbLed: Art = ({ u, live }) => {
  const [r, g, b] = ['R', 'G', 'B'].map((p) => Math.min(1, brightness(live, p) * 1.5));
  const on = (r ?? 0) + (g ?? 0) + (b ?? 0) > 0.02;
  const mix = `rgb(${Math.round(235 * (r ?? 0) + 20)}, ${Math.round(235 * (g ?? 0) + 20)}, ${Math.round(235 * (b ?? 0) + 20)})`;
  const w = 3;
  const x = 1.5;
  const dome = `M ${x * u} ${1.2 * u} L ${x * u} ${-1 * u} A ${(w / 2) * u} ${(w / 2) * u} 0 0 1 ${(x + w) * u} ${-1 * u} L ${(x + w) * u} ${1.2 * u} Z`;
  return (
    <Group listening={false}>
      <Lead points={[0, 4, 0, 2.6, 2.1, 1.6]} u={u} />
      <Lead points={[2, 4, 2, 2.4, 2.7, 1.6]} u={u} />
      <Lead points={[4, 4, 4, 2.6, 3.3, 1.6]} u={u} />
      <Lead points={[6, 4, 6, 2.6, 3.9, 1.6]} u={u} />
      <Path data={dome} fill={on ? mix : '#f1f5f9'} opacity={0.95} stroke="#94a3b8" strokeWidth={0.6} shadowColor={mix} shadowBlur={on ? 1.5 * u : 0} />
      <Rect x={(x - 0.15) * u} y={1.1 * u} width={(w + 0.3) * u} height={0.5 * u} cornerRadius={0.15 * u} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={0.6} />
      <Ellipse x={(x + 0.7) * u} y={-1.3 * u} radiusX={0.3 * u} radiusY={0.6 * u} fill="rgba(255,255,255,0.75)" />
    </Group>
  );
};

const LedMatrix: Art = ({ inst, def, u, live }) => {
  const color = String(prop(inst, def, 'color'));
  return (
    <Group listening={false}>
      {Array.from({ length: 8 }, (_, i) => (
        <Lead key={`r${i}`} points={[0, 2 * i, 1, 2 * i]} u={u} />
      ))}
      {Array.from({ length: 8 }, (_, i) => (
        <Lead key={`c${i}`} points={[2 + 2 * i, 16, 2 + 2 * i, 15]} u={u} />
      ))}
      <Rect x={1 * u} y={-1 * u} width={16 * u} height={16 * u} cornerRadius={0.3 * u} {...verticalGradient(-1, 15, u, [0, '#27272a', 1, '#09090b'])} stroke="#000" strokeWidth={0.8} />
      {Array.from({ length: 64 }, (_, k) => {
        const r = Math.floor(k / 8);
        const c = k % 8;
        const b = brightness(live, `${r + 1},${c + 1}`);
        return <Circle key={k} x={(2 + 2 * c) * u} y={2 * r * u} radius={0.72 * u} fill={lit(color, b)} shadowColor={lit(color, 1)} shadowBlur={b > 0.02 ? 0.8 * u : 0} />;
      })}
    </Group>
  );
};

// ───────────────────────── Entradas ─────────────────────────

const SlidePot: Art = ({ inst, def, u }) => {
  const pos = Math.min(100, Math.max(0, Number(prop(inst, def, 'position')))) / 100;
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 0.8, 0]} u={u} />
      <Lead points={[6, 0, 5.2, 0]} u={u} />
      <Lead points={[3, 2, 3, 0.8]} u={u} />
      <Rect x={0.6 * u} y={-0.8 * u} width={4.8 * u} height={1.6 * u} cornerRadius={0.2 * u} {...verticalGradient(-0.8, 0.8, u, [0, '#3f3f46', 1, '#18181b'])} stroke="#000" strokeWidth={0.6} />
      <Rect x={1 * u} y={-0.12 * u} width={4 * u} height={0.24 * u} cornerRadius={0.12 * u} fill="#09090b" />
      <Rect x={(0.85 + 3.7 * pos) * u} y={-1.1 * u} width={0.6 * u} height={2.2 * u} cornerRadius={0.12 * u} {...verticalGradient(-1.1, 1.1, u, [0, '#f8fafc', 1, '#94a3b8'])} stroke="#475569" strokeWidth={0.6} />
    </Group>
  );
};

const Joystick: Art = ({ inst, def, u }) => {
  const dx = (Number(prop(inst, def, 'x')) / 100 - 0.5) * 1.2;
  const dy = (0.5 - Number(prop(inst, def, 'y')) / 100) * 1.2;
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.5, p.position.y]} u={u} />
      ))}
      <Rect x={1 * u} y={-1 * u} width={6.2 * u} height={10 * u} cornerRadius={0.4 * u} {...verticalGradient(-1, 9, u, [0, '#1f2937', 1, '#030712'])} stroke="#000" strokeWidth={0.8} />
      {def.pins.map((p) => (
        <Group key={p.id}>
          <Rect x={1.2 * u} y={(p.position.y - 0.35) * u} width={0.7 * u} height={0.7 * u} cornerRadius={0.1 * u} fill="#eab308" />
          <Label cx={2.5} cy={p.position.y} text={p.id} size={0.32} u={u} fill="#e5e7eb" />
        </Group>
      ))}
      <Circle x={4.9 * u} y={4 * u} radius={2.1 * u} {...verticalGradient(1.9, 6.1, u, [0, '#4b5563', 1, '#111827'])} stroke="#000" strokeWidth={0.8} />
      <Circle x={(4.9 + dx) * u} y={(4 + dy) * u} radius={1.4 * u} fillRadialGradientStartPoint={{ x: -0.4 * u, y: -0.4 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={1.5 * u} fillRadialGradientColorStops={[0, '#6b7280', 1, '#0b0f14']} stroke="#000" strokeWidth={0.6} />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        return <Circle key={i} x={(4.9 + dx + Math.cos(a) * 0.9) * u} y={(4 + dy + Math.sin(a) * 0.9) * u} radius={0.12 * u} fill="#9ca3af" opacity={0.5} />;
      })}
    </Group>
  );
};

const Pir: Art = ({ def, u, live }) => (
  <Group listening={false}>
    {def.pins.map((p) => (
      <Lead key={p.id} points={[0, p.position.y, 1.4, p.position.y]} u={u} />
    ))}
    <Rect x={1 * u} y={-1 * u} width={5.4 * u} height={6 * u} cornerRadius={0.3 * u} {...verticalGradient(-1, 5, u, [0, '#15803d', 1, '#14532d'])} stroke="#052e16" strokeWidth={0.8} />
    {def.pins.map((p) => (
      <Group key={p.id}>
        <Rect x={1.15 * u} y={(p.position.y - 0.32) * u} width={0.64 * u} height={0.64 * u} cornerRadius={0.1 * u} fill="#eab308" />
        <Label cx={2.35} cy={p.position.y} text={p.id} size={0.3} u={u} fill="#dcfce7" />
      </Group>
    ))}
    <Circle x={4.3 * u} y={2 * u} radius={1.9 * u} fillRadialGradientStartPoint={{ x: -0.6 * u, y: -0.6 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={2 * u} fillRadialGradientColorStops={[0, '#ffffff', 0.7, '#e5e7eb', 1, '#9ca3af']} stroke="#6b7280" strokeWidth={0.6} />
    {[0.6, 1.2].map((r) => (
      <Circle key={r} x={4.3 * u} y={2 * u} radius={r * u} stroke="#cbd5e1" strokeWidth={0.6} />
    ))}
    {[0, 1, 2, 3].map((i) => {
      const a = (i * Math.PI) / 4;
      return <Line key={i} points={[(4.3 - Math.cos(a) * 1.8) * u, (2 - Math.sin(a) * 1.8) * u, (4.3 + Math.cos(a) * 1.8) * u, (2 + Math.sin(a) * 1.8) * u]} stroke="#d1d5db" strokeWidth={0.5} />;
    })}
    {live?.active ? <Circle x={2.4 * u} y={-0.4 * u} radius={0.2 * u} fill="#ef4444" /> : null}
  </Group>
);

export const EXTRA_ARTS: Readonly<Record<string, Art>> = {
  'semiconductor.zener': Zener,
  'semiconductor.bridge-rectifier': Bridge,
  'semiconductor.timer-555': Timer555,
  'power.regulator-7805': regulator('7805'),
  'power.regulator-lm317': regulator('LM317'),
  'power.transformer': Transformer,
  'electromechanical.relay': Relay,
  'electromechanical.relay-module': RelayModule,
  'display.seven-segment': SevenSegment,
  'semiconductor.led-rgb': RgbLed,
  'display.led-matrix': LedMatrix,
  'passive.slide-potentiometer': SlidePot,
  'sensor.joystick': Joystick,
  'sensor.pir': Pir,
};

export const EXTRA_BOUNDS: Readonly<Record<string, Bounds>> = {
  'semiconductor.zener': [0, -0.6, 6, 1.2],
  'semiconductor.bridge-rectifier': [0, -1, 6, 6],
  'semiconductor.timer-555': [0, -1.3, 8, 8.6],
  'power.regulator-7805': [0, -3.6, 6, 6.6],
  'power.regulator-lm317': [0, -3.6, 6, 6.6],
  'power.transformer': [0, -1, 6, 6],
  'electromechanical.relay': [0, -1, 8, 6],
  'electromechanical.relay-module': [0, -1.2, 8, 6.4],
  'display.seven-segment': [-0.8, 0, 9.6, 10],
  'semiconductor.led-rgb': [0, -2.6, 6, 6.6],
  'display.led-matrix': [0, -1, 17, 17],
  'passive.slide-potentiometer': [0, -1.2, 6, 3.2],
  'sensor.joystick': [0, -1, 7.2, 10],
  'sensor.pir': [0, -1, 6.4, 6],
};
