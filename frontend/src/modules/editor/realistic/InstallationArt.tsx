import { Circle, Ellipse, Group, Line, Path, Rect } from 'react-konva';
import { t } from '../../../app/i18n';
import { Label, prop, verticalGradient, type Art, type ArtLive, type ArtProps, type Bounds } from './art-kit';

/** Dibujos de las instalaciones de casas y empresas: tablero, apagadores, contactos, cargas y fuerza. */

const PLATE = [0, '#ffffff', 1, '#e2e8f0'] as const;
const DARK_BODY = [0, '#475569', 0.5, '#334155', 1, '#1e293b'] as const;
const LIGHT_BODY = [0, '#f8fafc', 1, '#cbd5e1'] as const;
const BRASS = [0, '#fde68a', 0.5, '#d4a017', 1, '#92690b'] as const;
const EDGE = '#64748b';
/** Colores de los conductores: fase, neutro y tierra física. */
const PHASE = ['#1f2937', '#dc2626', '#2563eb'] as const;
const NEUTRAL = '#9ca3af';
const EARTH = '#16a34a';

const text = ({ inst, def }: ArtProps, key: string): string => String(prop(inst, def, key));
/** Cómo está ahora un mando: lo que dice la simulación en marcha o, si no, su propiedad. */
const isOn = (p: ArtProps, key: string): boolean => p.live?.device?.closed ?? prop(p.inst, p.def, key) === true;
const tripped = (live: ArtLive | undefined): boolean => (live?.device?.protection?.trip ?? null) !== null;

interface BoxProps {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly u: number;
  readonly fill: readonly (string | number)[];
  readonly radius?: number;
}

function Box({ x, y, w, h, u, fill, radius = 0.25 }: BoxProps) {
  return <Rect x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={radius * u} {...verticalGradient(y, y + h, u, fill)} stroke={EDGE} strokeWidth={0.8} />;
}

/** Cable aislado del borne al pin. */
function Tail({ points, color, u }: { readonly points: readonly number[]; readonly color: string; readonly u: number }) {
  return <Line points={points.map((v) => v * u)} stroke={color} strokeWidth={0.3 * u} lineCap="round" lineJoin="round" />;
}

function Screw({ x, y, u }: { readonly x: number; readonly y: number; readonly u: number }) {
  return (
    <Group x={x * u} y={y * u}>
      <Circle radius={0.32 * u} fill="#cbd5e1" stroke={EDGE} strokeWidth={0.6} />
      <Line points={[-0.2 * u, 0.1 * u, 0.2 * u, -0.1 * u]} stroke="#475569" strokeWidth={0.8} />
    </Group>
  );
}

