import { formatEngineering, type ComponentDefinition } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import type { ReactNode } from 'react';
import { Circle, Group, Line, Path, Rect, Text } from 'react-konva';

/**
 * Segunda tanda de piezas realistas: transistores, circuitos integrados, instrumentos,
 * fuentes, lógica y pantallas. Mismas reglas que RealisticArt: los pines quedan exactamente
 * donde los pone el símbolo y el dibujo es original (sin logotipos ni marcas).
 */

export interface ArtProps {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  /** Píxeles por unidad de rejilla. */
  readonly u: number;
}

export type Art = (props: ArtProps) => ReactNode;
export type Bounds = readonly [number, number, number, number];

const LEAD = '#9ca3af';
const PIN_METAL = ['#f8fafc', '#cbd5e1', '#64748b'] as const;
const CHIP_BODY = [0, '#3f3f46', 0.5, '#27272a', 1, '#111113'] as const;

function prop(inst: ComponentInstance, def: ComponentDefinition, key: string): unknown {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

function Lead({ points, u, color = LEAD }: { readonly points: readonly number[]; readonly u: number; readonly color?: string }) {
  return <Line points={points.map((v) => v * u)} stroke={color} strokeWidth={0.22 * u} lineCap="round" lineJoin="round" listening={false} />;
}

/** Rótulo centrado en (cx, cy), en unidades de rejilla. */
function Label({ cx, cy, text, size, u, fill, bold = false, rotation = 0 }: { readonly cx: number; readonly cy: number; readonly text: string; readonly size: number; readonly u: number; readonly fill: string; readonly bold?: boolean; readonly rotation?: number }) {
  const w = Math.max(1, text.length * size * 0.75 + size);
  return (
    <Group x={cx * u} y={cy * u} rotation={rotation} listening={false}>
      <Text x={(-w / 2) * u} y={(-size / 2) * u} width={w * u} align="center" text={text} fontSize={size * u} fontStyle={bold ? 'bold' : 'normal'} fill={fill} />
    </Group>
  );
}

const verticalGradient = (y0: number, y1: number, u: number, stops: readonly (string | number)[]) => ({
  fillLinearGradientStartPoint: { x: 0, y: y0 * u },
  fillLinearGradientEndPoint: { x: 0, y: y1 * u },
  fillLinearGradientColorStops: [...stops],
});

// ───────────────────────── Pasivos y alimentación ─────────────────────────

const Inductor: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 1.4, 0]} u={u} />
    <Lead points={[4.6, 0, 6, 0]} u={u} />
    {/* Núcleo de ferrita con espiras de cobre esmaltado. */}
    <Rect x={1.2 * u} y={-0.45 * u} width={3.6 * u} height={0.9 * u} cornerRadius={0.2 * u} {...verticalGradient(-0.45, 0.45, u, [0, '#57534e', 0.5, '#292524', 1, '#0c0a09'])} />
    {Array.from({ length: 10 }, (_, i) => (
      <Rect
        key={i}
        x={(1.55 + i * 0.3) * u}
        y={-0.72 * u}
        width={0.27 * u}
        height={1.44 * u}
        cornerRadius={0.13 * u}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }}
        fillLinearGradientEndPoint={{ x: 0.27 * u, y: 0 }}
        fillLinearGradientColorStops={[0, '#9a3412', 0.4, '#fdba74', 1, '#7c2d12']}
      />
    ))}
  </Group>
);

