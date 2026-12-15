import type { ComponentDefinition, PinKind } from '@elab/component-sdk';
import type { Circuit, ComponentInstance, PinRef, WireEnd } from '@elab/schema';
import type { Diagnostic } from './diagnostic.js';
import { UnionFind } from './union-find.js';

export const GROUND_NET = '0';

export interface NetPin extends PinRef {
  readonly kind: PinKind;
}

export interface Net {
  /** Nombre estable: '0' para tierra, el nombre de la etiqueta, o N001, N002... */
  readonly id: string;
  readonly pins: readonly NetPin[];
  readonly isGround: boolean;
  readonly labels: readonly string[];
}

export interface Netlist {
  readonly nets: readonly Net[];
  /** Red de cada pin, clave `${componentId}:${pinId}`. */
  readonly netOfPin: ReadonlyMap<string, string>;
  /** Componentes cuyo tipo existe en el catálogo, en el orden del circuito. */
  readonly components: readonly ComponentInstance[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface BuildNetlistOptions {
  readonly resolve: (typeId: string) => ComponentDefinition | undefined;
  /** Tipos cuyo pin define la referencia 0 V. Por defecto `power.ground`. */
  readonly groundTypeIds?: readonly string[];
  /** Nombres de etiqueta que equivalen a tierra. Por defecto `GND` y `0`. */
  readonly groundLabels?: readonly string[];
}

export const pinKey = (componentId: string, pinId: string): string => `${componentId}:${pinId}`;

type NodeKey = string;
const pinNode = (componentId: string, pinId: string): NodeKey => `p|${componentId}|${pinId}`;
const junctionNode = (id: string): NodeKey => `j|${id}`;
const labelNode = (name: string): NodeKey => `l|${name}`;
const endNode = (end: WireEnd): NodeKey =>
  'junctionId' in end ? junctionNode(end.junctionId) : pinNode(end.componentId, end.pinId);

/**
 * Deriva la netlist eléctrica de un circuito. La conectividad sale exclusivamente de
 * cables, uniones y etiquetas de red; la geometría de los cables no interviene.
 */
export function buildNetlist(circuit: Circuit, options: BuildNetlistOptions): Netlist {
  const groundTypes = new Set(options.groundTypeIds ?? ['power.ground']);
  const groundLabels = new Set(options.groundLabels ?? ['GND', '0']);
  const diagnostics: Diagnostic[] = [];
  const uf = new UnionFind<NodeKey>();

  const known: { inst: ComponentInstance; def: ComponentDefinition }[] = [];
  const pinIndex = new Map<NodeKey, NetPin>();

  for (const inst of circuit.components) {
    const def = options.resolve(inst.typeId);
    if (!def) {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'UNKNOWN_COMPONENT_TYPE',
        message: `${inst.ref}: el tipo "${inst.typeId}" no está disponible en esta versión.`,
        hint: 'Elimina el componente o sustitúyelo por uno de la biblioteca.',
        targets: [{ componentId: inst.id }],
      });
      continue;
    }
    known.push({ inst, def });
    for (const pin of def.pins) {
      const node = pinNode(inst.id, pin.id);
      uf.add(node);
      pinIndex.set(node, { componentId: inst.id, pinId: pin.id, kind: pin.kind });
    }
  }

  for (const j of circuit.junctions) uf.add(junctionNode(j.id));

  const validEnd = (end: WireEnd): boolean =>
    'junctionId' in end ? true : pinIndex.has(pinNode(end.componentId, end.pinId));

  for (const wire of circuit.wires) {
    if (!validEnd(wire.from) || !validEnd(wire.to)) {
      diagnostics.push({
        source: 'circuit',
        severity: 'error',
        code: 'INVALID_CONNECTION',
        message: 'Un cable está conectado a un terminal que no existe.',
        hint: 'Borra el cable y vuelve a trazarlo entre dos terminales válidos.',
        targets: [{ wireId: wire.id }],
      });
      continue;
    }
    uf.union(endNode(wire.from), endNode(wire.to));
  }

  for (const label of circuit.labels) {
    if (!validEnd(label.attachedTo)) continue;
    uf.union(endNode(label.attachedTo), labelNode(label.name));
  }

