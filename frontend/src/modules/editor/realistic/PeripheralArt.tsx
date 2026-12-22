import type { PixelScreen } from '@elab/arduino';
import { useMemo } from 'react';
import { Circle, Group, Image, Line, Rect, Text } from 'react-konva';
import { Label, Lead, PIN_METAL, prop, verticalGradient, type Art, type Bounds } from './art-kit';

/**
 * Periféricos de Arduino en vista realista: servo, paso a paso con su placa ULN2003, NEMA 17
 * con A4988, HC-SR04, DHT11 y DHT22, LCD 16×2, OLED 128×64 y tira WS2812. Su estado (ángulo, bobinas, texto, colores)
 * llega de la co-simulación en `live.device`.
 */

const metal = (y0: number, y1: number, u: number) => verticalGradient(y0, y1, u, PIN_METAL.flatMap((c, i) => [i / 2, c]));

/** Cabezal de pines macho dorados en (x, y), en unidades de rejilla. */
function HeaderPin({ x, y, u }: { readonly x: number; readonly y: number; readonly u: number }) {
  return <Rect x={(x - 0.3) * u} y={(y - 0.3) * u} width={0.6 * u} height={0.6 * u} cornerRadius={0.08 * u} fill="#eab308" stroke="#a16207" strokeWidth={0.5} listening={false} />;
}

// ───────────────────────── Servo ─────────────────────────

const SERVO_WIRES = ['#78350f', '#dc2626', '#f97316'] as const;

/** Microservo azul translúcido con orejetas y brazo blanco girado al ángulo actual. */
const ServoArt: Art = ({ u, live }) => {
  const angle = live?.device?.angle ?? 90;
  return (
    <Group listening={false}>
      {SERVO_WIRES.map((c, i) => (
        <Lead key={c} points={[0, i * 2, 1.6, i * 2, 2.2, 2]} u={u} color={c} />
      ))}
      <Rect x={1.6 * u} y={1.1 * u} width={7.2 * u} height={1.8 * u} cornerRadius={0.2 * u} fill="#1d4ed8" opacity={0.85} stroke="#1e3a8a" strokeWidth={0.6} />
      {[2.1, 8.3].map((x) => (
        <Circle key={x} x={x * u} y={2 * u} radius={0.25 * u} fill="#0f172a" />
      ))}
      <Rect x={2.6 * u} y={-0.8 * u} width={5.2 * u} height={5.6 * u} cornerRadius={0.3 * u} {...verticalGradient(-0.8, 4.8, u, [0, '#3b82f6', 0.5, '#2563eb', 1, '#1e3a8a'])} opacity={0.92} stroke="#1e3a8a" strokeWidth={0.8} />
      <Rect x={2.9 * u} y={-0.5 * u} width={1.1 * u} height={5 * u} cornerRadius={0.2 * u} fill="rgba(255,255,255,0.18)" />
      <Label cx={4.6} cy={3.9} text="SG90" size={0.55} u={u} fill="#dbeafe" bold />
      <Circle x={6.2 * u} y={2 * u} radius={1.3 * u} fill="#1e40af" stroke="#1e3a8a" strokeWidth={0.6} />
      <Group x={6.2 * u} y={2 * u} rotation={angle - 90}>
        <Line points={[-0.55 * u, 0, -0.25 * u, -3 * u, 0.25 * u, -3 * u, 0.55 * u, 0, 0.3 * u, 0.9 * u, -0.3 * u, 0.9 * u]} closed fill="#f8fafc" stroke="#94a3b8" strokeWidth={0.6} tension={0.15} />
        {[-2.4, -1.8, -1.2].map((y) => (
          <Circle key={y} x={0} y={y * u} radius={0.12 * u} fill="#cbd5e1" />
        ))}
      </Group>
      <Circle x={6.2 * u} y={2 * u} radius={0.35 * u} {...metal(1.65, 2.35, u)} stroke="#475569" strokeWidth={0.4} />
    </Group>
  );
};

// ───────────────────────── Paso a paso ─────────────────────────

