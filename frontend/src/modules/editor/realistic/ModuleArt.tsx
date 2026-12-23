import type { BridgeState } from '@elab/arduino';
import { KEYPAD_KEYS, KEYPAD_KEY_SIZE, keypadKeyCenter } from '@elab/catalog';
import type { PinDef } from '@elab/component-sdk';
import { Circle, Group, Line, Path, Rect } from 'react-konva';
import { CHIP_BODY, Label, Lead, PIN_METAL, verticalGradient, type Art, type Bounds } from './art-kit';

/**
 * Módulos de Arduino en vista realista: puente H L298N, encoder rotativo, 74HC595, teclado 4×4,
 * MPU6050, DS18B20, DS3231 y lector RFID RC522. Lo que cambia al ejecutar (giro, salidas,
 * inclinación, hora, tarjeta) llega de la co-simulación en `live.device`.
 */

const metal = (y0: number, y1: number, u: number) => verticalGradient(y0, y1, u, PIN_METAL.flatMap((c, i) => [i / 2, c]));

/** Placa con su tira de pines a la izquierda, rotulados. */
function Board({ pins, u, width, height, colors, ink = '#dbeafe' }: { readonly pins: readonly PinDef[]; readonly u: number; readonly width: number; readonly height: number; readonly colors: readonly [string, string]; readonly ink?: string }) {
  return (
    <>
      {pins.map((p) => (
        <Lead key={p.id} points={[0, p.position.y, 1.2, p.position.y]} u={u} />
      ))}
      <Rect x={0.7 * u} y={-1.2 * u} width={(width - 0.7) * u} height={(height + 1.2) * u} cornerRadius={0.35 * u} {...verticalGradient(-1.2, height, u, [0, colors[0], 1, colors[1]])} stroke="#0f172a" strokeWidth={0.8} />
      {pins.map((p) => (
        <Group key={p.id}>
          <Rect x={0.9 * u} y={(p.position.y - 0.3) * u} width={0.6 * u} height={0.6 * u} cornerRadius={0.08 * u} fill="#eab308" stroke="#a16207" strokeWidth={0.5} />
          <Label cx={2.5} cy={p.position.y} text={p.id} size={0.5} u={u} fill={ink} />
        </Group>
      ))}
    </>
  );
}

/** Integrado cuadrado sin patas (QFN), con su punto de la patilla 1. */
function SmallChip({ x, y, size, u }: { readonly x: number; readonly y: number; readonly size: number; readonly u: number }) {
  return (
    <>
      <Rect x={(x - size / 2) * u} y={(y - size / 2) * u} width={size * u} height={size * u} cornerRadius={0.1 * u} {...verticalGradient(y - size / 2, y + size / 2, u, CHIP_BODY)} stroke="#000" strokeWidth={0.5} />
      <Circle x={(x - size / 2 + 0.35) * u} y={(y - size / 2 + 0.35) * u} radius={0.12 * u} fill="#a1a1aa" />
    </>
  );
}

function Led({ x, y, on, color, u }: { readonly x: number; readonly y: number; readonly on: boolean; readonly color: string; readonly u: number }) {
  return <Circle x={x * u} y={y * u} radius={0.32 * u} fill={on ? color : '#334155'} stroke="#0f172a" strokeWidth={0.4} {...(on ? { shadowColor: color, shadowBlur: 0.8 * u, shadowOpacity: 0.9 } : {})} />;
}

// ───────────────────────── Puente H L298N ─────────────────────────

const BRIDGE_MARK: Readonly<Record<BridgeState, string>> = { forward: '▶', reverse: '◀', brake: '■', off: '–' };

