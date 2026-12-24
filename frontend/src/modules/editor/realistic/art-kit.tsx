import type { DeviceState } from '@elab/arduino';
import type { ComponentDefinition } from '@elab/component-sdk';
import type { ComponentInstance } from '@elab/schema';
import type { ReactNode } from 'react';
import { Circle, Group, Line, Path, Rect, Text } from 'react-konva';

/** Piezas comunes de los dibujos realistas: tipos, patillas, rótulos, degradados y encapsulados DIP. */

export interface ArtLive {
  /** Brillo (0 a 1) de cada parte luminosa: segmentos, canales de un LED RGB, LED de una matriz. */
  readonly parts?: ReadonlyMap<string, number>;
  /** Lectura del instrumento o dígito del display. */
  readonly reading?: string;
  /** Relé activado, salida a nivel alto… */
  readonly active?: boolean;
  /** Lámpara o aparato: parte de su potencia que recibe; motor trifásico: sus rpm con signo. */
  readonly level?: number;
  /** Giro de las aspas de un motor o un ventilador, en grados. */
  readonly angle?: number;
  /** Botón pulsado ahora mismo. */
  readonly pressed?: boolean;
  /** Muestras recientes (osciloscopio): una serie por canal. */
  readonly traces?: readonly (readonly number[])[];
  /** Estado de un periférico de Arduino: ángulo del servo, texto de la pantalla, color de cada LED… */
  readonly device?: DeviceState;
  /** Carga que le queda a una batería (0 a 1). */
  readonly charge?: number;
}

export interface ArtProps {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
  /** Píxeles por unidad de rejilla. */
  readonly u: number;
  readonly live?: ArtLive | undefined;
}

export type Art = (props: ArtProps) => ReactNode;
export type Bounds = readonly [number, number, number, number];

export const LEAD = '#9ca3af';
export const PIN_METAL = ['#f8fafc', '#cbd5e1', '#64748b'] as const;
export const CHIP_BODY = [0, '#3f3f46', 0.5, '#27272a', 1, '#111113'] as const;

export function prop(inst: ComponentInstance, def: ComponentDefinition, key: string): unknown {
  return inst.props[key] ?? def.properties.find((p) => p.key === key)?.default;
}

export function Lead({ points, u, color = LEAD }: { readonly points: readonly number[]; readonly u: number; readonly color?: string }) {
  return <Line points={points.map((v) => v * u)} stroke={color} strokeWidth={0.22 * u} lineCap="round" lineJoin="round" listening={false} />;
}

/** Rótulo centrado en (cx, cy), en unidades de rejilla. */
export function Label({ cx, cy, text, size, u, fill, bold = false, rotation = 0 }: { readonly cx: number; readonly cy: number; readonly text: string; readonly size: number; readonly u: number; readonly fill: string; readonly bold?: boolean; readonly rotation?: number }) {
  const w = Math.max(1, text.length * size * 0.75 + size);
  return (
    <Group x={cx * u} y={cy * u} rotation={rotation} listening={false}>
      <Text x={(-w / 2) * u} y={(-size / 2) * u} width={w * u} align="center" text={text} fontSize={size * u} fontStyle={bold ? 'bold' : 'normal'} fill={fill} />
    </Group>
  );
}

export const verticalGradient = (y0: number, y1: number, u: number, stops: readonly (string | number)[]) => ({
  fillLinearGradientStartPoint: { x: 0, y: y0 * u },
  fillLinearGradientEndPoint: { x: 0, y: y1 * u },
  fillLinearGradientColorStops: [...stops],
});


export interface ChipSpec {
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
export function Chip({ spec, u }: { readonly spec: ChipSpec; readonly u: number }) {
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