/** Placa ULN2003 con LED de cada bobina y motor 28BYJ-48 con el eje girado. */
const StepperArt: Art = ({ def, u, live }) => {
  const coils = live?.device?.coils ?? [];
  const angle = live?.device?.angle ?? 0;
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.2, p.position.y]} u={u} />
      ))}
      <Rect x={0.7 * u} y={-1.1 * u} width={5.4 * u} height={12.2 * u} cornerRadius={0.3 * u} {...verticalGradient(-1.1, 11.1, u, [0, '#15803d', 1, '#14532d'])} stroke="#052e16" strokeWidth={0.8} />
      {def.pins.map((p) => (
        <Group key={p.id}>
          <HeaderPin x={1.2} y={p.position.y} u={u} />
          <Label cx={2.3} cy={p.position.y} text={p.label} size={0.3} u={u} fill="#dcfce7" />
        </Group>
      ))}
      <Rect x={3 * u} y={1.4 * u} width={1.4 * u} height={5.2 * u} cornerRadius={0.1 * u} fill="#18181b" stroke="#000" strokeWidth={0.5} />
      <Label cx={3.7} cy={4} text="ULN2003" size={0.32} u={u} fill="#d4d4d8" rotation={90} />
      {[0, 1, 2, 3].map((i) => {
        const on = coils[i] === true;
        return (
          <Group key={i}>
            <Circle x={5.2 * u} y={(1.5 + i * 1.6) * u} radius={0.35 * u} fill={on ? '#ef4444' : '#450a0a'} stroke="#7f1d1d" strokeWidth={0.4} {...(on ? { shadowColor: '#ef4444', shadowBlur: 0.8 * u, shadowOpacity: 0.9 } : {})} />
            <Label cx={5.2} cy={2.2 + i * 1.6} text={'ABCD'[i] ?? ''} size={0.3} u={u} fill="#dcfce7" />
          </Group>
        );
      })}
      <Rect x={4.3 * u} y={8.2 * u} width={1.6 * u} height={2.2 * u} cornerRadius={0.1 * u} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={0.4} />
      {['#2563eb', '#ec4899', '#eab308', '#f97316', '#dc2626'].map((c, i) => (
        <Line key={c} points={[5.9 * u, (8.5 + i * 0.4) * u, 7.2 * u, (8.5 + i * 0.4) * u, 7.6 * u, (7 + i * 0.2) * u]} stroke={c} strokeWidth={0.2 * u} lineCap="round" />
      ))}
      <Circle x={9.4 * u} y={5 * u} radius={2.9 * u} fillRadialGradientStartPoint={{ x: -1 * u, y: -1 * u }} fillRadialGradientEndPoint={{ x: 0, y: 0 }} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={3 * u} fillRadialGradientColorStops={[0, '#f1f5f9', 0.7, '#cbd5e1', 1, '#64748b']} stroke="#475569" strokeWidth={0.8} />
      <Rect x={6.6 * u} y={4.2 * u} width={0.9 * u} height={1.6 * u} fill="#2563eb" stroke="#1e3a8a" strokeWidth={0.4} />
      <Circle x={9.4 * u} y={5 * u} radius={1.2 * u} fill="#94a3b8" stroke="#64748b" strokeWidth={0.5} />
      <Group x={9.4 * u} y={5 * u} rotation={angle}>
        <Rect x={-0.4 * u} y={-0.4 * u} width={0.8 * u} height={0.8 * u} cornerRadius={0.4 * u} fill="#e2e8f0" stroke="#475569" strokeWidth={0.4} />
        <Rect x={-0.4 * u} y={-0.12 * u} width={0.8 * u} height={0.24 * u} fill="#475569" />
      </Group>
      <Label cx={9.4} cy={7.1} text="28BYJ-48" size={0.32} u={u} fill="#334155" />
    </Group>
  );
};

// ───────────────────────── NEMA 17 con A4988 ─────────────────────────

