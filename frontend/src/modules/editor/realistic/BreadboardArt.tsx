import { BREADBOARD_COLUMNS } from '@elab/catalog';
import type Konva from 'konva';
import { Group, Line, Rect, Shape, Text } from 'react-konva';
import type { Art, Bounds } from './art-kit';

/**
 * Protoboard de 400 puntos con aspecto real: placa blanca, raíles con franja roja (+) y
 * azul (−), canal central y agujeros cuadrados con su contacto metálico. Los agujeros
 * están exactamente donde el símbolo pone los pines (una unidad de rejilla entre sí), así
 * que una pata que cae sobre uno queda insertada en esa tira.
 */

const LAST = BREADBOARD_COLUMNS - 1;
const TOP_ROWS = ['a', 'b', 'c', 'd', 'e'] as const;
const BOTTOM_ROWS = ['f', 'g', 'h', 'i', 'j'] as const;
/** Filas de agujeros (y de rejilla): raíles arriba, tiras a–e, tiras f–j, raíles abajo. */
const HOLE_ROWS = [0, 1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16] as const;
const RED = '#dc2626';
const BLUE = '#2563eb';

/** Todos los agujeros en un solo trazo: 400 rectángulos sueltos harían lento el lienzo. */
function holes(u: number) {
  const side = 0.42 * u;
  return (ctx: Konva.Context) => {
    ctx.beginPath();
    for (const y of HOLE_ROWS) for (let x = 0; x <= LAST; x++) ctx.rect(x * u - side / 2, y * u - side / 2, side, side);
    ctx.fillStyle = '#3f3f46';
    ctx.fill();
    // Brillo del contacto metálico en el fondo del agujero.
    ctx.beginPath();
    const s = side * 0.42;
    for (const y of HOLE_ROWS) for (let x = 0; x <= LAST; x++) ctx.rect(x * u - s / 2, y * u - s / 2 + side * 0.12, s, s * 0.5);
    ctx.fillStyle = '#a1a1aa';
    ctx.fill();
  };
}

export const Breadboard: Art = ({ u }) => {
  const x0 = -2;
  const width = BREADBOARD_COLUMNS + 2.5;
  const label = (x: number, y: number, text: string, color = '#71717a') => (
    <Text key={`${text}@${x},${y}`} x={(x - 0.6) * u} y={(y - 0.32) * u} width={1.2 * u} align="center" text={text} fontSize={0.62 * u} fontStyle="bold" fill={color} listening={false} />
  );
  const numbers = Array.from({ length: BREADBOARD_COLUMNS }, (_, i) => i + 1).filter((c) => c === 1 || c % 5 === 0);
  return (
    <Group listening={false}>
      {/* Placa con un leve relieve y sombra. */}
      <Rect
        x={x0 * u}
        y={-1 * u}
        width={width * u}
        height={18 * u}
        cornerRadius={0.5 * u}
        fillLinearGradientStartPoint={{ x: 0, y: -u }}
        fillLinearGradientEndPoint={{ x: 0, y: 17 * u }}
        fillLinearGradientColorStops={[0, '#fafaf9', 0.5, '#f1f0ec', 1, '#e7e5e0']}
        stroke="#d6d3d1"
        strokeWidth={1}
        shadowColor="#000000"
        shadowBlur={8}
        shadowOpacity={0.25}
        shadowOffsetY={2}
      />
      {/* Separación de los bloques de raíles. */}
      <Line points={[x0 * u, 2.1 * u, (x0 + width) * u, 2.1 * u]} stroke="#e2e0db" strokeWidth={0.12 * u} />
      <Line points={[x0 * u, 13.9 * u, (x0 + width) * u, 13.9 * u]} stroke="#e2e0db" strokeWidth={0.12 * u} />
      {/* Franjas de los raíles: azul junto a −, roja junto a +. */}
      {[
        [-0.55, BLUE],
        [1.55, RED],
        [14.45, RED],
        [16.55, BLUE],
      ].map(([y, color]) => (
        <Line key={String(y)} points={[-0.6 * u, Number(y) * u, (LAST + 0.6) * u, Number(y) * u]} stroke={String(color)} strokeWidth={0.13 * u} lineCap="round" />
      ))}
      {label(-1.2, 0, '−', BLUE)}
      {label(-1.2, 1, '+', RED)}
      {label(-1.2, 15, '+', RED)}
      {label(-1.2, 16, '−', BLUE)}
      {label(LAST + 1.1, 0, '−', BLUE)}
      {label(LAST + 1.1, 1, '+', RED)}
      {label(LAST + 1.1, 15, '+', RED)}
      {label(LAST + 1.1, 16, '−', BLUE)}
      {/* Canal central: aquí se asienta un circuito integrado DIP. */}
      <Rect x={-0.6 * u} y={7.62 * u} width={(LAST + 1.2) * u} height={0.76 * u} cornerRadius={0.2 * u} fill="#d6d3cd" stroke="#c4c1ba" strokeWidth={0.6} />
      <Shape sceneFunc={holes(u)} listening={false} />
      {[...TOP_ROWS.map((r, i) => [r, 3 + i] as const), ...BOTTOM_ROWS.map((r, i) => [r, 9 + i] as const)].flatMap(([r, y]) => [label(-1.2, y, r), label(LAST + 1.1, y, r)])}
      {numbers.flatMap((c) => [label(c - 1, 2.05, String(c)), label(c - 1, 13.95, String(c))])}
    </Group>
  );
};

export const BREADBOARD_BOUNDS: Bounds = [-2, -1, BREADBOARD_COLUMNS + 2.5, 18];
