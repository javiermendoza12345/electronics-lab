import type { GridPoint } from './types.js';

export type Rotation = 0 | 90 | 180 | 270;

/**
 * Orientación de un punto local del símbolo: espejo horizontal (si `flipped`) y después
 * giro horario de `rotation` grados, con el eje y hacia abajo. (`+ 0` evita el −0.)
 */
export function orient(p: GridPoint, rotation: Rotation, flipped: boolean): GridPoint {
  const x = flipped ? -p.x : p.x;
  const { y } = p;
  switch (rotation) {
    case 0:
      return { x: x + 0, y: y + 0 };
    case 90:
      return { x: -y + 0, y: x + 0 };
    case 180:
      return { x: -x + 0, y: -y + 0 };
    case 270:
      return { x: y + 0, y: -x + 0 };
  }
}