/** Driver A4988 en su placa roja, con disipador, y motor NEMA 17 con el eje girado. */
const Nema17Art: Art = ({ def, u, live }) => {
  const device = live?.device;
  const angle = device?.angle ?? 0;
  const active = device !== undefined && device.idle === undefined;
  const [mx, my] = [11, 8];
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.2, p.position.y]} u={u} />
      ))}
      <Rect x={0.7 * u} y={-1.1 * u} width={5.2 * u} height={18.2 * u} cornerRadius={0.3 * u} {...verticalGradient(-1.1, 17.1, u, [0, '#dc2626', 1, '#991b1b'])} stroke="#450a0a" strokeWidth={0.8} />
      {def.pins.map((p) => (
        <Group key={p.id}>
          <HeaderPin x={1.2} y={p.position.y} u={u} />
          <Label cx={2.5} cy={p.position.y} text={p.label} size={0.42} u={u} fill="#fee2e2" />
        </Group>
      ))}
      <Rect x={3.5 * u} y={4.4 * u} width={2 * u} height={2.6 * u} {...verticalGradient(4.4, 7, u, [0, '#e2e8f0', 1, '#94a3b8'])} stroke="#64748b" strokeWidth={0.5} />
      {[3.8, 4.2, 4.6, 5, 5.3].map((x) => (
        <Line key={x} points={[x * u, 4.5 * u, x * u, 6.9 * u]} stroke="#64748b" strokeWidth={0.12 * u} />
      ))}
      <Label cx={4.5} cy={8} text="A4988" size={0.42} u={u} fill="#fee2e2" bold />
      <Circle x={4.5 * u} y={2 * u} radius={0.35 * u} fill={active ? '#4ade80' : '#14532d'} stroke="#052e16" strokeWidth={0.4} {...(active ? { shadowColor: '#4ade80', shadowBlur: 0.8 * u, shadowOpacity: 0.9 } : {})} />
      {['#111827', '#16a34a', '#2563eb', '#dc2626'].map((c, i) => (
        <Line key={c} points={[5.6 * u, (9.6 + i * 0.5) * u, 6.6 * u, (9.6 + i * 0.5) * u, 7.4 * u, (9.2 + i * 0.4) * u]} stroke={c} strokeWidth={0.22 * u} lineCap="round" />
      ))}
      <Rect x={(mx - 4) * u} y={(my - 4) * u} width={8 * u} height={8 * u} cornerRadius={0.9 * u} {...verticalGradient(my - 4, my + 4, u, [0, '#3f3f46', 1, '#18181b'])} stroke="#09090b" strokeWidth={0.8} />
      <Rect x={(mx - 3.5) * u} y={(my - 3.5) * u} width={7 * u} height={7 * u} cornerRadius={0.8 * u} {...metal(my - 3.5, my + 3.5, u)} opacity={0.85} />
      {[-2.8, 2.8].flatMap((dx) => [-2.8, 2.8].map((dy) => <Circle key={`${dx}:${dy}`} x={(mx + dx) * u} y={(my + dy) * u} radius={0.35 * u} fill="#27272a" stroke="#71717a" strokeWidth={0.4} />))}
      <Circle x={mx * u} y={my * u} radius={2 * u} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.6} />
      <Group x={mx * u} y={my * u} rotation={angle}>
        <Circle radius={0.75 * u} fill="#f8fafc" stroke="#475569" strokeWidth={0.5} />
        {/* Cara plana del eje y una marca para ver el giro. */}
        <Line points={[-0.5 * u, -0.5 * u, 0.5 * u, -0.5 * u]} stroke="#475569" strokeWidth={0.14 * u} />
        <Line points={[0, -0.8 * u, 0, -1.8 * u]} stroke="#dc2626" strokeWidth={0.25 * u} lineCap="round" />
      </Group>
      <Label cx={mx} cy={my + 2.6} text="NEMA 17" size={0.42} u={u} fill="#1e293b" bold />
    </Group>
  );
};

// ───────────────────────── Sensores ─────────────────────────

