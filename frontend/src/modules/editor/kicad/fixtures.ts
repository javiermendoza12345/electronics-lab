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

interface PadSpec {
  readonly n: string;
  readonly at: At;
  readonly net?: string;
  readonly name?: string;
}

/** Huella con sus pads (en el marco de la huella), su serigrafía y su contorno en la capa Fab. */
export const footprint = (id: string, ref: string, value: string, at: At, angle: number, pads: readonly PadSpec[], extra = ''): string => {
  const xs = pads.map((p) => p.at[0]);
  const ys = pads.map((p) => p.at[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
  return `(footprint "${id}" (layer "F.Cu") (uuid "${uuid()}") (at ${at.join(' ')} ${angle}) (property "Reference" "${ref}" (at 0 -2 ${angle}) (layer "F.SilkS") (uuid "${uuid()}") (effects (font (size 1 1) (thickness 0.15)))) (property "Value" "${value}" (at 0 2 ${angle}) (layer "F.Fab") (uuid "${uuid()}") (effects (font (size 1 1) (thickness 0.15)))) (path "/${uuid()}") (attr through_hole) (fp_rect (start ${x0} ${y0}) (end ${x1} ${y1}) (stroke (width 0.1) (type solid)) (fill none) (layer "F.Fab") (uuid "${uuid()}")) (fp_line (start ${x0} ${y0 - 0.3}) (end ${x1} ${y0 - 0.3}) (stroke (width 0.12) (type solid)) (layer "F.SilkS") (uuid "${uuid()}")) ${pads
    .map((p, i) => `(pad "${p.n}" thru_hole ${i === 0 ? 'rect' : 'circle'} (at ${p.at.join(' ')} ${angle}) (size 1.6 1.6) (drill 0.8) (layers "*.Cu" "*.Mask")${p.net ? ` (net 0 "${p.net}")` : ''}${p.name ? ` (pinfunction "${p.name}")` : ''} (pintype "passive") (uuid "${uuid()}"))`)
    .join(' ')} ${extra})`;
};
const track = (net: string, layer: string, ...points: readonly At[]): string =>
  points
    .slice(1)
    .map((b, i) => `(segment (start ${points[i]?.join(' ')}) (end ${b.join(' ')}) (width 0.5) (layer "${layer}") (net 0 "${net}") (uuid "${uuid()}"))`)
    .join('\n');
const rectangle = ([x0, y0]: At, [x1, y1]: At): string => `(pts (xy ${x0} ${y0}) (xy ${x1} ${y0}) (xy ${x1} ${y1}) (xy ${x0} ${y1}))`;

const LAYERS = '(layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user "F.Silkscreen") (7 "B.SilkS" user "B.Silkscreen") (1 "F.Mask" user) (3 "B.Mask" user) (25 "Edge.Cuts" user) (35 "F.Fab" user))';
const EDGE = '(gr_rect (start 100 100) (end 140 125) (stroke (width 0.1) (type default)) (fill none) (layer "Edge.Cuts"))';

/** Placa con lo que se le pase. Por nombre en KiCad 10 y por número (como aquí) hasta el 9. */
export const board = (items: readonly string[], options: { readonly version?: number; readonly edge?: string } = {}): string => {
  const { version = 20241229, edge = EDGE } = options;
  const text = items.join('\n');
  const nets = ['', ...new Set([...text.matchAll(/\(net 0 "([^"]+)"\)/g)].map((m) => m[1] as string))];
  const byName = version > 20250000;
  const code = (name: string): number => nets.indexOf(name);
  const body = text.replace(/\((segment|via)([^\n]*?)\(net 0 "([^"]+)"\)/g, (_, kind: string, rest: string, net: string) => `(${kind}${rest}(net ${byName ? `"${net}"` : code(net)})`).replace(/\(net 0 "([^"]+)"\)/g, (_, net: string) => (byName ? `(net "${net}")` : `(net ${code(net)} "${net}")`));
  return `(kicad_pcb (version ${version}) (generator "pcbnew") (generator_version "9.0") (general (thickness 1.6)) (paper "A4")\n${LAYERS}\n(setup (pad_to_mask_clearance 0))\n${byName ? '' : nets.map((n, i) => `(net ${i} "${n}")`).join(' ')}\n${body}\n${edge})\n`;
};

const GROUND_ZONE = (filled: boolean): string =>
  `(zone (net 0 "GND") (net_name "GND") (layer "B.Cu") (uuid "${uuid()}") (hatch edge 0.5) (connect_pads yes (clearance 0.3)) (min_thickness 0.25) (fill yes (thermal_gap 0.5) (thermal_bridge_width 0.5)) (polygon ${rectangle([103, 113], [139, 124])})${filled ? ` (filled_polygon (layer "B.Cu") ${rectangle([103, 113], [139, 124])})` : ''})`;

/** La placa de `DIVIDER`: dos pistas por arriba, tierra por abajo y sus cuatro piezas. */
export const dividerBoard = (options: { readonly version?: number; readonly edge?: string; readonly filled?: boolean; readonly more?: readonly string[] } = {}): string =>
  board(
    [
      footprint('Battery:Cable', 'BT1', '9V', [105, 110], 0, [{ n: '1', at: [0, 0], net: 'Net-(BT1-+)', name: '+' }, { n: '2', at: [0, 5], net: 'GND', name: '-' }]),
      footprint('Resistor_THT:R_Axial_DIN0207', 'R1', '1k', [112, 104], 0, [{ n: '1', at: [0, 0], net: 'Net-(BT1-+)' }, { n: '2', at: [10.16, 0], net: '/SALIDA' }]),
      // Girada: su patilla 2 queda debajo de la 1.
      footprint('Resistor_THT:R_Axial_DIN0207', 'R2', '2k', [126, 104], 270, [{ n: '1', at: [0, 0], net: '/SALIDA' }, { n: '2', at: [10.16, 0], net: 'GND' }]),
      footprint('Connector:PinHeader_1x02', 'J1', 'Salida', [134, 104], 0, [{ n: '1', at: [0, 0], net: '/SALIDA', name: 'Pin_1' }, { n: '2', at: [0, 2.54], net: 'GND', name: 'Pin_2' }]),
      track('Net-(BT1-+)', 'F.Cu', [105, 110], [105, 104], [112, 104]),
      track('/SALIDA', 'F.Cu', [122.16, 104], [126, 104], [134, 104]),
      track('GND', 'B.Cu', [134, 106.54], [134, 114]),
      GROUND_ZONE(options.filled ?? true),
      `(gr_text "Divisor" (at 115 122 0) (layer "F.SilkS") (uuid "${uuid()}") (effects (font (size 1.5 1.5) (thickness 0.2))))`,
      ...(options.more ?? []),
    ],
    options,
  );
