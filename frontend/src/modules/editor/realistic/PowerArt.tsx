import { Group, Line, Path, Rect } from 'react-konva';
import { CHIP_BODY, Chip, Label, Lead, prop, verticalGradient, type Art, type Bounds } from './art-kit';

/** Dibujos del control de potencia (tiristor, triac, optoacopladores) y de la energía (batería y panel solar). */

/** Modelos pequeños, en cápsula TO-92; los demás van en TO-220. */
const SMALL = new Set(['2N5064', 'MAC97A8']);

const METAL = [0, '#e5e7eb', 0.5, '#cbd5e1', 1, '#94a3b8'] as const;

/** Patillas de un tiristor: de los pines del símbolo a las tres del encapsulado. */
function PowerLeads({ u }: { readonly u: number }) {
  return (
    <>
      <Lead points={[0, 0, 1.4, 0, 2.2, -0.6]} u={u} />
      <Lead points={[6, 0, 3, 0, 3, -0.6]} u={u} />
      <Lead points={[5, 2, 5, 1, 3.8, 1, 3.8, -0.6]} u={u} />
    </>
  );
}

const Thyristor: Art = ({ inst, def, u }) => {
  const model = String(prop(inst, def, 'model'));
  if (SMALL.has(model)) {
    return (
      <Group listening={false}>
        <PowerLeads u={u} />
        <Path data={`M ${1.6 * u} ${-0.5 * u} L ${1.6 * u} ${-2 * u} A ${1.4 * u} ${1.1 * u} 0 0 1 ${4.4 * u} ${-2 * u} L ${4.4 * u} ${-0.5 * u} Z`} {...verticalGradient(-3.1, -0.5, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
        <Label cx={3} cy={-1.5} text={model} size={0.5} u={u} fill="#e4e4e7" bold />
      </Group>
    );
  }
  return (
    <Group listening={false}>
      <PowerLeads u={u} />
      <Path
        data={`M ${1.2 * u} ${-2.6 * u} L ${1.2 * u} ${-4.4 * u} L ${4.8 * u} ${-4.4 * u} L ${4.8 * u} ${-2.6 * u} Z M ${3.4 * u} ${-3.6 * u} A ${0.4 * u} ${0.4 * u} 0 1 0 ${2.6 * u} ${-3.6 * u} A ${0.4 * u} ${0.4 * u} 0 1 0 ${3.4 * u} ${-3.6 * u} Z`}
        fillRule="evenodd"
        {...verticalGradient(-4.4, -2.6, u, METAL)}
        stroke="#64748b"
        strokeWidth={0.6}
      />
      <Rect x={1.2 * u} y={-2.8 * u} width={3.6 * u} height={2.3 * u} cornerRadius={0.12 * u} {...verticalGradient(-2.8, -0.5, u, CHIP_BODY)} stroke="#000" strokeWidth={0.6} />
      <Label cx={3} cy={-1.6} text={model} size={0.65} u={u} fill="#e4e4e7" bold />
    </Group>
  );
};

/** Optoacoplador: DIP con sus cuatro patillas útiles. */
const opto = (labelOf: (model: string) => string): Art =>
  function OptoArt({ inst, def, u }) {
    return <Chip u={u} spec={{ x: 1.6, y: 0.8, w: 4.8, h: 2.4, label: labelOf(String(prop(inst, def, 'model') ?? '')), leads: [[0, 0, 2.2, 0, 2.2, 0.8], [0, 4, 2.2, 4, 2.2, 3.2], [8, 0, 5.8, 0, 5.8, 0.8], [8, 4, 5.8, 4, 5.8, 3.2]] }} />;
  };

const BATTERY_COLOR: Readonly<Record<string, string>> = { AA: '#b45309', AAA: '#b45309', Pila: '#1d4ed8', Botón: '#94a3b8', 'Li-ion': '#15803d', 'Plomo-ácido': '#334155' };

const levelColor = (charge: number): string => (charge > 0.5 ? '#22c55e' : charge > 0.2 ? '#f59e0b' : '#ef4444');

/** Batería con un indicador de la carga que le queda. */
const Battery: Art = ({ inst, def, u, live }) => {
  const type = String(prop(inst, def, 'type'));
  const charge = Math.min(1, Math.max(0, live?.charge ?? Number(prop(inst, def, 'charge')) / 100));
  const color = BATTERY_COLOR[type.split(' ')[0] ?? ''] ?? '#1d4ed8';
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 0, 1]} u={u} />
      <Lead points={[0, 5.2, 0, 6]} u={u} />
      <Rect x={-0.4 * u} y={0.75 * u} width={0.8 * u} height={0.4 * u} cornerRadius={0.1 * u} fill="#d1d5db" stroke="#64748b" strokeWidth={0.5} />
      <Rect x={-1.2 * u} y={1.1 * u} width={2.4 * u} height={4.1 * u} cornerRadius={0.25 * u} fill="#1f2937" stroke="#000" strokeWidth={0.6} />
      <Rect x={-1.2 * u} y={1.1 * u} width={2.4 * u} height={1.05 * u} cornerRadius={[0.25 * u, 0.25 * u, 0, 0]} fill={color} />
      <Label cx={0} cy={1.65} text="+" size={0.8} u={u} fill="#fff" bold />
      <Rect x={-0.65 * u} y={2.4 * u} width={1.3 * u} height={1.9 * u} cornerRadius={0.1 * u} fill="#0b0f14" stroke="#6b7280" strokeWidth={0.6} />
      <Rect x={-0.55 * u} y={(2.5 + 1.7 * (1 - charge)) * u} width={1.1 * u} height={1.7 * charge * u} fill={levelColor(charge)} />
      <Label cx={0} cy={3.35} text={`${Math.round(charge * 100)}%`} size={0.45} u={u} fill="#fff" bold />
      <Label cx={0} cy={4.75} text="–" size={0.7} u={u} fill="#e5e7eb" bold />
    </Group>
  );
};

