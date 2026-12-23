import { GROUND, type AnalogCircuit, type Element } from '@elab/analog';

/** Tramo del circuito por el que puede pasar corriente entre dos redes. */
export interface Edge {
  readonly a: string;
  readonly b: string;
  readonly componentId: string;
  readonly element?: Element;
  /** Solo conduce de `a` hacia `b` (diodos). */
  readonly oneWay?: boolean;
}

/** Por encima de esto una resistencia es un interruptor abierto en tiempo real. */
export const OPEN_OHMS = 1e9;

/** Tramos que conducen corriente continua. Los condensadores no aparecen. */
export function conductingEdges(circuit: AnalogCircuit): Edge[] {
  const out: Edge[] = [];
  const add = (element: Element, a: string, b: string, oneWay = false): void => void out.push({ a, b, componentId: element.componentId, element, oneWay });
  for (const e of circuit.elements) {
    switch (e.kind) {
      case 'R':
        if (e.value < OPEN_OHMS) add(e, e.a, e.b);
        break;
      case 'L':
        add(e, e.a, e.b);
        break;
      case 'V':
      case 'T':
      case 'I':
        add(e, e.p, e.n);
        break;
      case 'D':
        add(e, e.a, e.k, true);
        break;
      case 'Q':
        add(e, e.c, e.e);
        add(e, e.b, e.e);
        break;
      case 'M':
        add(e, e.d, e.s);
        break;
      case 'OA':
        add(e, e.out, e.vcc);
        add(e, e.out, e.vee);
        break;
      case 'P':
        add(e, e.node, GROUND);
        break;
      case 'G':
        add(e, e.a, e.b);
        break;
      case 'XF':
        add(e, e.p1, e.n1);
        add(e, e.p2, e.n2);
        break;
      case 'X':
        for (const n of e.nodes.slice(1)) add(e, e.nodes[0] ?? n, n);
        break;
      case 'C':
      case 'F':
        break;
    }
  }
  return out;
}

/** Camino más corto entre dos redes (búsqueda en anchura), o null. */
export function findPath(edges: readonly Edge[], from: string, to: string): Edge[] | null {
  const previous = new Map<string, { readonly net: string; readonly edge: Edge } | null>([[from, null]]);
  const queue = [from];
  for (let net = queue.shift(); net !== undefined; net = queue.shift()) {
    if (net === to) {
      const path: Edge[] = [];
      for (let step = previous.get(net); step; step = previous.get(step.net)) path.unshift(step.edge);
      return path;
    }
    for (const edge of edges) {
      let next: string | null = null;
      if (edge.a === net) next = edge.b;
      else if (edge.b === net && !edge.oneWay) next = edge.a;
      if (next === null || previous.has(next)) continue;
      previous.set(next, { net, edge });
      queue.push(next);
    }
  }
  return null;
}

/** Redes alcanzables desde una, en cualquier sentido. */
export function reach(edges: readonly Edge[], from: string): Set<string> {
  const seen = new Set([from]);
  const queue = [from];
  for (let net = queue.shift(); net !== undefined; net = queue.shift()) {
    for (const { a, b } of edges) {
      const next = a === net ? b : b === net ? a : null;
      if (next === null || seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