/** Halo de una lámpara: más ancho y más opaco cuanta más potencia recibe. */
function Glow({ x, y, radius, color, level, u }: { readonly x: number; readonly y: number; readonly radius: number; readonly color: string; readonly level: number; readonly u: number }) {
  const strength = Math.min(1, Math.sqrt(Math.max(0, level)));
  if (strength < 0.05) return null;
  return <Circle x={x * u} y={y * u} radius={radius * u} opacity={strength} fillRadialGradientStartPoint={{ x: 0, y: 0 }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={radius * u} fillRadialGradientColorStops={[0, `${color}e6`, 0.45, `${color}80`, 1, `${color}00`]} />;
}

// ───────────────────────── Tablero ─────────────────────────

const Service: Art = (p) => {
  const { u, def } = p;
  const phases = def.pins.length - 2;
  const right = 2 * (phases + 1);
  const volts = Number(prop(p.inst, def, 'voltage'));
  const line = Math.round(volts * Math.sqrt(3));
  return (
    <Group listening={false}>
      {def.pins.map((pin, i) => (
        <Tail key={pin.id} points={[2 * i, 4.4, 2 * i, 6]} color={i < phases ? (PHASE[i] ?? PHASE[0]) : i === phases ? NEUTRAL : EARTH} u={u} />
      ))}
      <Box x={-1} y={-0.6} w={right + 2} h={5.2} u={u} fill={LIGHT_BODY} />
      <Circle x={(right / 2) * u} y={1.3 * u} radius={1.6 * u} fill="#e0f2fe" stroke="#475569" strokeWidth={1.4} />
      <Rect x={(right / 2 - 1) * u} y={0.5 * u} width={2 * u} height={0.7 * u} fill="#0f172a" cornerRadius={0.08 * u} />
      <Label cx={right / 2} cy={0.86} text="kWh" size={0.5} u={u} fill="#fef08a" bold />
      <Ellipse x={(right / 2) * u} y={1.9 * u} radiusX={0.9 * u} radiusY={0.16 * u} fill="#94a3b8" stroke="#475569" strokeWidth={0.5} />
      <Label cx={right / 2} cy={3.35} text={phases === 1 ? `${volts} V` : `${line}/${volts} V`} size={0.62} u={u} fill="#0f172a" bold />
      {def.pins.map((pin, i) => (
        <Label key={pin.id} cx={2 * i} cy={4.15} text={pin.id} size={0.5} u={u} fill="#334155" bold />
      ))}
    </Group>
  );
};

/** Palanca de un interruptor: arriba cerrado, abajo abierto y a medias si se disparó. */
function Lever({ x, on, trip, u }: { readonly x: number; readonly on: boolean; readonly trip: boolean; readonly u: number }) {
  const y = trip ? 2.75 : on ? 2.2 : 3.2;
  return (
    <>
      <Rect x={(x - 0.38) * u} y={2.1 * u} width={0.76 * u} height={1.9 * u} cornerRadius={0.12 * u} fill="#0f172a" />
      <Rect x={(x - 0.32) * u} y={y * u} width={0.64 * u} height={0.75 * u} cornerRadius={0.1 * u} fill={trip ? '#f97316' : '#e2e8f0'} stroke="#94a3b8" strokeWidth={0.5} />
      <Label cx={x} cy={1.75} text={trip ? '!' : on ? 'ON' : 'OFF'} size={0.42} u={u} fill={trip ? '#fdba74' : on ? '#86efac' : '#e2e8f0'} bold />
    </>
  );
}

function TripFlag({ cx, live, u }: { readonly cx: number; readonly live: ArtLive | undefined; readonly u: number }) {
  if (!tripped(live)) return null;
  return (
    <Group>
      <Rect x={(cx - 1.9) * u} y={-1.1 * u} width={3.8 * u} height={0.95 * u} cornerRadius={0.4 * u} fill="#c2410c" />
      <Label cx={cx} cy={-0.62} text={t('DISPARADO')} size={0.55} u={u} fill="#ffffff" bold />
    </Group>
  );
}

const Breaker: Art = (p) => {
  const { u, live } = p;
  const poles = p.def.pins.length / 2;
  const on = isOn(p, 'closed');
  const trip = tripped(live);
  const last = 2 * (poles - 1);
  return (
    <Group listening={false}>
      <Box x={-0.95} y={0.1} w={last + 1.9} h={5.8} u={u} fill={DARK_BODY} />
      {Array.from({ length: poles }, (_, i) => 2 * i).map((x) => (
        <Group key={x}>
          {x > 0 ? <Line points={[(x - 1) * u, 0.3 * u, (x - 1) * u, 5.7 * u]} stroke="#0f172a" strokeWidth={0.8} /> : null}
          <Screw x={x} y={0.65} u={u} />
          <Screw x={x} y={5.35} u={u} />
          <Lever x={x} on={on} trip={trip} u={u} />
        </Group>
      ))}
      {poles > 1 ? <Rect x={-0.3 * u} y={(trip ? 3 : on ? 2.45 : 3.45) * u} width={(last + 0.6) * u} height={0.24 * u} fill="#cbd5e1" /> : null}
      <Label cx={last / 2} cy={4.5} text={`${text(p, 'rating')} A`} size={0.6} u={u} fill="#ffffff" bold />
      <TripFlag cx={last / 2} live={live} u={u} />
    </Group>
  );
};

const Residual: Art = (p) => {
  const { u, live } = p;
  return (
    <Group listening={false}>
      <Box x={-0.95} y={0.1} w={3.9} h={5.8} u={u} fill={LIGHT_BODY} />
      {[0, 2].flatMap((x) => [0.65, 5.35].map((y) => <Screw key={`${x}:${y}`} x={x} y={y} u={u} />))}
      <Lever x={0} on={isOn(p, 'closed')} trip={tripped(live)} u={u} />
      <Rect x={1.4 * u} y={2.2 * u} width={1.2 * u} height={0.8 * u} cornerRadius={0.12 * u} fill="#facc15" stroke={EDGE} strokeWidth={0.6} />
      <Label cx={2} cy={2.62} text="TEST" size={0.4} u={u} fill="#422006" bold />
      <Label cx={2} cy={3.6} text="ICFT" size={0.52} u={u} fill="#0f172a" bold />
      <Label cx={1} cy={4.5} text={text(p, 'sensitivity')} size={0.55} u={u} fill="#0f172a" bold />
      <TripFlag cx={1} live={live} u={u} />
    </Group>
  );
};

const Busbar: Art = (p) => {
  const { u } = p;
  const earth = text(p, 'use') === 'tierras';
  return (
    <Group listening={false}>
      <Rect x={-0.9 * u} y={-0.6 * u} width={15.8 * u} height={1.2 * u} cornerRadius={0.15 * u} {...verticalGradient(-0.6, 0.6, u, BRASS)} stroke={earth ? EARTH : NEUTRAL} strokeWidth={0.18 * u} />
      {p.def.pins.map((pin) => (
        <Screw key={pin.id} x={pin.position.x} y={0} u={u} />
      ))}
    </Group>
  );
};

// ───────────────────────── Apagadores y contactos ─────────────────────────

const WallSwitch: Art = (p) => {
  const { u, def } = p;
  const on = isOn(p, 'closed');
  const mark = def.pins.length === 2 ? '' : def.pins.length === 3 ? '3' : '4';
  return (
    <Group listening={false}>
      {def.pins.map(({ id, position: { x, y } }) => (
        <Tail key={id} points={[x, y, x === 0 ? 1.4 : 4.6, y]} color="#ea580c" u={u} />
      ))}
      <Box x={1.2} y={-2.2} w={3.6} h={4.4} u={u} fill={PLATE} />
      <Rect x={2.1 * u} y={-1.4 * u} width={1.8 * u} height={2.8 * u} cornerRadius={0.15 * u} fill={on ? '#f8fafc' : '#e2e8f0'} stroke="#94a3b8" strokeWidth={0.8} />
      {/* La mitad hundida de la tecla va en sombra. */}
      <Rect x={2.1 * u} y={(on ? 0 : -1.4) * u} width={1.8 * u} height={1.4 * u} cornerRadius={0.15 * u} fill="#94a3b8" opacity={0.35} />
      <Circle x={3 * u} y={(on ? -0.9 : 0.9) * u} radius={0.16 * u} fill={on ? '#22c55e' : '#94a3b8'} />
      {mark ? <Label cx={4.35} cy={1.75} text={mark} size={0.5} u={u} fill="#64748b" bold /> : null}
    </Group>
  );
};

const WORKING = 0.5;

const Outlet: Art = (p) => {
  const { u, live } = p;
  const plugged = isOn(p, 'plugged');
  const working = plugged && (live?.level ?? 0) > WORKING;
  const name = t(text(p, 'appliance'));
  const failing = text(p, 'fault') !== 'ninguna';
  return (
    <Group listening={false}>
      <Tail points={[0, 0, 0, 1.2]} color={PHASE[0]} u={u} />
      <Tail points={[2, 0, 2, 1.2]} color={NEUTRAL} u={u} />
      <Tail points={[4, 0, 4, 1.2]} color={EARTH} u={u} />
      <Box x={-0.8} y={0.9} w={5.6} h={3.7} u={u} fill={PLATE} />
      <Rect x={0.5 * u} y={1.3 * u} width={3 * u} height={2.9 * u} cornerRadius={0.7 * u} fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.8} />
      {plugged ? (
        <Group>
          <Rect x={0.95 * u} y={1.65 * u} width={2.1 * u} height={2.1 * u} cornerRadius={0.4 * u} fill="#1f2937" />
          <Tail points={[2, 3.6, 2, 5]} color="#1f2937" u={u} />
          <Circle x={2 * u} y={2.5 * u} radius={0.25 * u} fill={working ? '#22c55e' : '#6b7280'} />
        </Group>
      ) : (
        <Group>
          <Rect x={1.2 * u} y={1.8 * u} width={0.22 * u} height={0.95 * u} fill="#334155" />
          <Rect x={2.55 * u} y={1.7 * u} width={0.22 * u} height={1.15 * u} fill="#334155" />
          <Path data={`M ${1.7 * u} ${3.75 * u} L ${1.7 * u} ${3.4 * u} A ${0.3 * u} ${0.3 * u} 0 0 1 ${2.3 * u} ${3.4 * u} L ${2.3 * u} ${3.75 * u} Z`} fill="#334155" />
        </Group>
      )}
      <Rect x={-1.6 * u} y={4.9 * u} width={7.2 * u} height={1.05 * u} cornerRadius={0.3 * u} fill={working ? '#dcfce7' : '#f1f5f9'} stroke={failing ? '#dc2626' : '#94a3b8'} strokeWidth={failing ? 1.4 : 0.6} />
      <Label cx={2} cy={5.45} text={name === t('otro') ? `${text(p, 'power')} W` : name} size={0.52} u={u} fill="#0f172a" />
    </Group>
  );
};

