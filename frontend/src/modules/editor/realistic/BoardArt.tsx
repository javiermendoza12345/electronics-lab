import { BOARD_LEDS } from '@elab/catalog';
import type { ReactNode } from 'react';
import { Circle, Group, Line, Rect } from 'react-konva';
import { Chip, Label, Lead, PIN_METAL, verticalGradient, type Art, type Bounds } from './art-kit';

/** Dibujos del ATtiny85, la Raspberry Pi Pico y el ESP32 DevKit (arte propio, sin logotipos). */

/** Chip DIP de 8 patas: la muesca a la izquierda, junto a las patas 1 y 8. */
const Attiny85: Art = ({ def, u }) => (
  <Group listening={false}>
    <Chip
      u={u}
      spec={{
        x: -1,
        y: 1.4,
        w: 8,
        h: 3.2,
        label: 'ATTINY85',
        leads: def.pins.map((p) => [p.position.x, p.position.y, p.position.x, p.position.y === 0 ? 1.2 : 4.8]),
      }}
    />
    {def.pins.map((p) => (
      <Label key={p.id} cx={p.position.x} cy={p.position.y === 0 ? 1.85 : 4.15} text={p.id} size={0.5} u={u} fill="#a1a1aa" />
    ))}
  </Group>
);

interface BoardLook {
  readonly typeId: string;
  readonly title: string;
  readonly pcb: readonly (string | number)[];
  readonly edge: string;
  readonly ink: string;
  readonly ledLabel: string;
  readonly details: (props: { readonly u: number }) => ReactNode;
}

const X0 = -1;
const Y0 = 1;
const Y1 = 11;

/** Placa alargada con una fila de pines en cada borde y el conector micro USB a la izquierda. */
function longBoard({ typeId, title, pcb, edge, ink, ledLabel, details: Details }: BoardLook): Art {
  return function LongBoard({ def, u }) {
    const width = def.symbol.width + 2;
    const led = BOARD_LEDS[typeId];
    return (
      <Group listening={false}>
        {def.pins.map(({ id, position: { x, y } }) => (
          <Lead key={id} points={[x, y, x, y === 0 ? Y0 + 0.6 : Y1 - 0.6]} u={u} />
        ))}
        <Rect x={X0 * u} y={Y0 * u} width={width * u} height={(Y1 - Y0) * u} cornerRadius={0.4 * u} {...verticalGradient(0, Y1 - Y0, u, pcb)} stroke={edge} strokeWidth={1} />
        {def.pins.map(({ id, label, position: { x, y } }) => {
          const pad = y === 0 ? Y0 + 0.7 : Y1 - 0.7;
          return (
            <Group key={id}>
              <Circle x={x * u} y={pad * u} radius={0.42 * u} fill="#eab308" />
              <Circle x={x * u} y={pad * u} radius={0.2 * u} fill="#f8fafc" />
              <Label cx={x} cy={y === 0 ? pad + 0.95 : pad - 0.95} text={label.replace(/^(IO|GP)/, '')} size={0.55} u={u} fill={ink} />
            </Group>
          );
        })}
        <Rect x={-1.7 * u} y={4.7 * u} width={2.6 * u} height={2.6 * u} cornerRadius={0.15 * u} {...verticalGradient(0, 2.6, u, PIN_METAL.flatMap((c, i) => [i / 2, c]))} stroke="#64748b" strokeWidth={0.8} />
        <Details u={u} />
        {led ? (
          <>
            <Rect x={(led.x - 0.5) * u} y={(led.y - 0.3) * u} width={u} height={0.6 * u} fill="#fef3c7" stroke="#a16207" strokeWidth={0.5} />
            <Label cx={led.x + 1.4} cy={led.y} text={ledLabel} size={0.55} u={u} fill={ink} />
          </>
        ) : null}
        <Label cx={typeId === 'board.esp32-devkit' ? 10.5 : 28} cy={6} text={title} size={0.9} u={u} fill={ink} bold />
      </Group>
    );
  };
}