/** Panel solar: células azules con sus pistas, más claras cuanta más luz reciben. */
const SolarPanel: Art = ({ inst, def, u }) => {
  const light = Math.min(1, Math.max(0, Number(prop(inst, def, 'irradiance')) / 1000));
  const [x, y, w, h] = [-2, 0.8, 4, 4.4];
  return (
    <Group listening={false}>
      <Lead points={[0, 0, 0, 1]} u={u} />
      <Lead points={[0, 5, 0, 6]} u={u} />
      <Rect x={x * u} y={y * u} width={w * u} height={h * u} cornerRadius={0.12 * u} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.8} />
      <Rect x={(x + 0.2) * u} y={(y + 0.2) * u} width={(w - 0.4) * u} height={(h - 0.4) * u} {...verticalGradient(y, y + h, u, [0, '#1d4ed8', 1, '#172554'])} />
      <Rect x={(x + 0.2) * u} y={(y + 0.2) * u} width={(w - 0.4) * u} height={(h - 0.4) * u} fill="#93c5fd" opacity={0.35 * light} />
      {[1, 2].map((i) => (
        <Line key={`v${i}`} points={[(x + 0.2 + 1.2 * i) * u, (y + 0.2) * u, (x + 0.2 + 1.2 * i) * u, (y + h - 0.2) * u]} stroke="#e2e8f0" strokeWidth={0.08 * u} />
      ))}
      {[1, 2, 3].map((i) => (
        <Line key={`h${i}`} points={[(x + 0.2) * u, (y + 0.2 + i) * u, (x + w - 0.2) * u, (y + 0.2 + i) * u]} stroke="#e2e8f0" strokeWidth={0.08 * u} />
      ))}
      <Label cx={0.45} cy={0.35} text="+" size={0.6} u={u} fill="#ef4444" bold />
      <Label cx={0.45} cy={5.6} text="–" size={0.6} u={u} fill="#64748b" bold />
    </Group>
  );
};

export const POWER_ARTS: Readonly<Record<string, Art>> = {
  'semiconductor.thyristor': Thyristor,
  'semiconductor.triac': Thyristor,
  'semiconductor.optocoupler': opto(() => 'PC817'),
  'semiconductor.optotriac': opto((model) => model.split(' ')[0] ?? ''),
  'power.battery': Battery,
  'power.solar-panel': SolarPanel,
};

export const POWER_BOUNDS: Readonly<Record<string, Bounds>> = {
  'semiconductor.thyristor': [0, -4.5, 6, 6.6],
  'semiconductor.triac': [0, -4.5, 6, 6.6],
  'semiconductor.optocoupler': [0, -0.2, 8, 4.4],
  'semiconductor.optotriac': [0, -0.2, 8, 4.4],
  'power.battery': [-1.3, 0, 2.6, 6],
  'power.solar-panel': [-2.1, 0, 4.2, 6],
};
