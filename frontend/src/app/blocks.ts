import type { Circuit, ComponentInstance, LibraryPart, NetLabel, Wire, WireEnd } from '@elab/schema';
import { t } from './i18n';

/**
 * Bloques reutilizables. Un bloque es un circuito con «puertos de bloque» que se coloca
 * como una sola pieza. Antes de simular, cada bloque se sustituye por su circuito
 * (aplanado): así todos los motores (ngspice, MNA, digital, tiempo real) lo entienden sin
 * saber qué es un bloque. El bloque sigue en el circuito, con sus pines unidos a los
 * puertos de dentro, para que las lecturas de sus pines y la netlist tengan sentido.
 */

export const PORT_TYPE = 'custom.block-port';
/** Profundidad máxima de bloques dentro de bloques. */
export const MAX_BLOCK_DEPTH = 8;
const GROUND_LABELS = new Set(['GND', '0']);

/** Nombre de cada puerto de un circuito (el que verá el bloque como pin). */
export const portName = (inst: ComponentInstance): string => String(inst.props['name'] ?? 'IN');

/** Identificador de pin válido para el nombre de un puerto. */
export const portPinId = (name: string): string => name.replace(/[^A-Za-z0-9_+-]/g, '').slice(0, 16) || 'P';

export class BlockError extends Error {
  override readonly name = 'BlockError';
}

/**
 * El circuito con cada bloque sustituido por su contenido. Las piezas de dentro llevan
 * id `bloque~pieza` y referencia `X1.R1`; sus etiquetas de red quedan dentro del bloque
 * (`X1/VCC`), salvo las de tierra, que son la tierra común. Devuelve el mismo objeto si no
 * hay bloques.
 */
export function expandBlocks(circuit: Circuit, lookup: (typeId: string) => LibraryPart | undefined): Circuit {
  if (!circuit.components.some((c) => lookup(c.typeId)?.model.kind === 'block')) return circuit;
  const out: Circuit = { components: [], wires: [], junctions: [], labels: [] };
  const comps = out.components as ComponentInstance[];
  const wires = out.wires as Wire[];
  const junctions = out.junctions as Circuit['junctions'][number][];
  const labels = out.labels as NetLabel[];

  const visit = (c: Circuit, prefix: string, refPrefix: string, labelPrefix: string, stack: readonly string[]): void => {
    const id = (x: string): string => `${prefix}${x}`;
    const end = (e: WireEnd): WireEnd => ('junctionId' in e ? { junctionId: id(e.junctionId) } : { componentId: id(e.componentId), pinId: e.pinId });
    for (const inst of c.components) {
      comps.push({ ...inst, id: id(inst.id), ref: `${refPrefix}${inst.ref}` });
      const part = lookup(inst.typeId);
      if (part?.model.kind !== 'block') continue;
      if (stack.includes(part.typeId)) throw new BlockError(t('El bloque {0} se contiene a sí mismo.', { 0: part.name }));
      if (stack.length >= MAX_BLOCK_DEPTH) throw new BlockError(t('Hay más de {0} bloques uno dentro de otro.', { 0: MAX_BLOCK_DEPTH }));
      const inner = part.model.circuit;
      const innerPrefix = `${id(inst.id)}~`;
      visit(inner, innerPrefix, `${refPrefix}${inst.ref}.`, `${labelPrefix}${inst.ref}/`, [...stack, part.typeId]);
      // Cada pin del bloque se une con un cable a los puertos de dentro del mismo nombre.
      for (const port of inner.components.filter((x) => x.typeId === PORT_TYPE)) {
        const pinId = portPinId(portName(port));
        if (!part.pins.some((p) => p.id === pinId)) continue;
        wires.push({ id: `${innerPrefix}~port~${port.id}`, from: { componentId: id(inst.id), pinId }, to: { componentId: `${innerPrefix}${port.id}`, pinId: 'P' }, points: [] });
      }
    }
    for (const w of c.wires) wires.push({ ...w, id: id(w.id), from: end(w.from), to: end(w.to) });
    for (const j of c.junctions) junctions.push({ ...j, id: id(j.id) });
    for (const l of c.labels) labels.push({ ...l, id: id(l.id), name: GROUND_LABELS.has(l.name) ? l.name : `${labelPrefix}${l.name}`, attachedTo: end(l.attachedTo) });
  };
  visit(circuit, '', '', '', []);
  return out;
}

/** Puertos de un fragmento de circuito, en orden de colocación, sin nombres repetidos. */
export function blockPorts(circuit: Circuit): string[] {
  const names: string[] = [];
  for (const c of circuit.components) {
    if (c.typeId !== PORT_TYPE) continue;
    const name = portName(c);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Bloque nuevo a partir de un trozo de circuito con sus puertos. */
export function blockFromCircuit(fragment: Circuit, info: { readonly typeId: string; readonly name: string; readonly refPrefix: string; readonly description: string }, box: (name: string, labels: readonly string[]) => Pick<LibraryPart, 'pins' | 'symbol'>): LibraryPart {
  const ports = blockPorts(fragment);
  if (ports.length === 0) throw new BlockError(t('La selección no tiene ningún «Puerto de bloque»: pon uno en cada entrada y salida.'));
  const ids = ports.map(portPinId);
  if (new Set(ids).size !== ids.length) throw new BlockError(t('Dos puertos tienen nombres que se confunden; usa nombres distintos (letras, números, _ + -).'));
  const symbol = box(info.name, ports);
  // Los pines del bloque se llaman como los puertos.
  const pins = symbol.pins.map((p, i) => ({ ...p, id: ids[i] ?? p.id, label: ports[i] ?? p.label }));
  // El circuito interior se guarda sin grupos del editor ni piezas sueltas fuera de lugar.
  const circuit: Circuit = { ...fragment, components: fragment.components.map(({ group: _g, ...c }) => c) };
  return { ...info, version: 1, params: [], pins, symbol: symbol.symbol, model: { kind: 'block', circuit } };
}
