import { formatEngineering, type ComponentDefinition, type SymbolShape } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import type Konva from 'konva';
import { circuitBounds, componentBounds, wirePath, type Rect, type Resolver } from '../../stores/circuit/geometry';

/** Margen alrededor del circuito en las imágenes, en unidades de rejilla. */
const MARGIN = 3;
/** Píxeles de la imagen PNG por píxel del lienzo a zoom 1. */
const PNG_RATIO = 2;
/** Lado máximo de un PNG, para no agotar la memoria del navegador. */
const PNG_MAX = 8000;

const esc = (s: string): string => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const n = (v: number): string => (Math.round(v * 100) / 100).toString();

export function displayValue(def: ComponentDefinition, inst: ComponentInstance): string | undefined {
  const prop = def.properties.find((p) => p.key === def.valueProperty);
  const value = prop ? (inst.props[prop.key] ?? prop.default) : undefined;
  if (value === undefined || !prop) return undefined;
  if (prop.type === 'number' && typeof value === 'number') return formatEngineering(value, prop.unit ?? '');
  return String(value);
}

function shapeSvg(shape: SymbolShape, px: number, ink: string): string {
  const pts = (p: readonly number[]): string => p.map((v) => n(v * px)).join(' ');
  switch (shape.type) {
    case 'line':
      return `<polyline points="${pts(shape.points)}"/>`;
    case 'polygon':
      return `<polygon points="${pts(shape.points)}"${shape.filled ? ` fill="${ink}"` : ''}/>`;
    case 'rect':
      return `<rect x="${n(shape.x * px)}" y="${n(shape.y * px)}" width="${n(shape.width * px)}" height="${n(shape.height * px)}"/>`;
    case 'circle':
      return `<circle cx="${n(shape.x * px)}" cy="${n(shape.y * px)}" r="${n(shape.radius * px)}"/>`;
    case 'text':
      return `<text x="${n(shape.x * px)}" y="${n(shape.y * px)}" font-size="${shape.size ?? 13}" fill="${ink}" stroke="none" text-anchor="middle" dominant-baseline="central">${esc(shape.text)}</text>`;
  }
}

/** Símbolo orientado de un componente con su referencia y su valor. */
function componentSvg(inst: ComponentInstance, def: ComponentDefinition, px: number, ink: string, valueInk: string): string[] {
  const t = `translate(${n(inst.position.x * px)} ${n(inst.position.y * px)}) rotate(${inst.rotation})${inst.flipped ? ' scale(-1 1)' : ''}`;
  const out = [`<g stroke="${ink}" transform="${t}">${def.symbol.shapes.map((s) => shapeSvg(s, px, ink)).join('')}</g>`];
  if (def.typeId === 'power.ground') return out;
  const box = componentBounds(inst, def);
  const horizontal = box.width >= box.height;
  const value = def.valueProperty === undefined ? undefined : displayValue(def, inst);
  const lx = horizontal ? (box.x + box.width / 2) * px : (box.x + box.width) * px + 6;
  const anchor = horizontal ? 'middle' : 'start';
  const refY = horizontal ? box.y * px - 6 : (box.y + box.height / 2) * px - 4;
  out.push(`<text x="${n(lx)}" y="${n(refY)}" font-size="11" font-weight="bold" fill="${ink}" stroke="none" text-anchor="${anchor}">${esc(inst.ref)}</text>`);
  if (value) {
    const valueY = horizontal ? (box.y + box.height) * px + 14 : (box.y + box.height / 2) * px + 11;
    out.push(`<text x="${n(lx)}" y="${n(valueY)}" font-size="11" fill="${valueInk}" stroke="none" text-anchor="${anchor}">${esc(value)}</text>`);
  }
  return out;
}

/**
 * Esquema en SVG con los mismos símbolos, cables, uniones, etiquetas, referencias y valores
 * que el lienzo, en tinta oscura sobre blanco, listo para documentos e informes.
 */
export function circuitSvg(circuit: Circuit, resolve: Resolver, px: number): string {
  const ink = '#1e293b';
  const valueInk = '#475569';
  const b = circuitBounds(circuit, resolve) ?? { x: 0, y: 0, width: 10, height: 10 };
  const view: Rect = { x: (b.x - MARGIN) * px, y: (b.y - MARGIN) * px, width: (b.width + 2 * MARGIN) * px, height: (b.height + 2 * MARGIN) * px };
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(view.x)} ${n(view.y)} ${n(view.width)} ${n(view.height)}" width="${n(view.width)}" height="${n(view.height)}" font-family="Inter, Arial, sans-serif">`,
    `<rect x="${n(view.x)}" y="${n(view.y)}" width="${n(view.width)}" height="${n(view.height)}" fill="#ffffff"/>`,
    `<g fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">`,
  ];
  for (const w of circuit.wires) {
    const path = wirePath(circuit, w, resolve);
    if (path) out.push(`<polyline stroke="${w.color ?? ink}" points="${path.map((p) => `${n(p.x * px)},${n(p.y * px)}`).join(' ')}"/>`);
  }
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (def) out.push(...componentSvg(inst, def, px, ink, valueInk));
  }
  for (const j of circuit.junctions) out.push(`<circle cx="${n(j.position.x * px)}" cy="${n(j.position.y * px)}" r="3.5" fill="${ink}" stroke="none"/>`);
  for (const l of circuit.labels) {
    out.push(`<text x="${n(l.position.x * px + 4)}" y="${n(l.position.y * px - 5)}" font-size="12" font-weight="bold" fill="#1d4ed8" stroke="none">${esc(l.name)}</text>`);
  }
  out.push('</g></svg>');
  return out.join('\n');
}

/**
 * Imagen PNG del circuito tal como se ve en el lienzo (esquema o realista, tema claro u
 * oscuro), sin la rejilla, a resolución doble y sin depender del zoom actual.
 */
export function stagePng(stage: Konva.Stage, circuit: Circuit, resolve: Resolver, px: number, background: string): string | null {
  const b = circuitBounds(circuit, resolve);
  if (!b) return null;
  const scale = stage.scaleX();
  const world: Rect = { x: (b.x - MARGIN) * px, y: (b.y - MARGIN) * px, width: (b.width + 2 * MARGIN) * px, height: (b.height + 2 * MARGIN) * px };
  const ratio = Math.min(PNG_RATIO, PNG_MAX / world.width, PNG_MAX / world.height) / scale;
  const grid = stage.findOne('.grid');
  grid?.hide();
  // El lienzo no dibuja las piezas que quedan lejos de lo que se ve; en la imagen van todas.
  const skipped = stage.findOne<Konva.Group>('.circuit')?.getChildren((node) => !node.visible()) ?? [];
  for (const node of skipped) node.show();
  try {
    const shot = stage.toCanvas({ x: world.x * scale + stage.x(), y: world.y * scale + stage.y(), width: world.width * scale, height: world.height * scale, pixelRatio: ratio });
    // Lienzo auxiliar fuera del documento: fondo del tema y encima la captura.
    const canvas = document.createElement('canvas');
    canvas.width = shot.width;
    canvas.height = shot.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(shot, 0, 0);
    return canvas.toDataURL('image/png');
  } finally {
    grid?.show();
    for (const node of skipped) node.hide();
  }
}

/** Descarga un archivo a partir de una URL de datos. */
export function downloadUrl(fileName: string, url: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
}
