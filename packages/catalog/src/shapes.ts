import type { SymbolShape } from '@elab/component-sdk';

/** Ayudas para dibujar símbolos en unidades de rejilla. */

export const line = (...points: number[]): SymbolShape => ({ type: 'line', points });

export const text = (x: number, y: number, value: string, size?: number): SymbolShape =>
  size === undefined ? { type: 'text', x, y, text: value } : { type: 'text', x, y, text: value, size };

/** Arco aproximado por una polilínea (Konva no necesita una primitiva de arco aparte). */
export function arc(cx: number, cy: number, r: number, fromDeg: number, toDeg: number, segments = 12): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / segments) * Math.PI) / 180;
    pts.push(round(cx + r * Math.cos(a)), round(cy + r * Math.sin(a)));
  }
  return pts;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Flecha: segmento con punta triangular rellena en (x2, y2). */
export function arrow(x1: number, y1: number, x2: number, y2: number, head = 0.35): SymbolShape[] {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p = (da: number): [number, number] => [round(x2 - head * Math.cos(a + da)), round(y2 - head * Math.sin(a + da))];
  return [line(x1, y1, x2, y2), { type: 'polygon', points: [x2, y2, ...p(0.5), ...p(-0.5)], filled: true }];
}
