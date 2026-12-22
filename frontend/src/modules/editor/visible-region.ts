import { rectContains, type Rect } from '../../stores/circuit/geometry';
import type { Viewport } from '../../stores/editor-store';

/**
 * Zona del esquema que se dibuja: lo visible y un margen alrededor. Con el margen,
 * desplazarse un poco no obliga a decidir otra vez qué piezas entran.
 */

/** Margen por cada lado, como fracción de lo visible. */
const MARGIN = 0.25;
/** Al acercarse, la zona se recorta cuando es así de grande respecto a la que haría falta. */
const MAX_EXCESS = 1.5;

/** Parte del esquema que se ve, en unidades de rejilla. */
export function viewRect(view: Viewport, size: { readonly width: number; readonly height: number }, gridPx: number): Rect {
  const px = view.scale * gridPx;
  return { x: -view.x / px, y: -view.y / px, width: size.width / px, height: size.height / px };
}

/** La zona anterior mientras siga cubriendo lo visible sin sobrar demasiado; si no, una nueva. */
export function nextRegion(previous: Rect | null, visible: Rect): Rect {
  const width = visible.width * (1 + 2 * MARGIN);
  const height = visible.height * (1 + 2 * MARGIN);
  if (previous && rectContains(previous, visible) && previous.width <= width * MAX_EXCESS && previous.height <= height * MAX_EXCESS) return previous;
  return { x: visible.x - visible.width * MARGIN, y: visible.y - visible.height * MARGIN, width, height };
}
