import type { Netlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { t } from '../../app/i18n';
import { CONDUCTOR_COLOR, conductors } from '../installation';

/** Colores de cable que se pueden elegir, como los de un juego de cables de protoboard. */
export const WIRE_COLORS: readonly { readonly name: string; readonly value: string }[] = [
  { name: t('Rojo'), value: '#dc2626' },
  { name: t('Negro'), value: '#1f2937' },
  { name: t('Azul'), value: '#2563eb' },
  { name: t('Verde'), value: '#16a34a' },
  { name: t('Amarillo'), value: '#eab308' },
  { name: t('Naranja'), value: '#f97316' },
  { name: t('Morado'), value: '#9333ea' },
  { name: t('Blanco'), value: '#e5e7eb' },
];

const RED = '#dc2626';
const BLACK = '#1f2937';
/** Colores para las señales: ni rojo ni negro, que se reservan para alimentación y tierra. */
const SIGNAL = ['#2563eb', '#16a34a', '#eab308', '#f97316', '#9333ea', '#0891b2', '#db2777'] as const;

/** Retornos de apagador y cables de control: ninguno de los colores de fase, neutro o tierra. */
const RETURNS = ['#f97316', '#9333ea', '#eab308', '#0891b2', '#db2777'] as const;

/** Pines que llevan la tensión de alimentación positiva. */
const SUPPLY_PINS = /^(VCC|VDD|VIN|5V|3V3|\+5V)$/i;

/**
 * Color automático de cada red en la vista realista, como se cablea en la práctica: negro
 * para tierra, rojo para la alimentación y un color distinto para cada señal. En una instalación
 * eléctrica, los de sus conductores: fases negra, roja y azul, neutro gris y tierra verde.
 */
export function autoNetColors(circuit: Circuit, netlist: Netlist): Map<string, string> {
  const typeOf = new Map(circuit.components.map((c) => [c.id, c.typeId]));
  const out = new Map<string, string>();
  const mains = conductors(circuit.components, netlist);
  const signals = mains.size > 0 ? RETURNS : SIGNAL;
  let signal = 0;
  for (const net of netlist.nets) {
    const supply = net.pins.some((p) => SUPPLY_PINS.test(p.pinId) || (p.pinId === '+' && typeOf.get(p.componentId)?.startsWith('power.') === true));
    const ground = net.isGround || net.pins.some((p) => p.pinId === 'GND' || (p.pinId === '-' && typeOf.get(p.componentId)?.startsWith('power.') === true));
    const conductor = mains.get(net.id);
    if (conductor) out.set(net.id, CONDUCTOR_COLOR[conductor]);
    else if (ground) out.set(net.id, BLACK);
    else if (supply) out.set(net.id, RED);
    else out.set(net.id, signals[signal++ % signals.length] ?? SIGNAL[0]);
  }
  return out;
}

/**
 * Trazado SVG de un cable con las esquinas redondeadas (radio de hasta `radius`, sin pasar
 * de la mitad de cada tramo), para que los cables de la vista realista parezcan flexibles.
 */
export function roundedPath(points: readonly number[], radius: number): string {
  const n = points.length / 2;
  if (n < 2) return '';
  const pt = (i: number): [number, number] => [points[2 * i] ?? 0, points[2 * i + 1] ?? 0];
  const [x0, y0] = pt(0);
  let d = `M ${x0} ${y0}`;
  for (let i = 1; i < n - 1; i++) {
    const [px, py] = pt(i - 1);
    const [cx, cy] = pt(i);
    const [nx, ny] = pt(i + 1);
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    if (r < 0.5 || l1 === 0 || l2 === 0) {
      d += ` L ${cx} ${cy}`;
      continue;
    }
    const ax = cx - ((cx - px) / l1) * r;
    const ay = cy - ((cy - py) / l1) * r;
    const bx = cx + ((nx - cx) / l2) * r;
    const by = cy + ((ny - cy) / l2) * r;
    d += ` L ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
  }
  const [lx, ly] = pt(n - 1);
  return `${d} L ${lx} ${ly}`;
}