// ───────────────────────── Cargas ─────────────────────────

const Bulb: Art = (p) => {
  const { u, live } = p;
  const level = live?.level ?? 0;
  return (
    <Group listening={false}>
      <Glow x={1} y={4} radius={3.4} color="#fde047" level={level} u={u} />
      <Tail points={[0, 0, 0, 0.9, 0.7, 1.4]} color="#ea580c" u={u} />
      <Tail points={[2, 0, 2, 0.9, 1.3, 1.4]} color={NEUTRAL} u={u} />
      <Rect x={0.25 * u} y={1.2 * u} width={1.5 * u} height={1.25 * u} cornerRadius={0.15 * u} {...verticalGradient(1.2, 2.45, u, LIGHT_BODY)} stroke={EDGE} strokeWidth={0.7} />
      {[1.55, 1.85, 2.15].map((y) => (
        <Line key={y} points={[0.25 * u, y * u, 1.75 * u, (y + 0.1) * u]} stroke="#94a3b8" strokeWidth={0.7} />
      ))}
      <Path data={`M ${0.4 * u} ${2.45 * u} C ${0.3 * u} ${3 * u} ${-0.6 * u} ${3.3 * u} ${-0.6 * u} ${4.3 * u} A ${1.6 * u} ${1.6 * u} 0 0 0 ${2.6 * u} ${4.3 * u} C ${2.6 * u} ${3.3 * u} ${1.7 * u} ${3 * u} ${1.6 * u} ${2.45 * u} Z`} fill={level > 0.03 ? '#fef9c3' : '#f1f5f9'} stroke="#94a3b8" strokeWidth={0.9} />
      <Line points={[0.6, 4.2, 0.8, 3.7, 1, 4.2, 1.2, 3.7, 1.4, 4.2].map((v) => v * u)} stroke={level > 0.03 ? '#f59e0b' : '#64748b'} strokeWidth={0.9} />
    </Group>
  );
};

