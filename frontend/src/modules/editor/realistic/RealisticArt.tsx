import type { ComponentDefinition, PinDef } from '@elab/component-sdk';
import { BOARD_LEDS } from '@elab/catalog';
import type { ComponentInstance } from '@elab/schema';
import type { ReactNode } from 'react';
import { Circle, Ellipse, Group, Line, Path, Rect, Text } from 'react-konva';
import { resistorBands } from './color-code';
import type { ArtLive } from './art-kit';
import { BOARD_ARTS, BOARD_BOUNDS } from './BoardArt';
import { BREADBOARD_BOUNDS, Breadboard } from './BreadboardArt';
import { INSTALLATION_ARTS, INSTALLATION_BOUNDS } from './InstallationArt';
import { MORE_ARTS, MORE_BOUNDS } from './MoreArt';
import { POWER_ARTS, POWER_BOUNDS } from './PowerArt';
import { RADIO_ARTS, RADIO_BOUNDS } from './RadioArt';
import { INSTRUMENT_ARTS, INSTRUMENT_BOUNDS } from './InstrumentArt';

/**
 * Piezas con aspecto real, dibujadas con primitivas de Konva (no hay imágenes ni estilos:
 * todo es <canvas>). Cada dibujo ocupa la misma caja y deja los pines exactamente donde los
 * pone el símbolo esquemático, así que cambiar de vista no altera conexiones ni netlist.
 * Arte original: no reproduce gráficos ni logotipos de ningún fabricante ni programa.
 */

interface ArtProps {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  /** Píxeles por unidad de rejilla. */
  readonly u: number;
  /** Estado de la simulación que la pieza dibuja (luz de segmentos, relé activado…). */
  readonly live?: ArtLive | undefined;
}

type Art = (props: ArtProps) => ReactNode;

const LEAD = '#9ca3af';

