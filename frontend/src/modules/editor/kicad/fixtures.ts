/**
 * Esquemas pequeños escritos como los guarda KiCad, para las pruebas (también las de extremo a
 * extremo). Coordenadas en milímetros.
 */

type At = readonly [number, number];

const pin = (type: string, x: number, y: number, angle: number, number: string, name = '~', hide = false): string =>
  `(pin ${type} line (at ${x} ${y} ${angle}) (length 1.27)${hide ? ' (hide yes)' : ''} (name "${name}" (effects (font (size 1.27 1.27)))) (number "${number}" (effects (font (size 1.27 1.27)))))`;

const lib = (id: string, pins: string, extra = '', shapes = '(rectangle (start -1 2) (end 1 -2) (stroke (width 0.254) (type default)) (fill (type none)))'): string => {
  const name = id.split(':')[1] ?? id;
  return `(symbol "${id}" ${extra} (exclude_from_sim no) (in_bom yes) (on_board yes) (property "Reference" "U" (at 0 0 0) (effects (font (size 1.27 1.27)))) (property "Value" "${name}" (at 0 0 0) (effects (font (size 1.27 1.27)))) (symbol "${name}_0_1" ${shapes}) (symbol "${name}_1_1" ${pins}))`;
};

/** Símbolos con los pines donde los tienen en las bibliotecas de KiCad. */
const LIBS = [
  lib('Device:R', pin('passive', 0, 3.81, 270, '1') + pin('passive', 0, -3.81, 90, '2')),
  lib('Device:Battery', pin('passive', 0, 5.08, 270, '1', '+') + pin('passive', 0, -5.08, 90, '2', '-')),
  lib('Connector_Generic:Conn_01x02', pin('passive', -5.08, 0, 0, '1', 'Pin_1') + pin('passive', -5.08, -2.54, 0, '2', 'Pin_2')),
  lib('power:GND', pin('power_in', 0, 0, 270, '1'), '(power)'),
  lib('power:+5V', pin('power_in', 0, 0, 90, '1'), '(power)'),
].join('\n');

let serial = 0;
const uuid = (): string => `00000000-0000-4000-8000-${String(++serial).padStart(12, '0')}`;
const font = '(effects (font (size 1.27 1.27)))';

export const symbol = (id: string, ref: string, value: string, [x, y]: At, angle = 0): string =>
  `(symbol (lib_id "${id}") (at ${x} ${y} ${angle}) (unit 1) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) (uuid "${uuid()}") (property "Reference" "${ref}" (at ${x} ${y} 0) ${font}) (property "Value" "${value}" (at ${x} ${y} 0) ${font}))`;

/** Línea con codos: un `wire` por tramo, como en KiCad. */
export const wire = (...points: readonly At[]): string =>
  points
    .slice(1)
    .map((b, i) => `(wire (pts (xy ${points[i]?.join(' ')}) (xy ${b.join(' ')})) (stroke (width 0) (type default)) (uuid "${uuid()}"))`)
    .join('\n');

export const junction = (at: At): string => `(junction (at ${at.join(' ')}) (diameter 0) (color 0 0 0 0) (uuid "${uuid()}"))`;
export const label = (kind: 'label' | 'global_label' | 'hierarchical_label', name: string, at: At): string =>
  `(${kind} "${name}"${kind === 'label' ? '' : ' (shape input)'} (at ${at.join(' ')} 0) ${font} (uuid "${uuid()}"))`;
export const subsheet = (name: string, file: string, at: At, pins: readonly (readonly [string, At])[]): string =>
  `(sheet (at ${at.join(' ')}) (size 20 20) (stroke (width 0) (type solid)) (fill (color 0 0 0 0)) (uuid "${uuid()}") (property "Sheetname" "${name}" (at ${at.join(' ')} 0) ${font}) (property "Sheetfile" "${file}" (at ${at.join(' ')} 0) ${font}) ${pins.map(([n, p]) => `(pin "${n}" input (at ${p.join(' ')} 180) (uuid "${uuid()}") ${font})`).join(' ')})`;

export const sheet = (title: string, ...items: readonly string[]): string =>
  `(kicad_sch (version 20250114) (generator "eeschema") (generator_version "9.0") (uuid "${uuid()}") (paper "A4") (title_block (title "${title}"))\n(lib_symbols\n${LIBS}\n)\n${items.join('\n')}\n(sheet_instances (path "/" (page "1"))))\n`;

/** Divisor de 9 V con 1 kΩ y 2 kΩ (6 V en SALIDA) y un conector, que el simulador no conoce. */
export const DIVIDER = sheet(
  'Divisor de KiCad',
  symbol('Device:Battery', 'BT1', '9V', [50.8, 50.8]),
  symbol('Device:R', 'R1', '1k', [76.2, 45.72], 90),
  symbol('Device:R', 'R2', '2k', [88.9, 55.88]),
  symbol('Connector_Generic:Conn_01x02', 'J1', 'Salida', [101.6, 52.07]),
  symbol('power:GND', '#PWR01', 'GND', [50.8, 59.69]),
  wire([50.8, 45.72], [72.39, 45.72]),
  wire([80.01, 45.72], [88.9, 45.72], [88.9, 52.07], [96.52, 52.07]),
  wire([96.52, 54.61], [96.52, 59.69], [88.9, 59.69], [50.8, 59.69], [50.8, 55.88]),
  junction([88.9, 52.07]),
  junction([88.9, 59.69]),
  junction([50.8, 59.69]),
  label('label', 'SALIDA', [88.9, 45.72]),
);