/** Aspas: giran con el ángulo que da la simulación. */
function Fan({ x, y, r, angle, u, color }: { readonly x: number; readonly y: number; readonly r: number; readonly angle: number; readonly u: number; readonly color: string }) {
  return (
    <Group x={x * u} y={y * u} rotation={angle}>
      {[0, 120, 240].map((a) => (
        <Ellipse key={a} rotation={a} offsetY={0.5 * r * u} radiusX={0.24 * r * u} radiusY={0.48 * r * u} fill={color} />
      ))}
      <Circle radius={0.18 * r * u} fill="#334155" />
    </Group>
  );
}

const Appliance: Art = (p) => {
  const { u, live } = p;
  const working = isOn(p, 'plugged') && (live?.level ?? 0) > WORKING;
  return (
    <Group listening={false}>
      <Tail points={[0, 0, 0, 1.4]} color={PHASE[0]} u={u} />
      <Tail points={[2, 0, 2, 1.4]} color={PHASE[1]} u={u} />
      <Tail points={[4, 0, 4, 1.4]} color={EARTH} u={u} />
      <Box x={-1.4} y={1.1} w={6.8} h={4.8} u={u} fill={PLATE} />
      <Circle x={0.9 * u} y={3.4 * u} radius={1.75 * u} fill="#e2e8f0" stroke="#64748b" strokeWidth={1} />
      <Fan x={0.9} y={3.4} r={1.6} angle={working ? (live?.angle ?? 0) : 0} u={u} color="#64748b" />
      {[2.2, 2.7, 3.2].map((y) => (
        <Line key={y} points={[3.1 * u, y * u, 4.9 * u, y * u]} stroke="#94a3b8" strokeWidth={1.2} />
      ))}
      <Label cx={4} cy={4.1} text={`${text(p, 'power')} W`} size={0.5} u={u} fill="#0f172a" bold />
      <Label cx={4} cy={4.8} text={`${text(p, 'voltage')} V`} size={0.5} u={u} fill="#334155" />
      <Circle x={4 * u} y={1.65 * u} radius={0.18 * u} fill={working ? '#22c55e' : '#94a3b8'} />
    </Group>
  );
};

