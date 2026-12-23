import type { PinDef } from '@elab/component-sdk';
import { Group } from 'react-konva';
import { Chip, Label, prop, type Art, type Bounds } from './art-kit';

/** Multiplexores, decodificadores y sumador: el integrado 74HC con el nombre de cada patilla. */

const PIN_TEXT = { size: 0.5, fill: '#d4d4d8' } as const;

/** Patilla hasta el borde del encapsulado: lateral, o inferior con su pata metálica. */
const leadOf = ({ position: { x, y } }: PinDef, width: number, bottom: number): number[] => {
  if (x === 0) return [0, y, 1, y];
  return x === width ? [width, y, width - 1, y] : [x, bottom + 1, x, bottom + 0.3];
};

/** Centro del nombre de una patilla, por dentro del encapsulado. */
const labelAt = ({ position: { x, y } }: PinDef, width: number, bottom: number): { cx: number; cy: number } => {
  if (x === 0) return { cx: 1.75, cy: y };
  return x === width ? { cx: width - 1.75, cy: y } : { cx: x, cy: bottom - 0.55 };
};

function chip(label: string, width: number, height: number, partOf: (active: string) => string): Art {
  return function CombinationalChip({ inst, def, u }) {
    const bottom = height - 1;
    return (
      <Group listening={false}>
        <Chip u={u} spec={{ x: 1, y: -1, w: width - 2, h: height, label, part: partOf(String(prop(inst, def, 'active'))), leads: def.pins.map((p) => leadOf(p, width, bottom)) }} />
        {def.pins.map((p) => {
          return <Label key={p.id} {...labelAt(p, width, bottom)} text={p.label.split(' ')[0] ?? p.id} size={PIN_TEXT.size} u={u} fill={PIN_TEXT.fill} />;
        })}
      </Group>
    );
  };
}

export const COMBINATIONAL_ARTS: Readonly<Record<string, Art>> = {
  'logic.mux-4': chip('MUX', 8, 9, () => '74HC153'),
  'logic.mux-8': chip('MUX', 10, 17, () => '74HC151'),
  'logic.decoder-2to4': chip('DEC', 8, 8, (active) => (active === '1' ? '74HC239' : '74HC139')),
  'logic.decoder-3to8': chip('DEC', 10, 16, (active) => (active === '1' ? '74HC238' : '74HC138')),
  'logic.adder-4bit': chip('SUM', 10, 18, () => '74HC283'),
};

export const COMBINATIONAL_BOUNDS: Readonly<Record<string, Bounds>> = {
  'logic.mux-4': [0, -1.3, 8, 10.3],
  'logic.mux-8': [0, -1.3, 10, 18.3],
  'logic.decoder-2to4': [0, -1.3, 8, 8.6],
  'logic.decoder-3to8': [0, -1.3, 10, 16.6],
  'logic.adder-4bit': [0, -1.3, 10, 18.6],
};