/** Valor numérico de una propiedad, o su valor por defecto. */
function prop(inst: ComponentInstance, def: ComponentDefinition, key: string): unknown {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

function Lead({ points, u }: { readonly points: readonly number[]; readonly u: number }) {
  return <Line points={points.map((v) => v * u)} stroke={LEAD} strokeWidth={0.22 * u} lineCap="round" lineJoin="round" listening={false} />;
}

/** Patillas horizontales desde los pines (0,0) y (6,0) hasta el cuerpo. */
function AxialLeads({ u, from, to }: { readonly u: number; readonly from: number; readonly to: number }) {
  return (
    <>
      <Lead points={[0, 0, from, 0]} u={u} />
      <Lead points={[to, 0, 6, 0]} u={u} />
    </>
  );
}

/**
 * Patillas de un componente polarizado con el pin + en (0,0) y el − en (6,0). Como en las
 * piezas reales, la del positivo (ánodo) es más larga: el cuerpo se desplaza hacia el −.
 * Debajo de cada patilla va una marca «+» / «−» para leer la polaridad de un vistazo.
 */
function PolarLeads({ u, plusTo, minusFrom, markY = 0.85 }: { readonly u: number; readonly plusTo: number; readonly minusFrom: number; readonly markY?: number }) {
  return (
    <>
      <AxialLeads u={u} from={plusTo} to={minusFrom} />
      <PolarityMark u={u} x={Math.min(1.1, plusTo / 2)} y={markY} sign="+" />
      <PolarityMark u={u} x={(minusFrom + 6) / 2} y={markY} sign="-" />
    </>
  );
}

/** Insignia redonda con el signo de la patilla: roja para +, gris oscuro para −. */
function PolarityMark({ u, x, y, sign }: { readonly u: number; readonly x: number; readonly y: number; readonly sign: '+' | '-' }) {
  const plus = sign === '+';
  const r = 0.42 * u;
  const arm = 0.24 * u;
  const common = { stroke: '#ffffff', strokeWidth: 0.11 * u, lineCap: 'round', listening: false } as const;
  // Los signos se dibujan con líneas (no con texto) para que no se inviertan al voltear la pieza.
  return (
    <Group x={x * u} y={y * u} listening={false}>
      <Circle radius={r} fill={plus ? '#dc2626' : '#475569'} stroke={plus ? '#7f1d1d' : '#cbd5e1'} strokeWidth={0.6} />
      <Line points={[-arm, 0, arm, 0]} {...common} />
      {plus ? <Line points={[0, -arm, 0, arm]} {...common} /> : null}
    </Group>
  );
}

const Resistor: Art = ({ inst, def, u }) => {
  const bands = resistorBands(Number(prop(inst, def, 'resistance')));
  const band = (x: number, color: string, key: string) => <Rect key={key} x={x * u} y={-0.62 * u} width={0.3 * u} height={1.24 * u} fill={color} listening={false} />;
  return (
    <Group listening={false}>
      <AxialLeads u={u} from={1.4} to={4.6} />
      <Rect
        x={1.3 * u}
        y={-0.7 * u}
        width={3.4 * u}
        height={1.4 * u}
        cornerRadius={0.7 * u}
        fillLinearGradientStartPoint={{ x: 0, y: 0 }}
        fillLinearGradientEndPoint={{ x: 0, y: 1.4 * u }}
        fillLinearGradientColorStops={[0, '#f3dfb5', 0.45, '#e2c48c', 1, '#b8955a']}
        stroke="#8a6d3b"
        strokeWidth={0.5}
      />
      {band(1.9, bands.first, 'a')}
      {band(2.45, bands.second, 'b')}
      {band(3.0, bands.multiplier, 'c')}
      {band(3.9, bands.tolerance, 'd')}
      <Rect x={1.5 * u} y={-0.5 * u} width={3 * u} height={0.25 * u} cornerRadius={0.12 * u} fill="rgba(255,255,255,0.35)" />
    </Group>
  );
};

const LED_COLORS: Readonly<Record<string, readonly [string, string, string]>> = {
  rojo: ['#fecaca', '#ef4444', '#991b1b'],
  verde: ['#bbf7d0', '#22c55e', '#166534'],
  amarillo: ['#fef9c3', '#facc15', '#a16207'],
  azul: ['#bfdbfe', '#3b82f6', '#1e3a8a'],
  blanco: ['#ffffff', '#f1f5f9', '#94a3b8'],
};

const Led: Art = ({ inst, def, u }) => {
  const [light, mid, dark] = LED_COLORS[String(prop(inst, def, 'color'))] ?? LED_COLORS['rojo'] ?? ['#fff', '#f00', '#800'];
  // Cúpula desplazada hacia el cátodo: la patilla del ánodo (+) queda bastante más larga.
  const cx = 3.7;
  const w = 1.8 * u;
  const x = cx * u - w / 2;
  const ax = cx - 0.5;
  const kx = cx + 0.5;
  // Cúpula de 5 mm vista de perfil: semicírculo arriba, cuerpo recto y aro en la base.
  const dome = `M ${x} ${-0.2 * u} L ${x} ${-1.6 * u} A ${w / 2} ${w / 2} 0 0 1 ${x + w} ${-1.6 * u} L ${x + w} ${-0.2 * u} Z`;
  return (
    <Group listening={false}>
      {/* Ánodo largo con el codo típico del LED de 5 mm; cátodo corto y recto. */}
      <Lead points={[0, 0, 1.7, 0, 2.05, -0.45, 2.4, 0, ax, 0, ax, 0.2]} u={u} />
      <Lead points={[6, 0, kx, 0, kx, 0.2]} u={u} />
      <PolarityMark u={u} x={1} y={0.85} sign="+" />
      <PolarityMark u={u} x={5.2} y={0.85} sign="-" />
      <Path
        data={dome}
        fillLinearGradientStartPoint={{ x: x, y: 0 }}
        fillLinearGradientEndPoint={{ x: x + w, y: 0 }}
        fillLinearGradientColorStops={[0, mid, 0.35, light, 0.7, mid, 1, dark]}
        opacity={0.95}
        stroke={dark}
        strokeWidth={0.6}
      />
      {/* Aro de la base, redondeado del lado del ánodo y con el lado plano del cátodo a la derecha. */}
      <Rect x={x - 0.15 * u} y={-0.25 * u} width={w + 0.15 * u} height={0.45 * u} cornerRadius={[0.15 * u, 0, 0, 0.15 * u]} fill={mid} stroke={dark} strokeWidth={0.6} />
      <Line points={[x + w, -0.3 * u, x + w, 0.25 * u]} stroke={dark} strokeWidth={0.12 * u} lineCap="round" />
      {/* Yunque (cátodo, grande) y poste (ánodo, fino) internos. */}
      <Line points={[(cx + 0.35) * u, -0.3 * u, (cx + 0.35) * u, -1.1 * u, (cx - 0.05) * u, -1.25 * u, (cx - 0.05) * u, -0.9 * u]} stroke={dark} strokeWidth={0.8} opacity={0.6} closed fill={dark} />
      <Line points={[(cx - 0.35) * u, -0.3 * u, (cx - 0.35) * u, -1.0 * u]} stroke={dark} strokeWidth={0.8} opacity={0.6} />
      <Ellipse x={(cx - 0.4) * u} y={-1.7 * u} radiusX={0.22 * u} radiusY={0.4 * u} fill="rgba(255,255,255,0.7)" />
    </Group>
  );
};

/** Diodo: franja en el cátodo (−) y patilla del ánodo (+) más larga. */
const Diode: Art = ({ u }) => (
  <Group listening={false}>
    <PolarLeads u={u} plusTo={2.6} minusFrom={4.6} />
    <Rect
      x={2.5 * u}
      y={-0.55 * u}
      width={2.2 * u}
      height={1.1 * u}
      cornerRadius={0.2 * u}
      fillLinearGradientStartPoint={{ x: 0, y: -0.55 * u }}
      fillLinearGradientEndPoint={{ x: 0, y: 0.55 * u }}
      fillLinearGradientColorStops={[0, '#52525b', 0.4, '#27272a', 1, '#09090b']}
    />
    <Rect x={4.1 * u} y={-0.55 * u} width={0.3 * u} height={1.1 * u} fill="#d4d4d8" />
  </Group>
);

const Capacitor: Art = ({ u }) => (
  <Group listening={false}>
    <AxialLeads u={u} from={2.2} to={3.8} />
    <Ellipse
      x={3 * u}
      y={-0.4 * u}
      radiusX={1.25 * u}
      radiusY={1.15 * u}
      fillRadialGradientStartPoint={{ x: -0.4 * u, y: -0.4 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={1.4 * u}
      fillRadialGradientColorStops={[0, '#fbbf24', 1, '#b45309']}
      stroke="#92400e"
      strokeWidth={0.6}
    />
    <Text x={2 * u} y={-0.75 * u} width={2 * u} align="center" text="104" fontSize={0.7 * u} fill="#451a03" />
  </Group>
);

/** Electrolítico: franja del − y patilla del + más larga, como en las piezas reales. */
const Electrolytic: Art = ({ u }) => (
  <Group listening={false}>
    <PolarLeads u={u} plusTo={2.1} minusFrom={4.9} />
    <Rect
      x={2 * u}
      y={-1.1 * u}
      width={3 * u}
      height={2.2 * u}
      cornerRadius={0.35 * u}
      fillLinearGradientStartPoint={{ x: 0, y: -1.1 * u }}
      fillLinearGradientEndPoint={{ x: 0, y: 1.1 * u }}
      fillLinearGradientColorStops={[0, '#3b4a8c', 0.35, '#1e2a6b', 1, '#0f1640']}
    />
    {/* Franja del negativo junto al pin −. */}
    <Rect x={4.25 * u} y={-1.1 * u} width={0.6 * u} height={2.2 * u} fill="#cbd5e1" />
    <Text x={4.25 * u} y={-0.95 * u} width={0.6 * u} align="center" text={'–\n–\n–'} fontSize={0.6 * u} lineHeight={1.1} fill="#1e2a6b" />
    <Rect x={2 * u} y={-1.1 * u} width={0.25 * u} height={2.2 * u} fill="#94a3b8" />
    <Rect x={2.4 * u} y={-0.95 * u} width={1.8 * u} height={0.3 * u} cornerRadius={0.15 * u} fill="rgba(255,255,255,0.25)" />
  </Group>
);

const Pushbutton: Art = ({ u }) => (
  <Group listening={false}>
    <AxialLeads u={u} from={1.7} to={4.3} />
    <Rect x={1.5 * u} y={-1.5 * u} width={3 * u} height={3 * u} cornerRadius={0.2 * u} fill="#3f3f46" stroke="#18181b" strokeWidth={0.6} />
    <Rect x={1.75 * u} y={-1.25 * u} width={2.5 * u} height={2.5 * u} cornerRadius={0.15 * u} fill="#d4d4d8" />
    {[
      [1.95, -1.05],
      [4.05, -1.05],
      [1.95, 1.05],
      [4.05, 1.05],
    ].map(([cx = 0, cy = 0]) => (
      <Circle key={`${cx}:${cy}`} x={cx * u} y={cy * u} radius={0.14 * u} fill="#52525b" />
    ))}
    <Circle
      x={3 * u}
      y={0}
      radius={0.85 * u}
      fillRadialGradientStartPoint={{ x: -0.3 * u, y: -0.3 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={0.95 * u}
      fillRadialGradientColorStops={[0, '#60a5fa', 1, '#1d4ed8']}
      stroke="#1e3a8a"
      strokeWidth={0.6}
    />
  </Group>
);

const SlideSwitch: Art = ({ inst, def, u }) => {
  const closed = prop(inst, def, 'closed') === true;
  return (
    <Group listening={false}>
      <AxialLeads u={u} from={1.5} to={4.5} />
      <Rect x={1.3 * u} y={-0.9 * u} width={3.4 * u} height={1.8 * u} cornerRadius={0.2 * u} fill="#475569" stroke="#1e293b" strokeWidth={0.6} />
      <Rect x={1.7 * u} y={-0.45 * u} width={2.6 * u} height={0.9 * u} cornerRadius={0.15 * u} fill="#0f172a" />
      <Rect x={(closed ? 3.05 : 1.75) * u} y={-0.65 * u} width={1.2 * u} height={1.3 * u} cornerRadius={0.15 * u} fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.6} />
      <Text x={1.3 * u} y={1.05 * u} width={3.4 * u} align="center" text={closed ? 'ON' : 'OFF'} fontSize={0.65 * u} fontStyle="bold" fill={closed ? '#16a34a' : '#64748b'} />
    </Group>
  );
};

/** Zumbador: el + va serigrafiado en la carcasa y su patilla es la larga. */
const Buzzer: Art = ({ u }) => (
  <Group listening={false}>
    <PolarLeads u={u} plusTo={2} minusFrom={5} />
    <Circle
      x={3.5 * u}
      y={0}
      radius={1.7 * u}
      fillRadialGradientStartPoint={{ x: -0.6 * u, y: -0.6 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={1.8 * u}
      fillRadialGradientColorStops={[0, '#52525b', 0.6, '#18181b', 1, '#09090b']}
    />
    <Circle x={3.5 * u} y={0} radius={0.75 * u} stroke="#3f3f46" strokeWidth={1.5} />
    <Circle x={3.5 * u} y={0} radius={0.3 * u} fill="#000" stroke="#52525b" strokeWidth={1} />
    <Text x={2.1 * u} y={-1.45 * u} text="+" fontSize={0.9 * u} fontStyle="bold" fill="#e4e4e7" />
  </Group>
);

const Potentiometer: Art = ({ u }) => (
  <Group listening={false}>
    <AxialLeads u={u} from={1.6} to={4.4} />
    <Lead points={[3, -2, 3, -1.4]} u={u} />
    <Rect x={1.5 * u} y={-1.4 * u} width={3 * u} height={2.8 * u} cornerRadius={0.25 * u} fill="#1d4ed8" stroke="#1e3a8a" strokeWidth={0.6} />
    <Circle
      x={3 * u}
      y={0}
      radius={1 * u}
      fillRadialGradientStartPoint={{ x: -0.3 * u, y: -0.3 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={1.1 * u}
      fillRadialGradientColorStops={[0, '#ffffff', 1, '#cbd5e1']}
      stroke="#64748b"
      strokeWidth={0.6}
    />
    <Line points={[2.45 * u, 0.55 * u, 3.55 * u, -0.55 * u]} stroke="#475569" strokeWidth={0.25 * u} lineCap="round" />
  </Group>
);

const Ldr: Art = ({ u }) => (
  <Group listening={false}>
    <AxialLeads u={u} from={1.7} to={4.3} />
    <Circle x={3 * u} y={0} radius={1.35 * u} fill="#fde68a" stroke="#a16207" strokeWidth={0.8} />
    <Line
      points={[2.2, -0.75, 3.8, -0.75, 3.8, -0.25, 2.2, -0.25, 2.2, 0.25, 3.8, 0.25, 3.8, 0.75, 2.2, 0.75].map((v) => v * u)}
      stroke="#c2410c"
      strokeWidth={0.18 * u}
      lineJoin="round"
    />
  </Group>
);

const Ntc: Art = ({ u }) => (
  <Group listening={false}>
    <AxialLeads u={u} from={2.4} to={3.6} />
    <Ellipse
      x={3 * u}
      y={0}
      radiusX={0.9 * u}
      radiusY={0.75 * u}
      fillRadialGradientStartPoint={{ x: -0.3 * u, y: -0.3 * u }}
      fillRadialGradientEndPoint={{ x: 0, y: 0 }}
      fillRadialGradientStartRadius={0}
      fillRadialGradientEndRadius={0.9 * u}
      fillRadialGradientColorStops={[0, '#4ade80', 1, '#14532d']}
    />
  </Group>
);

/** Motor: punto rojo y patilla larga en el borne +. */
const Motor: Art = ({ u }) => (
  <Group listening={false}>
    <PolarLeads u={u} plusTo={1.9} minusFrom={5.1} />
    <Rect
      x={1.8 * u}
      y={-1.4 * u}
      width={3.4 * u}
      height={2.8 * u}
      cornerRadius={0.3 * u}
      fillLinearGradientStartPoint={{ x: 0, y: -1.4 * u }}
      fillLinearGradientEndPoint={{ x: 0, y: 1.4 * u }}
      fillLinearGradientColorStops={[0, '#e5e7eb', 0.3, '#f9fafb', 0.6, '#9ca3af', 1, '#6b7280']}
      stroke="#4b5563"
      strokeWidth={0.6}
    />
    <Rect x={4.7 * u} y={-1.4 * u} width={0.5 * u} height={2.8 * u} fill="#374151" />
    <Rect x={3.1 * u} y={-2.2 * u} width={0.8 * u} height={0.8 * u} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.5} />
    {/* Punto rojo junto al borne +, como marcan los fabricantes. */}
    <Circle x={2.2 * u} y={-0.9 * u} radius={0.2 * u} fill="#dc2626" />
    <Text x={1.8 * u} y={-0.4 * u} width={2.9 * u} align="center" text="M" fontSize={0.9 * u} fontStyle="bold" fill="#374151" />
  </Group>
);

/** Pila vertical: positivo (0,0) arriba y negativo (0,6) abajo. */
const Battery: Art = ({ u }) => (
  <Group listening={false}>
    <Lead points={[0, 0, 0, 1]} u={u} />
    <Lead points={[0, 5.2, 0, 6]} u={u} />
    <Rect x={-0.35 * u} y={0.8 * u} width={0.7 * u} height={0.35 * u} cornerRadius={0.1 * u} fill="#d1d5db" />
    <Rect
      x={-1.05 * u}
      y={1.1 * u}
      width={2.1 * u}
      height={4.1 * u}
      cornerRadius={0.25 * u}
      fillLinearGradientStartPoint={{ x: -1.05 * u, y: 0 }}
      fillLinearGradientEndPoint={{ x: 1.05 * u, y: 0 }}
      fillLinearGradientColorStops={[0, '#1f2937', 0.35, '#4b5563', 1, '#111827']}
    />
    <Rect
      x={-1.05 * u}
      y={1.1 * u}
      width={2.1 * u}
      height={1.3 * u}
      cornerRadius={[0.25 * u, 0.25 * u, 0, 0]}
      fillLinearGradientStartPoint={{ x: -1.05 * u, y: 0 }}
      fillLinearGradientEndPoint={{ x: 1.05 * u, y: 0 }}
      fillLinearGradientColorStops={[0, '#b45309', 0.35, '#f59e0b', 1, '#92400e']}
    />
    <Text x={-1.05 * u} y={1.45 * u} width={2.1 * u} align="center" text="+" fontSize={0.8 * u} fontStyle="bold" fill="#fff7ed" />
    <Text x={-1.05 * u} y={4.2 * u} width={2.1 * u} align="center" text="–" fontSize={0.8 * u} fontStyle="bold" fill="#e5e7eb" />
  </Group>
);

/** Placa de desarrollo con headers, conector USB, cristal, microcontrolador y serigrafía. */
function boardArt(variant: 'uno' | 'nano'): Art {
  return function BoardArt({ def, u }) {
    const led = BOARD_LEDS[def.typeId] ?? { x: 3, y: 3.6 };
    const top = 0;
    const bottom = Math.max(...def.pins.map((p) => p.position.y));
    const topPins = def.pins.filter((p) => p.position.y === top);
    const bottomPins = def.pins.filter((p) => p.position.y === bottom);
    const x0 = -1;
    const x1 = 29;
    const y0 = 1;
    const y1 = bottom - 1;
    const nano = variant === 'nano';
    const header = (pins: readonly PinDef[], y: number) => {
      const xs = pins.map((p) => p.position.x);
      const a = Math.min(...xs) - 0.7;
      const b = Math.max(...xs) + 0.7;
      return (
        <>
          <Rect x={a * u} y={(y - 0.55) * u} width={(b - a) * u} height={1.1 * u} fill="#111827" cornerRadius={0.1 * u} />
          {pins.map((p) => (
            <Rect key={p.id} x={(p.position.x - 0.3) * u} y={(y - 0.3) * u} width={0.6 * u} height={0.6 * u} fill="#4b5563" />
          ))}
        </>
      );
    };
    const pinLabels = (pins: readonly PinDef[], y: number) =>
      pins.map((p) => (
        <Text key={p.id} x={(p.position.x - 1) * u} y={(y - 0.3) * u} width={2 * u} align="center" text={p.label.replace(/^D/, '')} fontSize={0.6 * u} fill="#e0f2fe" />
      ));
    const chipY = nano ? (y0 + y1) / 2 : y1 - 5.4;
    return (
      <Group listening={false}>
        {[...topPins.map((p) => [p.position.x, top, y0 + 0.6] as const), ...bottomPins.map((p) => [p.position.x, bottom, y1 - 0.6] as const)].map(([x, from, to]) => (
          <Lead key={`${x}:${from}`} points={[x, from, x, to]} u={u} />
        ))}
        <Rect
          x={x0 * u}
          y={y0 * u}
          width={(x1 - x0) * u}
          height={(y1 - y0) * u}
          cornerRadius={0.6 * u}
          fillLinearGradientStartPoint={{ x: 0, y: y0 * u }}
          fillLinearGradientEndPoint={{ x: 0, y: y1 * u }}
          fillLinearGradientColorStops={[0, '#0e7490', 1, '#155e75']}
          stroke="#083344"
          strokeWidth={1}
        />
        {/* Taladros de montaje. */}
        {(nano ? [] : [
          [27.6, y1 - 3.2],
        ]).map(([cx = 0, cy = 0]) => (
          <Circle key={`${cx}:${cy}`} x={cx * u} y={cy * u} radius={0.45 * u} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1} />
        ))}
        {header(topPins, y0 + 0.9)}
        {header(bottomPins, y1 - 0.9)}
        {pinLabels(topPins, y0 + 1.9)}
        {pinLabels(bottomPins, y1 - 2.1)}
        {/* Conector USB a la izquierda. */}
        <Rect
          x={(nano ? -2 : -2.6) * u}
          y={(nano ? (y0 + y1) / 2 - 1 : 4) * u}
          width={(nano ? 2.4 : 4) * u}
          height={(nano ? 2 : 3.4) * u}
          cornerRadius={0.15 * u}
          fillLinearGradientStartPoint={{ x: 0, y: 4 * u }}
          fillLinearGradientEndPoint={{ x: 0, y: 7.4 * u }}
          fillLinearGradientColorStops={[0, '#f3f4f6', 0.5, '#d1d5db', 1, '#9ca3af']}
          stroke="#6b7280"
          strokeWidth={0.8}
        />
        {nano ? null : (
          <>
            {/* Jack de alimentación. */}
            <Rect x={-2.2 * u} y={8 * u} width={3.6 * u} height={2.4 * u} cornerRadius={0.2 * u} fill="#18181b" />
            <Circle x={-0.6 * u} y={9.2 * u} radius={0.5 * u} fill="#3f3f46" />
            {/* Condensadores de la fuente. */}
            <Circle x={3.4 * u} y={8.6 * u} radius={0.8 * u} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.8} />
            <Circle x={5.4 * u} y={8.6 * u} radius={0.8 * u} fill="#d1d5db" stroke="#6b7280" strokeWidth={0.8} />
            {/* Pulsador de reinicio. */}
            <Rect x={6 * u} y={3.5 * u} width={1.4 * u} height={1.4 * u} fill="#d4d4d8" cornerRadius={0.1 * u} />
            <Circle x={6.7 * u} y={4.2 * u} radius={0.45 * u} fill="#dc2626" />
            {/* ICSP. */}
            {[0, 1, 2].flatMap((r) =>
              [0, 1].map((c) => <Rect key={`icsp${r}${c}`} x={(26.6 + c * 0.8) * u} y={(5.4 + r * 0.8) * u} width={0.6 * u} height={0.6 * u} fill="#eab308" cornerRadius={0.1 * u} />),
            )}
            {/* Cristal de 16 MHz. */}
            <Rect x={7.4 * u} y={(chipY - 2.6) * u} width={2.6 * u} height={1 * u} cornerRadius={0.5 * u} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={0.8} />
            <Text x={7.4 * u} y={(chipY - 2.4) * u} width={2.6 * u} align="center" text="16.000" fontSize={0.5 * u} fill="#374151" />
          </>
        )}
        {/* Microcontrolador: DIP de 28 patas en el Uno, cuadrado en el Nano. */}
        {nano ? (
          <Group x={13 * u} y={chipY * u} rotation={45}>
            <Rect x={-1.6 * u} y={-1.6 * u} width={3.2 * u} height={3.2 * u} fill="#18181b" />
          </Group>
        ) : (
          <>
            {Array.from({ length: 14 }, (_, i) => (
              <Rect key={`pt${i}`} x={(12.4 + i * 0.9) * u} y={(chipY - 1.35) * u} width={0.4 * u} height={2.7 * u} fill="#d1d5db" />
            ))}
            <Rect x={12 * u} y={(chipY - 1.05) * u} width={13 * u} height={2.1 * u} cornerRadius={0.15 * u} fill="#18181b" />
            <Circle x={12 * u} y={chipY * u} radius={0.35 * u} fill="#09090b" />
            <Text x={12 * u} y={(chipY - 0.35) * u} width={13 * u} align="center" text="ATMEGA328P" fontSize={0.7 * u} fill="#e5e7eb" />
          </>
        )}
        {/* LED «L» (D13), en la misma posición que el símbolo: el brillo en vivo cae encima. */}
        <Rect x={(led.x - 0.5) * u} y={(led.y - 0.3) * u} width={1 * u} height={0.6 * u} fill="#fef3c7" stroke="#a16207" strokeWidth={0.5} />
        <Text x={(led.x + 0.7) * u} y={(led.y - 0.3) * u} text="L" fontSize={0.6 * u} fill="#e0f2fe" />
        <Rect x={(nano ? 20 : 22.5) * u} y={(nano ? y0 + 3 : 5) * u} width={0.8 * u} height={0.5 * u} fill="#86efac" />
        <Text x={(nano ? 21 : 23.5) * u} y={(nano ? y0 + 3 : 5) * u} text="ON" fontSize={0.55 * u} fill="#e0f2fe" />
        {/* Serigrafía (texto propio, sin logotipos). */}
        <Text x={(nano ? 15 : 14) * u} y={(nano ? y0 + 2.6 : 4.2) * u} width={8 * u} align="center" text={nano ? 'NANO' : 'UNO'} fontSize={(nano ? 1.1 : 1.6) * u} fontStyle="bold" fill="#f0f9ff" />
        {nano ? null : (
          <>
            <Rect x={14.3 * u} y={3.9 * u} width={7.4 * u} height={2.2 * u} cornerRadius={1.1 * u} stroke="#f0f9ff" strokeWidth={1.2} />
            <Text x={18 * u} y={(y0 + 2.3) * u} width={10 * u} align="center" text="DIGITAL (PWM ~)" fontSize={0.55 * u} fill="#e0f2fe" />
            <Text x={0} y={(y1 - 3.4) * u} width={6 * u} align="center" text="POWER" fontSize={0.55 * u} fill="#e0f2fe" />
            <Text x={8 * u} y={(y1 - 3.4) * u} width={10 * u} align="center" text="ANALOG IN" fontSize={0.55 * u} fill="#e0f2fe" />
          </>
        )}
      </Group>
    );
  };
}

const ARTS: Readonly<Record<string, Art>> = {
  'passive.resistor': Resistor,
  'passive.potentiometer': Potentiometer,
  'passive.capacitor': Capacitor,
  'passive.capacitor-electrolytic': Electrolytic,
  'semiconductor.diode': Diode,
  'semiconductor.led': Led,
  'electromechanical.switch-spst': SlideSwitch,
  'electromechanical.pushbutton': Pushbutton,
  'power.dc-voltage': Battery,
  'sensor.ldr': Ldr,
  'sensor.ntc': Ntc,
  'actuator.dc-motor': Motor,
  'actuator.buzzer': Buzzer,
  'board.arduino-uno': boardArt('uno'),
  'board.arduino-nano': boardArt('nano'),
  'board.breadboard': Breadboard,
  ...BOARD_ARTS,
  ...MORE_ARTS,
  ...RADIO_ARTS,
  ...POWER_ARTS,
  ...INSTALLATION_ARTS,
  ...INSTRUMENT_ARTS,
};

/** Caja (coordenadas locales) de cada dibujo, para el área de clic y la posición de los rótulos. */
const ART_BOUNDS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  'passive.resistor': [0, -0.7, 6, 1.4],
  'passive.potentiometer': [0, -2, 6, 3.4],
  'passive.capacitor': [0, -1.6, 6, 2.4],
  'passive.capacitor-electrolytic': [0, -1.1, 6, 2.4],
  'semiconductor.diode': [0, -0.6, 6, 1.9],
  'semiconductor.led': [0, -2.9, 6, 4.2],
  'electromechanical.switch-spst': [0, -0.9, 6, 2.6],
  'electromechanical.pushbutton': [0, -1.5, 6, 3],
  'power.dc-voltage': [-1.1, 0, 2.2, 6],
  'sensor.ldr': [0, -1.4, 6, 2.8],
  'sensor.ntc': [0, -0.8, 6, 1.6],
  'actuator.dc-motor': [0, -2.2, 6, 3.6],
  'actuator.buzzer': [0, -1.7, 6, 3.4],
  'board.arduino-uno': [-2.6, 0, 31.6, 14],
  'board.arduino-nano': [-2, 0, 31, 12],
  'board.breadboard': BREADBOARD_BOUNDS,
  ...BOARD_BOUNDS,
  ...MORE_BOUNDS,
  ...RADIO_BOUNDS,
  ...POWER_BOUNDS,
  ...INSTALLATION_BOUNDS,
  ...INSTRUMENT_BOUNDS,
};

const widenedDefs = new WeakMap<ComponentDefinition, ComponentDefinition>();

/**
 * Definición con la caja del dibujo realista añadida a su símbolo (como un rectángulo
 * invisible), para que el área de clic y los rótulos no queden encima de la pieza.
 */
export function withArtBounds(def: ComponentDefinition): ComponentDefinition {
  const b = ART_BOUNDS[def.typeId];
  if (!b) return def;
  let widened = widenedDefs.get(def);
  if (!widened) {
    const [x, y, width, height] = b;
    widened = { ...def, symbol: { ...def.symbol, shapes: [...def.symbol.shapes, { type: 'rect', x, y, width, height }] } };
    widenedDefs.set(def, widened);
  }
  return widened;
}

/** Caja local del dibujo realista, si lo hay (para encuadrar miniaturas). */
export const artBounds = (typeId: string): readonly [number, number, number, number] | undefined => ART_BOUNDS[typeId];

/** ¿Hay dibujo realista para este tipo? Los demás se ven siempre como símbolo. */
export const hasRealisticArt = (typeId: string): boolean => typeId in ARTS;

export function RealisticArt(props: ArtProps) {
  const Draw = ARTS[props.def.typeId];
  return Draw ? <Draw {...props} /> : null;
}
