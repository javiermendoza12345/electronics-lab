import { pinKey, type Netlist } from '@elab/netlist';
import type { Circuit, WireEnd } from '@elab/schema';
import { autoNetColors } from './wire-style';

/**
 * Relaciona cables y uniones con las redes de la netlist, para resaltar una red en el
 * lienzo. La netlist solo conoce pines; aquí se propaga a través de los cables.
 */
export interface Connectivity {
  readonly netOfWire: ReadonlyMap<string, string>;
  readonly netOfJunction: ReadonlyMap<string, string>;
  /** Número de conductores en cada pin (`comp:pin`) o unión (`j:id`), para dibujar puntos de conexión. */
  readonly degree: ReadonlyMap<string, number>;
  /** Color automático de cada cable en la vista realista (según su red). */
  readonly autoColor: ReadonlyMap<string, string>;
}

const endKey = (e: WireEnd): string => ('junctionId' in e ? `j:${e.junctionId}` : pinKey(e.componentId, e.pinId));

/**
 * `sockets` son los componentes zócalo (protoboard): un pin sin cables que comparte red con
 * uno de sus agujeros está insertado en él, y cuenta como conectado.
 */
export function connectivity(circuit: Circuit, netlist: Netlist, sockets: ReadonlySet<string> = new Set()): Connectivity {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let root = k;
    for (let up = parent.get(root); up !== undefined && up !== root; up = parent.get(root)) root = up;
    parent.set(k, root);
    return root;
  };
  const union = (a: string, b: string): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const degree = new Map<string, number>();
  const bump = (k: string): void => {
    degree.set(k, (degree.get(k) ?? 0) + 1);
  };
  for (const w of circuit.wires) {
    const a = endKey(w.from);
    const b = endKey(w.to);
    union(a, b);
    bump(a);
    bump(b);
  }
  for (const l of circuit.labels) find(endKey(l.attachedTo));
  if (sockets.size > 0) {
    for (const net of netlist.nets) {
      if (!net.pins.some((p) => sockets.has(p.componentId))) continue;
      for (const p of net.pins) {
        const k = pinKey(p.componentId, p.pinId);
        if (!sockets.has(p.componentId) && !degree.has(k)) bump(k);
      }
    }
  }

  const netOfRoot = new Map<string, string>();
  for (const [pin, net] of netlist.netOfPin) netOfRoot.set(find(pin), net);

  const netOfWire = new Map<string, string>();
  for (const w of circuit.wires) {
    const net = netOfRoot.get(find(endKey(w.from)));
    if (net !== undefined) netOfWire.set(w.id, net);
  }
  const netOfJunction = new Map<string, string>();
  for (const j of circuit.junctions) {
    const net = netOfRoot.get(find(`j:${j.id}`));
    if (net !== undefined) netOfJunction.set(j.id, net);
  }
  const netColor = autoNetColors(circuit, netlist);
  const autoColor = new Map<string, string>();
  for (const [wire, net] of netOfWire) {
    const color = netColor.get(net);
    if (color) autoColor.set(wire, color);
  }
  return { netOfWire, netOfJunction, degree, autoColor };
}
