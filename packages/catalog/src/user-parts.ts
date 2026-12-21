import { defineComponent, type ComponentDefinition, type PinDef, type PropertyDef, type SymbolShape } from '@elab/component-sdk';
import type { LibraryPart, SymbolShapeData } from '@elab/schema';

/** Trazo del esquema → trazo del SDK (sin claves opcionales a undefined). */
function toShape(s: SymbolShapeData): SymbolShape {
  if (s.type === 'polygon') return s.filled === undefined ? { type: 'polygon', points: s.points } : { type: 'polygon', points: s.points, filled: s.filled };
  if (s.type === 'text') return s.size === undefined ? { type: 'text', x: s.x, y: s.y, text: s.text } : { type: 'text', x: s.x, y: s.y, text: s.text, size: s.size };
  return s;
}

/**
 * Piezas propias del usuario: se dibujan y se definen en la aplicación y viajan dentro del
 * proyecto (`project.library`). Aquí se convierten en definiciones del SDK para que el
 * editor y los motores las traten como cualquier otra pieza.
 */

export const USER_TYPE_PREFIX = 'user.';

export const isUserType = (typeId: string): boolean => typeId.startsWith(USER_TYPE_PREFIX);

/** Nombre del subcircuito envoltorio en la netlist de ngspice: único por tipo. */
export const wrapperName = (typeId: string): string => `ELAB_${typeId.slice(USER_TYPE_PREFIX.length).replace(/[^a-z0-9]/gi, '_')}`;

/**
 * Subcircuito envoltorio de una pieza SPICE. El `.subckt` del fabricante y sus modelos
 * quedan DENTRO del envoltorio, así son locales: dos piezas con un `.model` del mismo
 * nombre no chocan. Los parámetros de la pieza pasan al subcircuito original.
 */
export function wrapSpicePart(part: LibraryPart): string {
  if (part.model.kind !== 'spice') throw new Error(`${part.name} no es una pieza SPICE`);
  const name = wrapperName(part.typeId);
  const ports = part.model.ports.map((_, i) => `p${i + 1}`);
  const header = part.params.length > 0 ? ` params: ${part.params.map((p) => `${p.key}=${p.default}`).join(' ')}` : '';
  const pass = part.params.length > 0 ? ` ${part.params.map((p) => `${p.key}={${p.key}}`).join(' ')}` : '';
  return [`.subckt ${name} ${ports.join(' ')}${header}`, `X1 ${ports.join(' ')} ${part.model.subckt}${pass}`, part.model.text.trim(), `.ends ${name}`].join('\n');
}

/** Definición del SDK de una pieza propia. Lanza si la pieza no es válida. */
export function partDefinition(part: LibraryPart): ComponentDefinition {
  const pins: PinDef[] = part.pins.map((p) => ({ id: p.id, label: p.label || p.id, kind: 'passive', position: p.position }));
  const properties: PropertyDef[] = part.params.map((p) => ({ key: p.key, label: p.label, type: 'number', default: p.default, ...(p.unit ? { unit: p.unit } : {}) }));
  const models =
    part.model.kind === 'spice'
      ? { ngspice: { kind: 'analog', element: 'SUBCKT', subckt: wrapperName(part.typeId), definition: wrapSpicePart(part), ports: part.model.ports } }
      : { ngspice: { kind: 'analog', element: 'BLOCK' }, mna: { kind: 'analog', element: 'BLOCK' } };
  return defineComponent({
    typeId: part.typeId,
    version: part.version,
    name: part.name,
    category: 'custom',
    refPrefix: part.refPrefix,
    pins,
    properties,
    ...(properties[0] ? { valueProperty: properties[0].key } : {}),
    symbol: { width: part.symbol.width, height: part.symbol.height, shapes: part.symbol.shapes.map(toShape) },
    models,
    connectionRules: pins.map((p) => ({ pinId: p.id, optional: true })),
    docs: { description: part.description || (part.model.kind === 'spice' ? `Pieza propia con el modelo SPICE ${part.model.subckt}.` : 'Bloque reutilizable.') },
  });
}

/**
 * Puerto de bloque: marca, dentro de un circuito, cada conexión con el exterior de un
 * bloque reutilizable. Al crear el bloque, cada puerto se convierte en un pin con su nombre.
 */
export const blockPort = defineComponent({
  typeId: 'custom.block-port',
  version: 1,
  name: 'Puerto de bloque',
  category: 'custom',
  refPrefix: 'P',
  pins: [{ id: 'P', label: 'Puerto', kind: 'passive', position: { x: 0, y: 0 } }],
  properties: [{ key: 'name', label: 'Nombre del puerto', type: 'string', default: 'IN', maxLength: 16 }],
  valueProperty: 'name',
  symbol: { width: 4, height: 2, shapes: [{ type: 'line', points: [0, 0, 1, 0] }, { type: 'polygon', points: [1, 0, 1.8, -0.8, 4, -0.8, 4, 0.8, 1.8, 0.8], filled: false }] },
  models: { ngspice: { kind: 'analog', element: 'PORT' }, mna: { kind: 'analog', element: 'PORT' } },
  connectionRules: [{ pinId: 'P', optional: true }],
  docs: {
    description:
      'Conexión de un bloque reutilizable con el exterior. Pon uno por cada entrada o salida, dales nombre (VIN, VOUT, GND…), selecciona el circuito y elige «Crear bloque con la selección»: cada puerto será un pin del bloque.',
  },
});
