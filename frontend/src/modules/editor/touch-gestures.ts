import type { Viewport } from '../../stores/editor-store';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Lo que se usa de un evento de rueda. */
export interface WheelInput {
  readonly deltaX: number;
  readonly deltaY: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

export type WheelAction = { readonly type: 'zoom'; readonly factor: number } | { readonly type: 'pan'; readonly dx: number; readonly dy: number };

/** Un paso de rueda de ratón mueve más que esto; el pellizco del panel táctil, bastante menos. */
const PINCH_MAX_DELTA = 50;

/**
 * Qué hace la rueda sobre el lienzo: amplía, con Ctrl o sin él. Con Mayús, o con un gesto
 * lateral del panel táctil, desplaza. El navegador entrega el pellizco del panel táctil como
 * Ctrl+rueda con pasos muy pequeños (−100·ln de la ampliación), de ahí su propia ganancia.
 */
export function wheelAction(e: WheelInput): WheelAction {
  const ctrl = e.ctrlKey || e.metaKey;
  if (!ctrl && e.shiftKey) return e.deltaX === 0 ? { type: 'pan', dx: -e.deltaY, dy: 0 } : { type: 'pan', dx: -e.deltaX, dy: -e.deltaY };
  if (!ctrl && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return { type: 'pan', dx: -e.deltaX, dy: -e.deltaY };
  const gain = ctrl && Math.abs(e.deltaY) < PINCH_MAX_DELTA ? 0.01 : 0.0015;
  return { type: 'zoom', factor: Math.exp(-e.deltaY * gain) };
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