/** Transductor de ultrasonidos: cilindro plateado con malla oscura. */
function Transducer({ x, y, u }: { readonly x: number; readonly y: number; readonly u: number }) {
  return (
    <Group listening={false}>
      <Circle x={x * u} y={y * u} radius={1.55 * u} {...metal(y - 1.55, y + 1.55, u)} stroke="#475569" strokeWidth={0.6} />
      <Circle x={x * u} y={y * u} radius={1.15 * u} fill="#27272a" stroke="#111" strokeWidth={0.4} />
      {[-0.6, 0, 0.6].map((dy) => (
        <Line key={dy} points={[(x - 0.9) * u, (y + dy) * u, (x + 0.9) * u, (y + dy) * u]} stroke="#52525b" strokeWidth={0.06 * u} />
      ))}
      {[-0.6, 0, 0.6].map((dx) => (
        <Line key={`v${dx}`} points={[(x + dx) * u, (y - 0.9) * u, (x + dx) * u, (y + 0.9) * u]} stroke="#52525b" strokeWidth={0.06 * u} />
      ))}
    </Group>
  );
}

const SonarArt: Art = ({ inst, def, u, live }) => {
  const distance = live?.device?.value ?? Number(prop(inst, def, 'distance'));
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[p.position.x, p.position.y, p.position.x, 2.6]} u={u} />
      ))}
      <Rect x={-1.2 * u} y={-2.6 * u} width={8.4 * u} height={5.5 * u} cornerRadius={0.3 * u} {...verticalGradient(-2.6, 2.9, u, [0, '#1d4ed8', 1, '#1e3a8a'])} stroke="#172554" strokeWidth={0.8} />
      <Transducer x={1} y={-0.7} u={u} />
      <Transducer x={5} y={-0.7} u={u} />
      <Rect x={2.55 * u} y={-1.9 * u} width={0.9 * u} height={0.5 * u} cornerRadius={0.2 * u} {...metal(-1.9, -1.4, u)} />
      <Label cx={3} cy={0.3} text="HC-SR04" size={0.32} u={u} fill="#dbeafe" bold />
      {Number.isFinite(distance) ? <Label cx={3} cy={-0.5} text={`${Math.round(distance)} cm`} size={0.3} u={u} fill="#bfdbfe" /> : null}
      {def.pins.map((p) => (
        <Group key={p.id}>
          <HeaderPin x={p.position.x} y={2.3} u={u} />
          <Label cx={p.position.x} cy={1.6} text={p.id} size={0.26} u={u} fill="#dbeafe" />
        </Group>
      ))}
    </Group>
  );
};

/** DHT11 (azul) y DHT22 (blanco): la misma caja con rejilla. */
const DhtArt: Art = ({ def, u, live }) => {
  const d = live?.device;
  const white = def.typeId === 'sensor.dht22';
  const ink = white ? '#334155' : '#e0f2fe';
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[p.position.x, 4.4, p.position.x, p.position.y]} u={u} />
      ))}
      <Rect x={-0.8 * u} y={-1.2 * u} width={5.6 * u} height={5.8 * u} cornerRadius={0.3 * u} {...verticalGradient(-1.2, 4.6, u, white ? [0, '#ffffff', 1, '#cbd5e1'] : [0, '#38bdf8', 1, '#0369a1'])} stroke={white ? '#64748b' : '#075985'} strokeWidth={0.8} />
      {[0, 1, 2, 3, 4].flatMap((row) =>
        [0, 1, 2, 3].map((col) => (
          <Rect key={`${row}:${col}`} x={(-0.2 + col * 1.15) * u} y={(-0.7 + row * 0.75) * u} width={0.7 * u} height={0.45 * u} cornerRadius={0.08 * u} fill={white ? '#64748b' : '#0c4a6e'} />
        )),
      )}
      <Label cx={2} cy={3.3} text={white ? 'DHT22' : 'DHT11'} size={0.4} u={u} fill={ink} bold />
      {d?.value === undefined ? null : <Label cx={2} cy={4} text={`${d.value} °C`} size={0.3} u={u} fill={ink} />}
    </Group>
  );
};

// ───────────────────────── Pantallas ─────────────────────────