/** Caja de banco vertical (generador o fuente) entre los pines (0,0) y (0,6). */
function BenchBox({ u, screen, accent }: { readonly u: number; readonly screen: ReactNode; readonly accent: string }) {
  return (
    <>
      <Lead points={[0, 0, 0, 1]} u={u} color="#dc2626" />
      <Lead points={[0, 5, 0, 6]} u={u} color="#27272a" />
      <Rect x={-1.6 * u} y={1 * u} width={3.2 * u} height={4 * u} cornerRadius={0.3 * u} {...verticalGradient(1, 5, u, [0, '#e5e7eb', 1, '#9ca3af'])} stroke="#4b5563" strokeWidth={0.8} />
      <Rect x={-1.6 * u} y={1 * u} width={3.2 * u} height={0.35 * u} cornerRadius={[0.3 * u, 0.3 * u, 0, 0]} fill={accent} />
      <Rect x={-1.25 * u} y={1.6 * u} width={2.5 * u} height={1.4 * u} cornerRadius={0.12 * u} fill="#0b1f14" stroke="#1f2937" strokeWidth={0.8} />
      {screen}
      <Circle x={-0.55 * u} y={3.9 * u} radius={0.55 * u} fillRadialGradientStartPoint={{ x: -0.2 * u, y: -0.2 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={0.6 * u} fillRadialGradientColorStops={[0, '#52525b', 1, '#09090b']} />
      <Line points={[-0.55 * u, 3.9 * u, -0.55 * u, 3.45 * u]} stroke="#e4e4e7" strokeWidth={0.12 * u} lineCap="round" />
      <Circle x={0.75 * u} y={3.55 * u} radius={0.28 * u} fill="#dc2626" stroke="#7f1d1d" strokeWidth={0.6} />
      <Circle x={0.75 * u} y={4.4 * u} radius={0.28 * u} fill="#27272a" stroke="#000" strokeWidth={0.6} />
    </>
  );
}

const AcSource: Art = ({ u }) => {
  const wave = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    return [(-1.05 + 2.1 * t) * u, (2.3 - 0.45 * Math.sin(t * 4 * Math.PI)) * u];
  }).flat();
  return (
    <Group listening={false}>
      <BenchBox u={u} accent="#0ea5e9" screen={<Line points={wave} stroke="#4ade80" strokeWidth={0.1 * u} lineCap="round" lineJoin="round" />} />
    </Group>
  );
};

const DcCurrentSource: Art = ({ inst, def, u }) => {
  const current = Number(prop(inst, def, 'current'));
  return (
    <Group listening={false}>
      <BenchBox u={u} accent="#f59e0b" screen={<Label cx={0} cy={2.3} text={formatEngineering(current, 'A', 3)} size={0.55} u={u} fill="#fbbf24" bold />} />
    </Group>
  );
};

/** Pica de tierra: placas metálicas cada vez más estrechas bajo el pin (0,0). */
const Ground: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 0, 0.8]} u={u} color="#65a30d" />
    {[
      [1.1, 0.8],
      [0.75, 1.25],
      [0.4, 1.7],
    ].map(([half = 0, y = 0]) => (
      <Rect
        key={y}
        x={-half * u}
        y={y * u}
        width={2 * half * u}
        height={0.3 * u}
        cornerRadius={0.08 * u}
        fillLinearGradientStartPoint={{ x: -half * u, y: 0 }}
        fillLinearGradientEndPoint={{ x: half * u, y: 0 }}
        fillLinearGradientColorStops={[0, '#78350f', 0.4, '#fbbf24', 1, '#92400e']}
      />
    ))}
  </Group>
);

// ───────────────────────── Semiconductores ─────────────────────────

/** Encapsulado TO-92 (cara plana al frente) para los bipolares: B (0,0), C/E en (4,±3). */
function to92(kind: 'NPN' | 'PNP'): Art {
  return function To92({ inst, def, u }) {
    const body = `M ${1.6 * u} ${-1.5 * u} L ${2.9 * u} ${-1.5 * u} A ${1.5 * u} ${1.5 * u} 0 0 1 ${2.9 * u} ${1.5 * u} L ${1.6 * u} ${1.5 * u} Z`;
    return (
      <Group listening={false}>
        <Lead points={[0, 0, 1.6, 0]} u={u} />
        <Lead points={[4, -3, 4, -2.2, 3.5, -1.1]} u={u} />
        <Lead points={[4, 3, 4, 2.2, 3.5, 1.1]} u={u} />
        <Path data={body} fillLinearGradientStartPoint={{ x: 1.6 * u, y: 0 }} fillLinearGradientEndPoint={{ x: 4.4 * u, y: 0 }} fillLinearGradientColorStops={[0, '#3f3f46', 0.35, '#27272a', 1, '#09090b']} stroke="#000" strokeWidth={0.6} />
        <Rect x={1.75 * u} y={-1.3 * u} width={0.2 * u} height={2.6 * u} fill="rgba(255,255,255,0.18)" />
        <Label cx={2.55} cy={-0.45} text={kind} size={0.5} u={u} fill="#e4e4e7" bold />
        <Label cx={2.55} cy={0.35} text={String(prop(inst, def, 'model'))} size={0.38} u={u} fill="#a1a1aa" />
      </Group>
    );
  };
}

