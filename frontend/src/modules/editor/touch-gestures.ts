import type { Viewport } from '../../stores/editor-store';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Posición de dos dedos sobre el lienzo, en píxeles de pantalla. */
export type TouchPair = readonly [ScreenPoint, ScreenPoint];

const mid = ([a, b]: TouchPair): ScreenPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const span = ([a, b]: TouchPair): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Vista tras pellizcar: la escala crece en proporción a la separación de los dedos y el
 * punto del circuito que estaba entre los dos dedos al empezar sigue entre ellos.
 * Se calcula siempre desde el inicio del gesto, así no se acumula error.
 */
export function pinchViewport(start: Viewport, from: TouchPair, to: TouchPair, clamp: (scale: number) => number): Viewport {
  const d0 = span(from);
  const ratio = d0 > 1 ? span(to) / d0 : 1;
  const scale = clamp(start.scale * ratio);
  const c0 = mid(from);
  const c1 = mid(to);
  const world = { x: (c0.x - start.x) / start.scale, y: (c0.y - start.y) / start.scale };
  return { scale, x: c1.x - world.x * scale, y: c1.y - world.y * scale };
}