/** LCD 16×2 en placa verde: fondo verde amarillento con luz y texto en caracteres de 5×8. */
const LcdArt: Art = ({ def, u, live }) => {
  const lines = live?.device?.lines ?? ['', ''];
  const lit = live?.device?.backlight ?? false;
  const cw = 15.4 / 16;
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.2, p.position.y]} u={u} />
      ))}
      <Rect x={0.8 * u} y={-1.2 * u} width={19.3 * u} height={8.4 * u} cornerRadius={0.3 * u} {...verticalGradient(-1.2, 7.2, u, [0, '#16a34a', 1, '#14532d'])} stroke="#052e16" strokeWidth={0.8} />
      {def.pins.map((p) => (
        <Group key={p.id}>
          <HeaderPin x={1.3} y={p.position.y} u={u} />
          <Label cx={2.2} cy={p.position.y} text={p.id} size={0.28} u={u} fill="#dcfce7" />
        </Group>
      ))}
      {[-0.6, 6.6].flatMap((y) => [3.2, 19.4].map((x) => <Circle key={`${x}:${y}`} x={x * u} y={y * u} radius={0.3 * u} fill="#0f172a" stroke="#cbd5e1" strokeWidth={0.4} />))}
      <Rect x={3 * u} y={-0.2 * u} width={16.4 * u} height={6.2 * u} cornerRadius={0.15 * u} fill="#111827" />
      <Rect
        x={3.4 * u}
        y={0.6 * u}
        width={15.6 * u}
        height={4.6 * u}
        cornerRadius={0.1 * u}
        {...verticalGradient(0.6, 5.2, u, lit ? [0, '#bef264', 1, '#84cc16'] : [0, '#4d5a24', 1, '#3f4a1c'])}
        {...(lit ? { shadowColor: '#a3e635', shadowBlur: 1.2 * u, shadowOpacity: 0.6 } : {})}
      />
      {[0, 1].map((row) =>
        Array.from({ length: 16 }, (_, i) => (
          <Rect key={`${row}:${i}`} x={(3.5 + i * cw + 0.05) * u} y={(1 + row * 2.1) * u} width={(cw - 0.12) * u} height={1.7 * u} fill={lit ? 'rgba(54,83,20,0.12)' : 'rgba(0,0,0,0.12)'} />
        )),
      )}
      {lines.slice(0, 2).map((text, row) =>
        Array.from(text.padEnd(16).slice(0, 16), (ch, i) =>
          ch === ' ' ? null : (
            <Text key={`t${row}:${i}`} x={(3.5 + i * cw) * u} y={(1.05 + row * 2.1) * u} width={cw * u} align="center" text={ch === '█' ? '▮' : ch} fontFamily="ui-monospace, Menlo, Consolas, monospace" fontSize={1.5 * u} fontStyle="bold" fill={lit ? '#1a2e05' : '#11160a'} />
          ),
        ),
      )}
    </Group>
  );
};

/** Imagen de la OLED, un píxel por punto; Konva la amplía sin suavizar. */
function screenImage({ width, height, bits, brightness }: PixelScreen): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    if (((bits[i >> 3] ?? 0) & (0x80 >> (i & 7))) === 0) continue;
    image.data.set([186, 230, 253, Math.round(255 * brightness)], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function OledScreen({ screen, x, y, width, height }: { readonly screen: PixelScreen; readonly x: number; readonly y: number; readonly width: number; readonly height: number }) {
  const image = useMemo(() => screenImage(screen), [screen]);
  return image ? <Image image={image} x={x} y={y} width={width} height={height} imageSmoothingEnabled={false} listening={false} /> : null;
}

/** OLED de 0,96" en placa azul: cristal negro con los puntos que ha dibujado el programa. */
const OledArt: Art = ({ def, u, live }) => {
  const screen = live?.device?.screen;
  return (
    <Group listening={false}>
      {def.pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.2, p.position.y]} u={u} />
      ))}
      <Rect x={0.8 * u} y={-1.2 * u} width={13.2 * u} height={8.4 * u} cornerRadius={0.4 * u} {...verticalGradient(-1.2, 7.2, u, [0, '#1d4ed8', 1, '#1e3a8a'])} stroke="#172554" strokeWidth={0.8} />
      {def.pins.map((p) => (
        <Group key={p.id}>
          <HeaderPin x={1.3} y={p.position.y} u={u} />
          <Label cx={2.3} cy={p.position.y} text={p.id} size={0.32} u={u} fill="#dbeafe" />
        </Group>
      ))}
      <Rect x={3.1 * u} y={-0.4 * u} width={10.5 * u} height={6.6 * u} cornerRadius={0.15 * u} fill="#0a0a0a" stroke="#27272a" strokeWidth={0.6} />
      <Rect x={3.55 * u} y={0.3 * u} width={9.6 * u} height={4.8 * u} fill="#020617" />
      {screen ? <OledScreen screen={screen} x={3.55 * u} y={0.3 * u} width={9.6 * u} height={4.8 * u} /> : null}
      <Label cx={8.3} cy={6.65} text="OLED 128×64 SSD1306" size={0.36} u={u} fill="#bfdbfe" />
    </Group>
  );
};