// ───────────────────────── Fuerza y control ─────────────────────────

const Terminals = ({ p, dy = 0.75 }: { readonly p: ArtProps; readonly dy?: number }) => (
  <>
    {p.def.pins.map(({ id, position: { x, y } }) => (
      <Group key={id}>
        <Screw x={x} y={y === 0 ? 0.5 : y - 0.5} u={p.u} />
        <Label cx={x} cy={y === 0 ? 0.5 + dy : y - 0.5 - dy} text={id} size={0.45} u={p.u} fill="#e2e8f0" bold />
      </Group>
    ))}
  </>
);

const Contactor: Art = (p) => {
  const { u, live } = p;
  const pulled = live?.active === true;
  return (
    <Group listening={false}>
      <Box x={-5} y={0} w={16} h={6} u={u} fill={DARK_BODY} />
      <Rect x={-0.8 * u} y={1.8 * u} width={5.6 * u} height={2.4 * u} cornerRadius={0.2 * u} fill="#e2e8f0" stroke={EDGE} strokeWidth={0.8} />
      <Rect x={(pulled ? 0.6 : 0.4) * u} y={(pulled ? 2.35 : 2.2) * u} width={(pulled ? 2.8 : 3.2) * u} height={(pulled ? 1.3 : 1.6) * u} cornerRadius={0.15 * u} fill={pulled ? '#16a34a' : '#94a3b8'} stroke="#475569" strokeWidth={0.8} />
      <Label cx={2} cy={3.05} text={pulled ? 'I' : 'O'} size={0.9} u={u} fill="#ffffff" bold />
      <Label cx={-4} cy={3} text={text(p, 'coil')} size={0.5} u={u} fill="#fde68a" bold />
      <Terminals p={p} />
    </Group>
  );
};