  // Agrupar por raíz.
  const groups = new Map<NodeKey, { pins: NetPin[]; labels: Set<string>; ground: boolean; hasJunction: boolean }>();
  for (const key of uf.keys()) {
    const root = uf.find(key);
    let g = groups.get(root);
    if (!g) {
      g = { pins: [], labels: new Set(), ground: false, hasJunction: false };
      groups.set(root, g);
    }
    if (key.startsWith('p|')) {
      const pin = pinIndex.get(key);
      if (pin) g.pins.push(pin);
    } else if (key.startsWith('l|')) {
      const name = key.slice(2);
      g.labels.add(name);
      if (groundLabels.has(name)) g.ground = true;
    } else {
      g.hasJunction = true;
    }
  }

  const typeOf = new Map(known.map(({ inst }) => [inst.id, inst.typeId]));
  const order = new Map(known.map(({ inst }, i) => [inst.id, i]));
  const firstPinOrder = (pins: readonly NetPin[]): number =>
    Math.min(...pins.map((p) => order.get(p.componentId) ?? Number.MAX_SAFE_INTEGER));

  const rawNets = [...groups.values()]
    .filter((g) => g.pins.length > 0)
    .map((g) => ({ ...g, ground: g.ground || g.pins.some((p) => groundTypes.has(typeOf.get(p.componentId) ?? '')) }))
    .sort((a, b) => firstPinOrder(a.pins) - firstPinOrder(b.pins));

  const nets: Net[] = [];
  const netOfPin = new Map<string, string>();
  let counter = 0;
  const usedNames = new Set<string>();
  for (const g of rawNets) {
    let id: string;
    const labels = [...g.labels].sort();
    if (g.ground) id = GROUND_NET;
    else if (labels[0] !== undefined) id = labels[0];
    else {
      do id = `N${String(++counter).padStart(3, '0')}`;
      while (usedNames.has(id));
    }
    usedNames.add(id);
    nets.push({ id, pins: g.pins, isGround: g.ground, labels });
    for (const p of g.pins) netOfPin.set(pinKey(p.componentId, p.pinId), id);
  }

  diagnostics.push(...checkConnectivity(known, nets, netOfPin));

  return { nets, netOfPin, components: known.map((k) => k.inst), diagnostics };
}

function checkConnectivity(
  known: readonly { inst: ComponentInstance; def: ComponentDefinition }[],
  nets: readonly Net[],
  netOfPin: ReadonlyMap<string, string>,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const netById = new Map(nets.map((n) => [n.id, n]));

  for (const { inst, def } of known) {
    const rules = new Map((def.connectionRules ?? []).map((r) => [r.pinId, r]));
    for (const pin of def.pins) {
      const netId = netOfPin.get(pinKey(inst.id, pin.id));
      const net = netId === undefined ? undefined : netById.get(netId);
      const rule = rules.get(pin.id);
      const isolated = !net || (net.pins.length === 1 && net.labels.length === 0 && !net.isGround);
      if (isolated) {
        out.push({
          source: 'circuit',
          severity: rule?.required ? 'error' : 'warning',
          code: 'FLOATING_PIN',
          message: `${inst.ref}: el pin ${pin.label} no está conectado.`,
          hint: 'Conecta el terminal con un cable o elimina el componente si no se usa.',
          targets: [{ componentId: inst.id, pinId: pin.id }],
        });
        continue;
      }
      if (rule?.forbidKinds && net) {
        const clash = net.pins.find(
          (p) => !(p.componentId === inst.id && p.pinId === pin.id) && rule.forbidKinds?.includes(p.kind),
        );
        if (clash) {
          out.push({
            source: 'circuit',
            severity: 'error',
            code: 'FORBIDDEN_CONNECTION',
            message: `${inst.ref}: el pin ${pin.label} no puede conectarse a un pin de tipo ${clash.kind}.`,
            targets: [
              { componentId: inst.id, pinId: pin.id, netId: net.id },
              { componentId: clash.componentId, pinId: clash.pinId, netId: net.id },
            ],
          });
        }
      }
    }
  }

  if (known.length > 0 && !nets.some((n) => n.isGround)) {
    out.push({
      source: 'circuit',
      severity: 'error',
      code: 'NO_GROUND',
      message: 'El circuito no tiene referencia de tierra (0 V).',
      hint: 'Añade el componente Tierra y conéctalo al negativo de la alimentación.',
      targets: [],
    });
  }
  return out;
}