/** Tira negra de LED 5050 encendidos con el color que les mandó el Arduino. */
const StripArt: Art = ({ inst, def, u, live }) => {
  const count = Math.max(1, Math.min(64, Math.round(Number(prop(inst, def, 'count')) || 8)));
  const shown = Math.min(count, 12);
  const pixels = live?.device?.pixels ?? [];
  const step = 14 / shown;
  const size = Math.min(1.6, step * 0.7);
  return (
    <Group listening={false}>
      {def.pins.map((p, i) => (
        <Lead key={p.id} points={[0, p.position.y, 1.8, p.position.y]} u={u} color={['#e5e7eb', '#dc2626', '#16a34a'][i] ?? '#e5e7eb'} />
      ))}
      <Rect x={1.6 * u} y={-0.6 * u} width={16.4 * u} height={5.2 * u} cornerRadius={0.2 * u} fill="#18181b" stroke="#000" strokeWidth={0.6} />
      {Array.from({ length: shown }, (_, i) => {
        const cx = 3.2 + step * (i + 0.5);
        const color = pixels[i] ?? '#000000';
        const on = color !== '#000000';
        return (
          <Group key={i}>
            <Rect x={(cx - size / 2) * u} y={(2 - size / 2) * u} width={size * u} height={size * u} cornerRadius={0.1 * u} fill="#f5f5f4" stroke="#a8a29e" strokeWidth={0.4} />
            <Circle x={cx * u} y={2 * u} radius={size * 0.34 * u} fill={on ? color : '#d6d3d1'} {...(on ? { shadowColor: color, shadowBlur: 1.4 * u, shadowOpacity: 1 } : {})} />
            <Rect x={(cx - 0.15) * u} y={3.4 * u} width={0.3 * u} height={0.6 * u} fill="#b45309" />
          </Group>
        );
      })}
      {count > shown ? <Label cx={17.3} cy={-0.1} text={`×${count}`} size={0.4} u={u} fill="#a1a1aa" /> : null}
      <Label cx={2.4} cy={-0.1} text="DIN→" size={0.3} u={u} fill="#a1a1aa" />
    </Group>
  );
};

export const PERIPHERAL_ARTS: Readonly<Record<string, Art>> = {
  'actuator.servo': ServoArt,
  'actuator.stepper': StepperArt,
  'actuator.stepper-a4988': Nema17Art,
  'sensor.ultrasonic': SonarArt,
  'sensor.dht11': DhtArt,
  'sensor.dht22': DhtArt,
  'display.lcd-i2c': LcdArt,
  'display.oled-ssd1306': OledArt,
  'display.ws2812-strip': StripArt,
};

export const PERIPHERAL_BOUNDS: Readonly<Record<string, Bounds>> = {
  'actuator.servo': [0, -1.3, 9.4, 6.6],
  'actuator.stepper': [0, -1.2, 12.4, 12.4],
  'actuator.stepper-a4988': [0, -1.2, 15.1, 18.4],
  'sensor.ultrasonic': [-1.3, -2.7, 8.6, 6.8],
  'sensor.dht11': [-0.9, -1.3, 5.8, 7.4],
  'sensor.dht22': [-0.9, -1.3, 5.8, 7.4],
  'display.lcd-i2c': [0, -1.3, 20.2, 8.6],
  'display.oled-ssd1306': [0, -1.3, 14.1, 8.6],
  'display.ws2812-strip': [0, -0.7, 18.1, 5.4],
};