const Overload: Art = (p) => {
  const { u, live } = p;
  const trip = tripped(live);
  return (
    <Group listening={false}>
      <Box x={-1} y={0} w={12} h={6} u={u} fill={DARK_BODY} />
      <Circle x={1 * u} y={3 * u} radius={0.95 * u} fill="#f8fafc" stroke={EDGE} strokeWidth={0.8} />
      <Line points={[1 * u, 3 * u, 1.55 * u, 2.4 * u]} stroke="#dc2626" strokeWidth={0.18 * u} lineCap="round" />
      <Label cx={3.4} cy={3} text={`${text(p, 'setting')} A`} size={0.6} u={u} fill="#fde68a" bold />
      <Circle x={8.5 * u} y={3 * u} radius={(trip ? 0.8 : 0.65) * u} fill={trip ? '#ef4444' : '#2563eb'} stroke="#e2e8f0" strokeWidth={1} />
      <Label cx={8.5} cy={3.02} text="RESET" size={0.33} u={u} fill="#ffffff" bold />
      <Terminals p={p} />
      <TripFlag cx={5} live={live} u={u} />
    </Group>
  );
};

/** Vueltas por minuto a partir de las que se ve girar. */
const TURNING = 20;

const Motor: Art = (p) => {
  const { u, live } = p;
  const rpm = live?.level ?? 0;
  const turning = Math.abs(rpm) > TURNING;
  return (
    <Group listening={false}>
      {['U', 'V', 'W'].map((pin, i) => (
        <Tail key={pin} points={[2 * i, 0, 2 * i, 0.8, 1.4 + 0.6 * i, 1.4]} color={PHASE[i] ?? PHASE[0]} u={u} />
      ))}
      <Tail points={[6, 0, 6, 7.9, 4.6, 7.9]} color={EARTH} u={u} />
      <Rect x={0.9 * u} y={1.1 * u} width={2.2 * u} height={1.2 * u} cornerRadius={0.15 * u} fill="#1e3a5f" stroke="#0f172a" strokeWidth={0.8} />
      <Rect x={-0.6 * u} y={7.6 * u} width={5.2 * u} height={0.8 * u} fill="#1e3a5f" stroke="#0f172a" strokeWidth={0.8} />
      <Circle x={2 * u} y={5 * u} radius={3 * u} fillRadialGradientStartPoint={{ x: -u, y: -u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={3 * u} fillRadialGradientColorStops={[0, '#5b8bc4', 1, '#24507f']} stroke="#0f172a" strokeWidth={1} />
      {Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).map((a) => (
        <Line key={a} points={[2 + 2.5 * Math.cos(a), 5 + 2.5 * Math.sin(a), 2 + 2.95 * Math.cos(a), 5 + 2.95 * Math.sin(a)].map((v) => v * u)} stroke="#163a5f" strokeWidth={0.22 * u} />
      ))}
      <Circle x={2 * u} y={5 * u} radius={2.2 * u} fill="#e2e8f0" stroke="#475569" strokeWidth={0.8} />
      <Fan x={2} y={5} r={2} angle={live?.angle ?? 0} u={u} color="#475569" />
      {turning ? <Label cx={2} cy={6.75} text={rpm > 0 ? '↻' : '↺'} size={1.3} u={u} fill="#16a34a" bold /> : null}
    </Group>
  );
};

const Station: Art = (p) => {
  const { u, live } = p;
  const stop = text(p, 'contact').includes('NC');
  const pressed = live?.pressed === true;
  return (
    <Group listening={false}>
      <Tail points={[0, 0, 0, 4]} color="#94a3b8" u={u} />
      <Box x={-1.4} y={0.5} w={2.8} h={3} u={u} fill={[0, '#fef3c7', 1, '#e7cf7a']} />
      <Circle x={0} y={2 * u} radius={1.1 * u} fill="#475569" />
      <Circle x={0} y={2 * u} radius={(pressed ? 0.75 : 0.9) * u} fill={stop ? '#dc2626' : '#16a34a'} stroke={stop ? '#7f1d1d' : '#14532d'} strokeWidth={1.2} />
      <Label cx={0} cy={2.03} text={stop ? 'O' : 'I'} size={0.8} u={u} fill="#ffffff" bold />
    </Group>
  );
};

const PILOT_COLOR: Readonly<Record<string, string>> = { verde: '#22c55e', rojo: '#ef4444', amarillo: '#facc15' };

const Pilot: Art = (p) => {
  const { u, live } = p;
  const color = PILOT_COLOR[text(p, 'color')] ?? '#22c55e';
  const level = live?.level ?? 0;
  return (
    <Group listening={false}>
      <Glow x={0} y={2} radius={2.2} color={color} level={level} u={u} />
      <Tail points={[0, 0, 0, 4]} color="#94a3b8" u={u} />
      <Circle x={0} y={2 * u} radius={1.15 * u} fill="#475569" stroke="#1e293b" strokeWidth={0.8} />
      <Circle x={0} y={2 * u} radius={0.85 * u} fill={color} opacity={0.35 + 0.65 * Math.min(1, level)} />
      <Ellipse x={-0.25 * u} y={1.65 * u} radiusX={0.3 * u} radiusY={0.18 * u} fill="#ffffff" opacity={0.6} />
    </Group>
  );
};

export const INSTALLATION_ARTS: Readonly<Record<string, Art>> = {
  'wiring.service-1ph': Service,
  'wiring.service-2ph': Service,
  'wiring.service-3ph': Service,
  'wiring.breaker-1p': Breaker,
  'wiring.breaker-2p': Breaker,
  'wiring.breaker-3p': Breaker,
  'wiring.rcd': Residual,
  'wiring.busbar': Busbar,
  'wiring.switch-1way': WallSwitch,
  'wiring.switch-3way': WallSwitch,
  'wiring.switch-4way': WallSwitch,
  'wiring.outlet': Outlet,
  'wiring.lamp': Bulb,
  'wiring.appliance': Appliance,
  'wiring.contactor': Contactor,
  'wiring.overload': Overload,
  'wiring.motor-3ph': Motor,
  'wiring.push-button': Station,
  'wiring.pilot-light': Pilot,
};

export const INSTALLATION_BOUNDS: Readonly<Record<string, Bounds>> = {
  'wiring.service-1ph': [-1.1, -0.7, 6.2, 6.7],
  'wiring.service-2ph': [-1.1, -0.7, 8.2, 6.7],
  'wiring.service-3ph': [-1.1, -0.7, 10.2, 6.7],
  'wiring.breaker-1p': [-1, 0, 2, 6],
  'wiring.breaker-2p': [-1, 0, 4, 6],
  'wiring.breaker-3p': [-1, 0, 6, 6],
  'wiring.rcd': [-1, 0, 4, 6],
  'wiring.busbar': [-1, -0.7, 16, 1.4],
  'wiring.switch-1way': [0, -2.3, 6, 4.6],
  'wiring.switch-3way': [0, -2.3, 6, 4.6],
  'wiring.switch-4way': [0, -2.3, 6, 4.6],
  'wiring.outlet': [-1.7, 0, 7.4, 6],
  'wiring.lamp': [-0.7, 0, 3.4, 6],
  'wiring.appliance': [-1.5, 0, 7, 6],
  'wiring.contactor': [-5.1, 0, 16.2, 6],
  'wiring.overload': [-1.1, 0, 12.2, 6],
  'wiring.motor-3ph': [-1.1, 0, 7.3, 8.5],
  'wiring.push-button': [-1.5, 0, 3, 4],
  'wiring.pilot-light': [-1.2, 0, 2.4, 4],
};