/** Módulo rojo con el L298N en su disipador y las bornas azules de los motores y la pila. */
const L298nArt: Art = ({ def, u, live }) => {
  const device = live?.device;
  const left = def.pins.filter((p) => p.position.x === 0);
  const right = def.pins.filter((p) => p.position.x !== 0);
  return (
    <Group listening={false}>
      {right.map((p) => (
        <Lead key={p.id} points={[12.6, p.position.y, 14, p.position.y]} u={u} />
      ))}
      <Board pins={left} u={u} width={13.3} height={13.2} colors={['#dc2626', '#991b1b']} ink="#fee2e2" />
      {right.map((p) => (
        <Group key={p.id}>
          <Rect x={11.2 * u} y={(p.position.y - 0.85) * u} width={2 * u} height={1.7 * u} cornerRadius={0.1 * u} fill="#1d4ed8" stroke="#1e3a8a" strokeWidth={0.5} />
          <Circle x={12.2 * u} y={p.position.y * u} radius={0.55 * u} {...metal(p.position.y - 0.55, p.position.y + 0.55, u)} stroke="#475569" strokeWidth={0.4} />
          <Line points={[11.85 * u, (p.position.y + 0.3) * u, 12.55 * u, (p.position.y - 0.3) * u]} stroke="#475569" strokeWidth={0.16 * u} />
          <Label cx={9.9} cy={p.position.y} text={p.label} size={0.5} u={u} fill="#fee2e2" />
        </Group>
      ))}
      <Rect x={4 * u} y={0.6 * u} width={4.2 * u} height={6.4 * u} cornerRadius={0.1 * u} fill="#18181b" stroke="#000" strokeWidth={0.6} />
      {[4.5, 5.2, 5.9, 6.6, 7.3].map((x) => (
        <Rect key={x} x={x * u} y={0.8 * u} width={0.4 * u} height={6 * u} fill="#3f3f46" />
      ))}
      <Rect x={4 * u} y={7 * u} width={4.2 * u} height={1.2 * u} {...verticalGradient(7, 8.2, u, CHIP_BODY)} stroke="#000" strokeWidth={0.5} />
      <Label cx={6.1} cy={7.6} text="L298N" size={0.55} u={u} fill="#e4e4e7" bold />
      <Circle x={6.1 * u} y={10.9 * u} radius={1.3 * u} fill="#d4d4d8" stroke="#52525b" strokeWidth={0.6} />
      <Path data={`M ${5.5 * u} ${9.75 * u} A ${1.3 * u} ${1.3 * u} 0 0 0 ${5.5 * u} ${12.05 * u} Z`} fill="#27272a" />
      <Led x={8.3} y={12.2} on={device !== undefined && device.fault === undefined} color="#ef4444" u={u} />
      {device?.bridges?.map((state, i) => <Label key={i === 0 ? 'A' : 'B'} cx={9.9} cy={i === 0 ? 1 : 7} text={`${'AB'[i] ?? ''} ${BRIDGE_MARK[state]}`} size={0.6} u={u} fill="#fef08a" bold />)}
    </Group>
  );
};

// ───────────────────────── Encoder ─────────────────────────

/** KY-040: placa negra y mando de aluminio con una marca que gira 18° por paso. */
const EncoderArt: Art = ({ def, u, live }) => (
  <Group listening={false}>
    <Board pins={def.pins} u={u} width={11} height={9.2} colors={['#27272a', '#09090b']} ink="#e4e4e7" />
    <Rect x={4.6 * u} y={1.2 * u} width={5.6 * u} height={5.6 * u} cornerRadius={0.2 * u} {...metal(1.2, 6.8, u)} stroke="#475569" strokeWidth={0.6} />
    <Group x={7.4 * u} y={4 * u} rotation={(live?.device?.turns ?? 0) * 18}>
      <Circle radius={2.3 * u} fill="#52525b" stroke="#18181b" strokeWidth={0.8} dash={[0.3 * u, 0.2 * u]} />
      <Circle radius={1.8 * u} fillRadialGradientStartRadius={0} fillRadialGradientEndRadius={1.8 * u} fillRadialGradientColorStops={[0, '#a1a1aa', 1, '#71717a']} />
      <Line points={[0, -0.6 * u, 0, -2 * u]} stroke="#f8fafc" strokeWidth={0.3 * u} lineCap="round" />
    </Group>
    <Label cx={7.4} cy={8.2} text="KY-040" size={0.5} u={u} fill="#a1a1aa" />
  </Group>
);

// ───────────────────────── 74HC595 ─────────────────────────

const HC595_OUTPUTS = ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'];