/** Encapsulado TO-220 con aleta metálica para los MOSFET: G (0,0), D/S en (4,±3). */
function to220(kind: 'N' | 'P'): Art {
  return function To220({ inst, def, u }) {
    return (
      <Group listening={false}>
        <Lead points={[0, 0, 1.4, 0]} u={u} />
        <Lead points={[4, -3, 4, -2.1, 3.4, -2.1]} u={u} />
        <Lead points={[4, 3, 4, 1.2, 3.4, 1.2]} u={u} />
        {/* Aleta de disipación con taladro. */}
        <Rect x={1.3 * u} y={-2.7 * u} width={2.2 * u} height={1.3 * u} cornerRadius={0.1 * u} {...verticalGradient(-2.7, -1.4, u, PIN_METAL.flatMap((c, i) => [i / 2, c]))} stroke="#64748b" strokeWidth={0.6} />
        <Circle x={2.4 * u} y={-2.05 * u} radius={0.32 * u} fill="#334155" />
        <Rect x={1.4 * u} y={-1.5 * u} width={2 * u} height={3.3 * u} cornerRadius={0.12 * u} {...verticalGradient(-1.5, 1.8, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
        <Label cx={2.4} cy={-0.5} text={`${kind}-MOS`} size={0.42} u={u} fill="#e4e4e7" bold />
        <Label cx={2.4} cy={0.3} text={String(prop(inst, def, 'model'))} size={0.36} u={u} fill="#a1a1aa" />
      </Group>
    );
  };
}

// ───────────────────────── Circuitos integrados ─────────────────────────

interface ChipSpec {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
  readonly part?: string;
  /** Patillas reales: desde el pin hasta el borde del encapsulado. */
  readonly leads: readonly (readonly number[])[];
}

/** Encapsulado DIP negro con muesca, patas plateadas en los bordes largos y serigrafía. */
function Chip({ spec, u }: { readonly spec: ChipSpec; readonly u: number }) {
  const { x, y, w, h, label, part, leads } = spec;
  const legs = Math.max(2, Math.round(w / 1));
  const step = w / legs;
  const legW = Math.min(0.45, step * 0.5);
  return (
    <Group listening={false}>
      {leads.map((pts) => (
        <Lead key={pts.join(',')} points={pts} u={u} />
      ))}
      {Array.from({ length: legs }, (_, i) => x + step * (i + 0.5)).flatMap((cx) =>
        [y - 0.3, y + h].map((ly) => <Rect key={`${cx}:${ly}`} x={(cx - legW / 2) * u} y={ly * u} width={legW * u} height={0.3 * u} {...verticalGradient(ly, ly + 0.3, u, PIN_METAL.flatMap((c, i) => [i / 2, c]))} />),
      )}
      <Rect x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={0.12 * u} {...verticalGradient(y, y + h, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
      <Path data={`M ${x * u} ${(y + h / 2 - 0.35) * u} A ${0.35 * u} ${0.35 * u} 0 0 1 ${x * u} ${(y + h / 2 + 0.35) * u} Z`} fill="#09090b" />
      <Circle x={(x + 0.45) * u} y={(y + h - 0.45) * u} radius={0.14 * u} fill="#52525b" />
      <Label cx={x + w / 2} cy={y + h / 2 - (part ? 0.3 : 0)} text={label} size={Math.min(0.7, h / 4)} u={u} fill="#e4e4e7" bold />
      {part ? <Label cx={x + w / 2} cy={y + h / 2 + 0.45} text={part} size={0.38} u={u} fill="#a1a1aa" /> : null}
    </Group>
  );
}

const chipArt = (spec: ChipSpec): Art =>
  function ChipArt({ u }) {
    return <Chip spec={spec} u={u} />;
  };

const gate = (label: string, part: string): Art => chipArt({ x: 1, y: -0.6, w: 4, h: 3.2, label, part, leads: [[0, 0, 1, 0], [0, 2, 1, 2], [6, 1, 5, 1]] });

const flipFlop = (label: string, part: string, left: readonly number[]): Art =>
  chipArt({
    x: 1,
    y: -1,
    w: 6,
    h: 6,
    label,
    part,
    leads: [...left.map((py) => [0, py, 1, py]), [8, 0, 7, 0], [8, 4, 7, 4], [4, -2, 4, -1.3], [4, 6, 4, 5.3]],
  });

const OpAmp: Art = ({ u }) => (
  <Group listening={false}>
    <Chip spec={{ x: 1, y: -2, w: 5, h: 4, label: 'OP-AMP', leads: [[0, -1, 1, -1], [0, 1, 1, 1], [7, 0, 6, 0], [3, -3, 3, -2.3], [3, 3, 3, 2.3]] }} u={u} />
    <Label cx={1.55} cy={-1} text="−" size={0.6} u={u} fill="#e4e4e7" bold />
    <Label cx={1.55} cy={1} text="+" size={0.6} u={u} fill="#e4e4e7" bold />
  </Group>
);

/** Módulo de sensor I2C: placa morada, tira de pines dorados y chip SOIC. */
const Lm75: Art = ({ def, u }) => (
  <Group listening={false}>
    {def.pins.map((p) => (
      <Lead key={p.id} points={[0, p.position.y, 1.6, p.position.y]} u={u} />
    ))}
    <Rect x={1 * u} y={-1 * u} width={6 * u} height={8 * u} cornerRadius={0.4 * u} {...verticalGradient(-1, 7, u, [0, '#7e22ce', 1, '#581c87'])} stroke="#3b0764" strokeWidth={0.8} />
    <Circle x={6.2 * u} y={-0.2 * u} radius={0.35 * u} fill="#f5f5f4" stroke="#d6d3d1" strokeWidth={0.8} />
    <Circle x={6.2 * u} y={6.2 * u} radius={0.35 * u} fill="#f5f5f4" stroke="#d6d3d1" strokeWidth={0.8} />
    {def.pins.map((p) => (
      <Group key={p.id}>
        <Rect x={1.25 * u} y={(p.position.y - 0.35) * u} width={0.7 * u} height={0.7 * u} cornerRadius={0.1 * u} fill="#eab308" stroke="#a16207" strokeWidth={0.6} />
        <Circle x={1.6 * u} y={p.position.y * u} radius={0.16 * u} fill="#422006" />
        <Label cx={2.8} cy={p.position.y} text={p.label} size={0.45} u={u} fill="#f3e8ff" />
      </Group>
    ))}
    <Chip spec={{ x: 4.1, y: 2.1, w: 2, h: 1.8, label: 'LM75', leads: [] }} u={u} />
  </Group>
);

// ───────────────────────── Instrumentos ─────────────────────────

/** Polímetro amarillo con pantalla, selector y bornes; puntas roja (+) y negra (−). */
function meter(unit: 'V' | 'A'): Art {
  return function Meter({ u }) {
    return (
      <Group listening={false}>
        <Lead points={[0, 0, 1.75, 0]} u={u} color="#dc2626" />
        <Lead points={[6, 0, 4.25, 0]} u={u} color="#27272a" />
        <Rect x={1.2 * u} y={-2.4 * u} width={3.6 * u} height={4 * u} cornerRadius={0.45 * u} {...verticalGradient(-2.4, 1.6, u, [0, '#facc15', 1, '#ca8a04'])} stroke="#854d0e" strokeWidth={0.8} />
        <Rect x={1.5 * u} y={-2.1 * u} width={3 * u} height={3.4 * u} cornerRadius={0.25 * u} fill="#27272a" />
        <Rect x={1.75 * u} y={-1.85 * u} width={2.5 * u} height={1.05 * u} cornerRadius={0.1 * u} fill="#a3b18a" stroke="#3f3f46" strokeWidth={0.6} />
        <Label cx={3} cy={-1.32} text={unit === 'V' ? '0.00 V' : '0.00 A'} size={0.5} u={u} fill="#1c1917" bold />
        <Circle x={3 * u} y={-0.15 * u} radius={0.5 * u} fillRadialGradientStartPoint={{ x: -0.15 * u, y: -0.15 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={0.55 * u} fillRadialGradientColorStops={[0, '#71717a', 1, '#18181b']} />
        <Line points={[3 * u, -0.15 * u, 3 * u, -0.6 * u]} stroke="#fafafa" strokeWidth={0.1 * u} lineCap="round" />
        <Circle x={1.75 * u} y={0} radius={0.22 * u} fill="#dc2626" stroke="#450a0a" strokeWidth={0.6} />
        <Circle x={4.25 * u} y={0} radius={0.22 * u} fill="#18181b" stroke="#000" strokeWidth={0.6} />
        <Label cx={3} cy={0.8} text={unit} size={0.5} u={u} fill="#fde047" bold />
      </Group>
    );
  };
}

const Oscilloscope: Art = ({ u }) => {
  const trace = (amp: number, y0: number, cycles: number) =>
    Array.from({ length: 31 }, (_, i) => {
      const t = i / 30;
      return [(3.4 + 4 * t) * u, (y0 - amp * Math.sin(t * cycles * 2 * Math.PI)) * u];
    }).flat();
  return (
    <Group listening={false}>
      {[0, 2, 4].map((y) => (
        <Lead key={y} points={[0, y, 1.6, y]} u={u} />
      ))}
      <Rect x={1 * u} y={-1 * u} width={7 * u} height={6 * u} cornerRadius={0.35 * u} {...verticalGradient(-1, 5, u, [0, '#cbd5e1', 1, '#64748b'])} stroke="#334155" strokeWidth={0.8} />
      <Rect x={3.2 * u} y={-0.6 * u} width={4.4 * u} height={3.4 * u} cornerRadius={0.15 * u} fill="#020617" stroke="#1e293b" strokeWidth={0.8} />
      {[1, 2, 3].map((i) => (
        <Line key={`v${i}`} points={[(3.2 + 1.1 * i) * u, -0.6 * u, (3.2 + 1.1 * i) * u, 2.8 * u]} stroke="#1e3a5f" strokeWidth={0.5} />
      ))}
      {[1, 2].map((i) => (
        <Line key={`h${i}`} points={[3.2 * u, (-0.6 + 1.133 * i) * u, 7.6 * u, (-0.6 + 1.133 * i) * u]} stroke="#1e3a5f" strokeWidth={0.5} />
      ))}
      <Line points={trace(0.6, 0.55, 2)} stroke="#facc15" strokeWidth={0.1 * u} lineJoin="round" />
      <Line points={trace(0.4, 1.9, 1)} stroke="#22d3ee" strokeWidth={0.1 * u} lineJoin="round" />
      {(
        [
          [0, '#facc15'],
          [2, '#22d3ee'],
          [4, '#1f2937'],
        ] as const
      ).map(([y, color]) => (
        <Group key={y}>
          <Circle x={1.9 * u} y={y * u} radius={0.45 * u} fill="#e2e8f0" stroke="#475569" strokeWidth={0.8} />
          <Circle x={1.9 * u} y={y * u} radius={0.2 * u} fill={color} />
        </Group>
      ))}
      {[4, 5.4, 6.8].map((x) => (
        <Circle key={x} x={x * u} y={3.9 * u} radius={0.35 * u} fill="#1f2937" stroke="#000" strokeWidth={0.6} />
      ))}
    </Group>
  );
};

// ───────────────────────── Lógica y pantallas ─────────────────────────

/** Interruptor deslizante sobre una placa, con la posición según el valor (0/1). */
const LogicInput: Art = ({ inst, def, u }) => {
  const on = Number(prop(inst, def, 'value')) === 1;
  return (
    <Group listening={false}>
      <Lead points={[4, 0, 2.9, 0]} u={u} />
      <Rect x={0 * u} y={-1 * u} width={3 * u} height={2 * u} cornerRadius={0.25 * u} {...verticalGradient(-1, 1, u, [0, '#1d4ed8', 1, '#1e3a8a'])} stroke="#172554" strokeWidth={0.8} />
      <Rect x={0.35 * u} y={-0.35 * u} width={1.9 * u} height={0.7 * u} cornerRadius={0.12 * u} fill="#0f172a" />
      <Rect x={(on ? 1.35 : 0.4) * u} y={-0.55 * u} width={0.85 * u} height={1.1 * u} cornerRadius={0.12 * u} fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.6} />
      <Circle x={2.65 * u} y={-0.6 * u} radius={0.2 * u} fill={on ? '#ef4444' : '#450a0a'} />
      <Label cx={2.65} cy={0.55} text={on ? '1' : '0'} size={0.45} u={u} fill="#e0e7ff" bold />
    </Group>
  );
};

/** Oscilador de cristal en lata metálica, con su frecuencia grabada. */
const Clock: Art = ({ inst, def, u }) => (
  <Group listening={false}>
    <Lead points={[5, 0, 3.9, 0]} u={u} />
    <Rect x={0 * u} y={-1 * u} width={4 * u} height={2 * u} cornerRadius={0.35 * u} {...verticalGradient(-1, 1, u, [0, '#f1f5f9', 0.45, '#cbd5e1', 1, '#64748b'])} stroke="#475569" strokeWidth={0.8} />
    <Circle x={0.4 * u} y={-0.6 * u} radius={0.12 * u} fill="#334155" />
    <Label cx={2} cy={-0.25} text={formatEngineering(Number(prop(inst, def, 'frequency')), 'Hz', 3)} size={0.5} u={u} fill="#1e293b" bold />
    <Label cx={2} cy={0.45} text="CLK" size={0.38} u={u} fill="#475569" />
  </Group>
);

/** Sonda: LED verde en un portaLED negro; brilla con el «1» (luz del lienzo). */
const LogicProbe: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 1.1, 0]} u={u} />
    <Circle x={2 * u} y={0} radius={1 * u} {...verticalGradient(-1, 1, u, [0, '#3f3f46', 1, '#09090b'])} stroke="#000" strokeWidth={0.6} />
    <Circle x={2 * u} y={0} radius={0.62 * u} fillRadialGradientStartPoint={{ x: -0.2 * u, y: -0.2 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={0.65 * u} fillRadialGradientColorStops={[0, '#86efac', 0.5, '#15803d', 1, '#14532d']} />
    <Circle x={1.8 * u} y={-0.22 * u} radius={0.14 * u} fill="rgba(255,255,255,0.7)" />
  </Group>
);

/** Segmentos de un dígito de 7 segmentos (a…g) con origen en la esquina superior izquierda. */
const SEGMENTS: readonly (readonly [number, number, number, number])[] = [
  [0.35, 0, 1.7, 0.32], // a
  [2.05, 0.3, 0.32, 1.7], // b
  [2.05, 2.3, 0.32, 1.7], // c
  [0.35, 4, 1.7, 0.32], // d
  [0, 2.3, 0.32, 1.7], // e
  [0, 0.3, 0.32, 1.7], // f
  [0.35, 2, 1.7, 0.32], // g
];

/** Visualizador de 7 segmentos rojo (apagado hasta que se simula) con pines dorados. */
const HexDisplay: Art = ({ def, u }) => (
  <Group listening={false}>
    {def.pins.map((p) => (
      <Lead key={p.id} points={[0, p.position.y, 1, p.position.y]} u={u} />
    ))}
    <Rect x={1 * u} y={-1 * u} width={5 * u} height={8 * u} cornerRadius={0.2 * u} {...verticalGradient(-1, 7, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
    <Group x={2.25 * u} y={0.4 * u} skewX={-0.12}>
      {SEGMENTS.map(([x, y, w, h], i) => (
        <Rect key={i} x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={0.15 * u} fill="#4c0519" stroke="#881337" strokeWidth={0.4} />
      ))}
    </Group>
    <Circle x={5.2 * u} y={5.4 * u} radius={0.2 * u} fill="#4c0519" stroke="#881337" strokeWidth={0.4} />
    {def.pins.map((p) => (
      <Label key={p.id} cx={1.45} cy={p.position.y} text={p.id.slice(1)} size={0.4} u={u} fill="#a1a1aa" />
    ))}
  </Group>
);

export const MORE_ARTS: Readonly<Record<string, Art>> = {
  'passive.inductor': Inductor,
  'power.ac-voltage': AcSource,
  'power.dc-current': DcCurrentSource,
  'power.ground': Ground,
  'semiconductor.npn': to92('NPN'),
  'semiconductor.pnp': to92('PNP'),
  'semiconductor.nmos': to220('N'),
  'semiconductor.pmos': to220('P'),
  'analog.opamp': OpAmp,
  'sensor.lm75': Lm75,
  'instrument.voltmeter': meter('V'),
  'instrument.ammeter': meter('A'),
  'instrument.oscilloscope': Oscilloscope,
  'logic.and': gate('AND', '74HC08'),
  'logic.or': gate('OR', '74HC32'),
  'logic.nand': gate('NAND', '74HC00'),
  'logic.nor': gate('NOR', '74HC02'),
  'logic.xor': gate('XOR', '74HC86'),
  'logic.xnor': gate('XNOR', '74HC266'),
  'logic.not': chipArt({ x: 1.4, y: -1, w: 3.2, h: 2, label: 'NOT', part: '74HC04', leads: [[0, 0, 1.4, 0], [6, 0, 4.6, 0]] }),
  'logic.d-flipflop': flipFlop('D', '74HC74', [0, 4]),
  'logic.t-flipflop': flipFlop('T', 'FF-T', [0, 4]),
  'logic.jk-flipflop': flipFlop('JK', '74HC109', [0, 2, 4]),
  'logic.sr-latch': chipArt({ x: 1, y: -1, w: 6, h: 6, label: 'SR', part: '74HC279', leads: [[0, 0, 1, 0], [0, 4, 1, 4], [8, 0, 7, 0], [8, 4, 7, 4]] }),
  'logic.counter-4bit': chipArt({
    x: 1,
    y: -1,
    w: 8,
    h: 10,
    label: 'CTR4',
    part: '74HC161',
    leads: [...[0, 2, 4].map((y) => [0, y, 1, y]), ...[0, 2, 4, 6, 8].map((y) => [10, y, 9, y])],
  }),
  'logic.input': LogicInput,
  'logic.clock': Clock,
  'logic.probe': LogicProbe,
  'logic.hex-display': HexDisplay,
};

export const MORE_BOUNDS: Readonly<Record<string, Bounds>> = {
  'passive.inductor': [0, -0.8, 6, 1.6],
  'power.ac-voltage': [-1.6, 0, 3.2, 6],
  'power.dc-current': [-1.6, 0, 3.2, 6],
  'power.ground': [-1.1, 0, 2.2, 2],
  'semiconductor.npn': [0, -3, 4.4, 6],
  'semiconductor.pnp': [0, -3, 4.4, 6],
  'semiconductor.nmos': [0, -3, 4.2, 6],
  'semiconductor.pmos': [0, -3, 4.2, 6],
  'analog.opamp': [0, -3, 7, 6],
  'sensor.lm75': [0, -1, 7, 8],
  'instrument.voltmeter': [0, -2.4, 6, 4],
  'instrument.ammeter': [0, -2.4, 6, 4],
  'instrument.oscilloscope': [0, -1, 8, 6],
  'logic.and': [0, -0.9, 6, 3.8],
  'logic.or': [0, -0.9, 6, 3.8],
  'logic.nand': [0, -0.9, 6, 3.8],
  'logic.nor': [0, -0.9, 6, 3.8],
  'logic.xor': [0, -0.9, 6, 3.8],
  'logic.xnor': [0, -0.9, 6, 3.8],
  'logic.not': [0, -1.3, 6, 2.6],
  'logic.d-flipflop': [0, -2, 8, 8],
  'logic.t-flipflop': [0, -2, 8, 8],
  'logic.jk-flipflop': [0, -2, 8, 8],
  'logic.sr-latch': [0, -1.3, 8, 6.6],
  'logic.counter-4bit': [0, -1.3, 10, 10.6],
  'logic.input': [0, -1, 4, 2],
  'logic.clock': [0, -1, 5, 2],
  'logic.probe': [0, -1, 3, 2],
  'logic.hex-display': [0, -1, 6, 8],
};
