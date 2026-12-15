import { pinKey, type Netlist } from '@elab/netlist';
import type { Circuit, WireEnd } from '@elab/schema';

/**
 * Relaciona cables y uniones con las redes de la netlist, para resaltar una red en el
 * lienzo. La netlist solo conoce pines; aquí se propaga a través de los cables.
 */
export interface Connectivity {
  readonly netOfWire: ReadonlyMap<string, string>;
  readonly netOfJunction: ReadonlyMap<string, string>;
  /** Número de conductores en cada pin (`comp:pin`) o unión (`j:id`), para dibujar puntos de conexión. */
  readonly degree: ReadonlyMap<string, number>;
}

const endKey = (e: WireEnd): string => ('junctionId' in e ? `j:${e.junctionId}` : pinKey(e.componentId, e.pinId));

export function connectivity(circuit: Circuit, netlist: Netlist): Connectivity {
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
  return { netOfWire, netOfJunction, degree };
}