/** El integrado de pie, con las patillas en el orden del símbolo y un punto encendido en cada salida a 1. */
const Hc595Art: Art = ({ def, u, live }) => {
  const outputs = live?.device?.outputs;
  return (
    <Group listening={false}>
      {def.pins.map((p) => {
        const { x, y } = p.position;
        const vertical = x === 6;
        const edge = x === 0 ? 2.4 : 9.6;
        const top = y < 0 ? -0.9 : 16.9;
        const on = outputs?.[HC595_OUTPUTS.indexOf(p.id)] === true;
        return (
          <Group key={p.id}>
            <Lead points={vertical ? [x, y, x, top] : [x, y, edge, y]} u={u} />
            {vertical ? null : <Rect x={(x === 0 ? 1.8 : 9.4) * u} y={(y - 0.28) * u} width={0.8 * u} height={0.56 * u} {...metal(y - 0.28, y + 0.28, u)} />}
            {on ? <Circle x={11 * u} y={y * u} radius={0.35 * u} fill="#ef4444" shadowColor="#ef4444" shadowBlur={0.8 * u} shadowOpacity={0.9} /> : null}
          </Group>
        );
      })}
      <Rect x={2.5 * u} y={-1 * u} width={7 * u} height={18 * u} cornerRadius={0.2 * u} {...verticalGradient(-1, 17, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
      <Path data={`M ${5.3 * u} ${-1 * u} A ${0.7 * u} ${0.7 * u} 0 0 0 ${6.7 * u} ${-1 * u} Z`} fill="#09090b" />
      {def.pins.map(({ id, position: { x, y } }) => {
        if (x === 6) return <Label key={id} cx={6} cy={y < 0 ? 0.4 : 16.3} text={id} size={0.5} u={u} fill="#a1a1aa" />;
        return <Label key={id} cx={x === 0 ? 3.7 : 8.6} cy={y} text={id === 'QHS' ? "QH'" : id} size={0.5} u={u} fill="#a1a1aa" />;
      })}
      <Label cx={6} cy={8} text="74HC595" size={0.8} u={u} fill="#e4e4e7" bold rotation={90} />
    </Group>
  );
};

// ───────────────────────── Teclado ─────────────────────────

/** Teclado de membrana: teclas azules, y rojas las de función. */
const KeypadArt: Art = ({ def, u }) => (
  <Group listening={false}>
    <Rect x={-0.4 * u} y={14.6 * u} width={14.8 * u} height={0.9 * u} fill="#d4d4d8" stroke="#71717a" strokeWidth={0.5} />
    {def.pins.map((p) => (
      <Lead key={p.id} points={[p.position.x, 15.2, p.position.x, 16]} u={u} />
    ))}
    <Rect x={-1 * u} y={-1.4 * u} width={16 * u} height={15.6 * u} cornerRadius={0.5 * u} {...verticalGradient(-1.4, 14.2, u, [0, '#3f3f46', 1, '#18181b'])} stroke="#09090b" strokeWidth={0.8} />
    {KEYPAD_KEYS.flatMap((keys, row) =>
      keys.map((key, col) => {
        const c = keypadKeyCenter(row, col);
        const half = KEYPAD_KEY_SIZE / 2;
        const digit = /\d/.test(key);
        return (
          <Group key={key}>
            <Rect x={(c.x - half) * u} y={(c.y - half) * u} width={KEYPAD_KEY_SIZE * u} height={KEYPAD_KEY_SIZE * u} cornerRadius={0.35 * u} {...verticalGradient(c.y - half, c.y + half, u, digit ? [0, '#3b82f6', 1, '#1d4ed8'] : [0, '#ef4444', 1, '#b91c1c'])} stroke="#e4e4e7" strokeWidth={0.8} />
            <Label cx={c.x} cy={c.y} text={key} size={1.4} u={u} fill="#ffffff" bold />
          </Group>
        );
      }),
    )}
    {def.pins.map((p) => (
      <Label key={p.id} cx={p.position.x} cy={15.05} text={p.id} size={0.55} u={u} fill="#18181b" bold />
    ))}
  </Group>
);

// ───────────────────────── Sensores y módulos ─────────────────────────

/** GY-521: placa azul con el chip y un horizonte que sigue la inclinación. */
const Mpu6050Art: Art = ({ def, u, live }) => {
  const tilt = live?.device?.tilt;
  return (
    <Group listening={false}>
      <Board pins={def.pins} u={u} width={11} height={15.2} colors={['#1d4ed8', '#1e3a8a']} />
      <SmallChip x={7.4} y={9.4} size={2.2} u={u} />
      <Label cx={7.4} cy={9.5} text="6050" size={0.5} u={u} fill="#d4d4d8" />
      <Circle x={7.4 * u} y={3.4 * u} radius={2.6 * u} fill="#0f172a" stroke="#93c5fd" strokeWidth={0.6} />
      <Group x={7.4 * u} y={3.4 * u} rotation={tilt?.roll ?? 0}>
        <Line points={[-2.2 * u, ((tilt?.pitch ?? 0) / 90) * 2 * u, 2.2 * u, ((tilt?.pitch ?? 0) / 90) * 2 * u]} stroke="#38bdf8" strokeWidth={0.3 * u} lineCap="round" />
      </Group>
      <Line points={[6.6 * u, 3.4 * u, 8.2 * u, 3.4 * u]} stroke="#f8fafc" strokeWidth={0.14 * u} />
      {tilt ? <Label cx={7.2} cy={12.3} text={`X ${Math.round(tilt.roll)}° Y ${Math.round(tilt.pitch)}°`} size={0.6} u={u} fill="#fef08a" /> : null}
      <Label cx={7.4} cy={14.2} text="GY-521" size={0.55} u={u} fill="#bfdbfe" />
    </Group>
  );
};

/** DS18B20 en su encapsulado TO-92, con la cara plana delante. */
const Ds18b20Art: Art = ({ def, u, live }) => {
  const value = live?.device?.value;
  return (
    <Group listening={false}>
      {def.pins.map((p, i) => (
        <Lead key={p.id} points={[1.2 + 0.8 * i, 3.8, p.position.x, 5, p.position.x, p.position.y]} u={u} />
      ))}
      <Path data={`M ${-0.4 * u} ${4 * u} L ${-0.4 * u} ${1.4 * u} Q ${-0.4 * u} ${-0.4 * u} ${2 * u} ${-0.4 * u} Q ${4.4 * u} ${-0.4 * u} ${4.4 * u} ${1.4 * u} L ${4.4 * u} ${4 * u} Z`} {...verticalGradient(-0.4, 4, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
      <Label cx={2} cy={1.4} text="DS18B20" size={0.7} u={u} fill="#e4e4e7" bold />
      {value === undefined ? null : <Label cx={2} cy={2.8} text={`${value} °C`} size={0.6} u={u} fill="#fef08a" />}
      {def.pins.map((p) => (
        <Label key={p.id} cx={p.position.x} cy={4.6} text={p.label} size={0.4} u={u} fill="#64748b" />
      ))}
    </Group>
  );
};

/** DS3231 con su pila de botón y la fecha y la hora que lleva. */
const Ds3231Art: Art = ({ def, u, live }) => {
  const device = live?.device;
  const [date = '', time = ''] = device?.clock?.split(' ') ?? [];
  return (
    <Group listening={false}>
      <Board pins={def.pins} u={u} width={11} height={11.2} colors={['#1d4ed8', '#1e3a8a']} />
      <Circle x={7.2 * u} y={2.8 * u} radius={3.1 * u} {...metal(-0.3, 5.9, u)} stroke="#475569" strokeWidth={0.8} />
      <Circle x={7.2 * u} y={2.8 * u} radius={2.5 * u} stroke="#94a3b8" strokeWidth={0.6} />
      <Label cx={7.2} cy={2.8} text="CR2032" size={0.6} u={u} fill="#475569" bold />
      <Rect x={4.2 * u} y={6.8 * u} width={6 * u} height={3.4 * u} cornerRadius={0.2 * u} {...verticalGradient(6.8, 10.2, u, CHIP_BODY)} stroke="#000" strokeWidth={0.5} />
      {device === undefined ? (
        <Label cx={7.2} cy={8.5} text="DS3231" size={0.7} u={u} fill="#e4e4e7" bold />
      ) : (
        <>
          <Label cx={7.2} cy={7.8} text={device.clock === null ? '--:--:--' : time} size={0.9} u={u} fill="#fef08a" bold />
          <Label cx={7.2} cy={9.2} text={date} size={0.6} u={u} fill="#e4e4e7" />
        </>
      )}
    </Group>
  );
};

/** RC522: placa azul con la antena impresa, y encima la tarjeta o el llavero que se acerca. */
const Rc522Art: Art = ({ def, u, live }) => {
  const device = live?.device;
  return (
    <Group listening={false}>
      <Board pins={def.pins} u={u} width={14} height={15.2} colors={['#1d4ed8', '#1e3a8a']} />
      {[0, 0.45, 0.9, 1.35].map((d) => (
        <Rect key={d} x={(5 + d) * u} y={(-0.2 + d) * u} width={(8.4 - 2 * d) * u} height={(9 - 2 * d) * u} cornerRadius={0.6 * u} stroke="#93c5fd" strokeWidth={0.12 * u} />
      ))}
      <SmallChip x={6.6} y={11.6} size={2} u={u} />
      <Rect x={8.6 * u} y={11 * u} width={2 * u} height={0.9 * u} cornerRadius={0.4 * u} {...metal(11, 11.9, u)} stroke="#64748b" strokeWidth={0.4} />
      <Label cx={9.4} cy={13.8} text="RFID-RC522" size={0.6} u={u} fill="#bfdbfe" />
      <Led x={12.6} y={11.5} on={device !== undefined && device.fault === undefined} color="#ef4444" u={u} />
      {device?.card === 1 ? (
        <Group>
          <Rect x={4.6 * u} y={1.4 * u} width={9 * u} height={5.7 * u} cornerRadius={0.5 * u} fill="#f8fafc" opacity={0.95} stroke="#94a3b8" strokeWidth={0.8} />
          <Label cx={9.1} cy={4.2} text="MIFARE 1K" size={0.8} u={u} fill="#334155" bold />
        </Group>
      ) : null}
      {device?.card === 2 ? (
        <Group>
          <Circle x={9.2 * u} y={4.6 * u} radius={2.3 * u} fill="#2563eb" stroke="#1e3a8a" strokeWidth={0.8} />
          <Rect x={8.4 * u} y={0.4 * u} width={1.6 * u} height={2.6 * u} cornerRadius={0.6 * u} fill="#2563eb" stroke="#1e3a8a" strokeWidth={0.6} />
          <Circle x={9.2 * u} y={1.3 * u} radius={0.4 * u} fill="#e2e8f0" />
        </Group>
      ) : null}
    </Group>
  );
};

export const MODULE_ARTS: Readonly<Record<string, Art>> = {
  'actuator.motor-driver-l298n': L298nArt,
  'sensor.rotary-encoder': EncoderArt,
  'digital.shift-register-74hc595': Hc595Art,
  'electromechanical.keypad-4x4': KeypadArt,
  'sensor.mpu6050': Mpu6050Art,
  'sensor.ds18b20': Ds18b20Art,
  'sensor.rtc-ds3231': Ds3231Art,
  'sensor.rfid-rc522': Rc522Art,
};

export const MODULE_BOUNDS: Readonly<Record<string, Bounds>> = {
  'actuator.motor-driver-l298n': [0, -1.3, 14, 14.6],
  'sensor.rotary-encoder': [0, -1.3, 11.1, 10.6],
  'digital.shift-register-74hc595': [0, -2, 12, 20],
  'electromechanical.keypad-4x4': [-1.1, -1.5, 16.2, 17.5],
  'sensor.mpu6050': [0, -1.3, 11.1, 16.6],
  'sensor.ds18b20': [-0.5, -0.5, 5, 6.5],
  'sensor.rtc-ds3231': [0, -1.3, 11.1, 12.6],
  'sensor.rfid-rc522': [0, -1.3, 14.1, 16.6],
};