function Button({ x, y, u, color }: { readonly x: number; readonly y: number; readonly u: number; readonly color: string }) {
  return (
    <>
      <Rect x={(x - 0.8) * u} y={(y - 0.6) * u} width={1.6 * u} height={1.2 * u} fill="#d4d4d8" cornerRadius={0.1 * u} />
      <Circle x={x * u} y={y * u} radius={0.42 * u} fill={color} />
    </>
  );
}

function PicoDetails({ u }: { readonly u: number }) {
  return (
    <>
      <Button x={9} y={4.8} u={u} color="#f8fafc" />
      <Label cx={9} cy={5.9} text="BOOTSEL" size={0.45} u={u} fill="#dcfce7" />
      {/* RP2040, memoria flash y cristal. */}
      <Rect x={16 * u} y={4.2 * u} width={3.6 * u} height={3.6 * u} cornerRadius={0.1 * u} fill="#18181b" stroke="#a1a1aa" strokeWidth={0.8} />
      <Circle x={16.5 * u} y={4.7 * u} radius={0.16 * u} fill="#71717a" />
      <Label cx={17.8} cy={6} text="RP2040" size={0.6} u={u} fill="#e4e4e7" bold />
      <Rect x={12.4 * u} y={5.2 * u} width={2.2 * u} height={1.6 * u} fill="#18181b" />
      <Rect x={20.8 * u} y={5.4 * u} width={1.6 * u} height={1.1 * u} cornerRadius={0.2 * u} fill="#e5e7eb" stroke="#9ca3af" strokeWidth={0.6} />
      {/* Conector de depuración, en el extremo derecho. */}
      {[5, 6, 7].map((y) => (
        <Circle key={y} x={38.1 * u} y={y * u} radius={0.36 * u} fill="#eab308" />
      ))}
    </>
  );
}

function Esp32Details({ u }: { readonly u: number }) {
  return (
    <>
      <Button x={3} y={7.4} u={u} color="#18181b" />
      <Label cx={4.7} cy={7.4} text="EN" size={0.45} u={u} fill="#e2e8f0" />
      <Button x={7} y={4.6} u={u} color="#18181b" />
      <Label cx={9} cy={4.6} text="BOOT" size={0.45} u={u} fill="#e2e8f0" />
      {/* Módulo con blindaje metálico y antena impresa, a la derecha. */}
      <Rect x={15.6 * u} y={3.6 * u} width={13 * u} height={4.8 * u} fill="#0f172a" stroke="#334155" strokeWidth={0.8} />
      <Rect x={16 * u} y={3.9 * u} width={8.6 * u} height={4.2 * u} cornerRadius={0.15 * u} {...verticalGradient(0, 4.2, u, [0, '#e5e7eb', 0.5, '#cbd5e1', 1, '#94a3b8'])} stroke="#64748b" strokeWidth={0.8} />
      <Label cx={20.3} cy={6} text="ESP32" size={1} u={u} fill="#334155" bold />
      <Line points={[25.2, 7.8, 25.2, 4.2, 26, 4.2, 26, 7, 26.8, 7, 26.8, 4.2, 27.6, 4.2, 27.6, 7, 28.2, 7, 28.2, 4.2].map((v) => v * u)} stroke="#ca8a04" strokeWidth={0.25 * u} />
    </>
  );
}

export const BOARD_ARTS: Readonly<Record<string, Art>> = {
  'board.attiny85': Attiny85,
  'board.raspberry-pi-pico': longBoard({ typeId: 'board.raspberry-pi-pico', title: 'PICO', pcb: [0, '#15803d', 1, '#166534'], edge: '#052e16', ink: '#dcfce7', ledLabel: 'LED', details: PicoDetails }),
  'board.esp32-devkit': longBoard({ typeId: 'board.esp32-devkit', title: 'DEVKIT V1', pcb: [0, '#27272a', 1, '#18181b'], edge: '#09090b', ink: '#e2e8f0', ledLabel: 'IO2', details: Esp32Details }),
};

export const BOARD_BOUNDS: Readonly<Record<string, Bounds>> = {
  'board.attiny85': [-1, 0, 8, 6],
  'board.raspberry-pi-pico': [-1.7, 0, 40.7, 12],
  'board.esp32-devkit': [-1.7, 0, 30.7, 12],
};
