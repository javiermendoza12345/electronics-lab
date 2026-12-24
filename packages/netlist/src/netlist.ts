import { orient, type ComponentDefinition, type ConnectionRule, type PinDef, type PinKind } from '@elab/component-sdk';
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

// Claves de nodo del union-find: p|comp|pin, j|unión, l|etiqueta y la tierra común.
const GROUND_NODE = 'g|0';
const pinNode = (componentId: string, pinId: string): string => `p|${componentId}|${pinId}`;
const junctionNode = (id: string): string => `j|${id}`;
const labelNode = (name: string): string => `l|${name}`;
const endNode = (end: WireEnd): string =>
  'junctionId' in end ? junctionNode(end.junctionId) : pinNode(end.componentId, end.pinId);

interface Resolved {
  readonly inst: ComponentInstance;
  readonly def: ComponentDefinition;
}

interface Group {
  readonly pins: NetPin[];
  readonly labels: Set<string>;
  ground: boolean;
}

/**
 * Deriva la netlist eléctrica de un circuito. La conectividad sale de cables, uniones,
 * etiquetas de red, buses internos de un componente (las tiras de una protoboard) y pines
 * colocados sobre un zócalo; la geometría de los cables no interviene.
 * Todos los símbolos de tierra y etiquetas de tierra forman un único nodo 0.
 */
export function buildNetlist(circuit: Circuit, options: BuildNetlistOptions): Netlist {
  const groundTypes = new Set(options.groundTypeIds ?? ['power.ground']);
  const groundLabels = new Set(options.groundLabels ?? ['GND', '0']);
  const diagnostics: Diagnostic[] = [];
  const uf = new UnionFind<string>();
  uf.add(GROUND_NODE);

  const known = resolveComponents(circuit, options.resolve, diagnostics);
  const pinIndex = indexPins(known, uf, groundTypes);
  connectBuses(known, uf);
  connectSockets(known, uf);
  for (const j of circuit.junctions) uf.add(junctionNode(j.id));
  connectWires(circuit, uf, pinIndex, diagnostics);
  connectLabels(circuit, uf, pinIndex, groundLabels);

  const { nets, netOfPin } = nameNets(groupNodes(uf, pinIndex), known, circuit);
  diagnostics.push(...checkConnectivity(known, nets, netOfPin));
  return { nets, netOfPin, components: known.map((k) => k.inst), diagnostics };
}

function resolveComponents(
  circuit: Circuit,
  resolve: BuildNetlistOptions['resolve'],
  diagnostics: Diagnostic[],
): Resolved[] {
  const known: Resolved[] = [];
  for (const inst of circuit.components) {
    const def = resolve(inst.typeId);
    if (def) {
      known.push({ inst, def });
      continue;
    }
    diagnostics.push({
      source: 'circuit',
      severity: 'error',
      code: 'UNKNOWN_COMPONENT_TYPE',
      message: `${inst.ref}: el tipo "${inst.typeId}" no está disponible en esta versión.`,
      hint: 'Si el proyecto viene de una versión más nueva, actualiza la aplicación (aviso «Actualizar ahora» o Ctrl+Mayús+R). Si la pieza se retiró, elimina el componente o sustitúyelo por uno de la biblioteca.',
      targets: [{ componentId: inst.id }],
    });
  }
  return known;
}

function indexPins(known: readonly Resolved[], uf: UnionFind<string>, groundTypes: ReadonlySet<string>): Map<string, NetPin> {
  const pinIndex = new Map<string, NetPin>();
  for (const { inst, def } of known) {
    const isGround = groundTypes.has(inst.typeId);
    for (const pin of def.pins) {
      const node = pinNode(inst.id, pin.id);
      uf.add(node);
      if (isGround || pin.ground === true) uf.union(node, GROUND_NODE);
      pinIndex.set(node, { componentId: inst.id, pinId: pin.id, kind: pin.kind });
    }
  }
  return pinIndex;
}

function connectBuses(known: readonly Resolved[], uf: UnionFind<string>): void {
  for (const { inst, def } of known) {
    for (const bus of def.buses ?? []) {
      const [first, ...rest] = bus;
      if (first === undefined) continue;
      for (const pin of rest) uf.union(pinNode(inst.id, first), pinNode(inst.id, pin));
    }
  }
}

const pointKey = (x: number, y: number): string => `${x},${y}`;

function worldPins(inst: ComponentInstance, def: ComponentDefinition): { readonly pin: PinDef; readonly key: string }[] {
  return def.pins.map((pin) => {
    const o = orient(pin.position, inst.rotation, inst.flipped);
    return { pin, key: pointKey(inst.position.x + o.x, inst.position.y + o.y) };
  });
}

/** Une cada pin colocado exactamente sobre un pin de un zócalo (una pata en un agujero). */
function connectSockets(known: readonly Resolved[], uf: UnionFind<string>): void {
  const holes = new Map<string, string>();
  for (const { inst, def } of known) {
    if (def.socket !== true) continue;
    for (const { pin, key } of worldPins(inst, def)) if (!holes.has(key)) holes.set(key, pinNode(inst.id, pin.id));
  }
  if (holes.size === 0) return;
  for (const { inst, def } of known) {
    if (def.socket === true) continue;
    for (const { pin, key } of worldPins(inst, def)) {
      const hole = holes.get(key);
      if (hole) uf.union(pinNode(inst.id, pin.id), hole);
    }
  }
}

const isValidEnd = (end: WireEnd, pinIndex: ReadonlyMap<string, NetPin>): boolean =>
  'junctionId' in end || pinIndex.has(pinNode(end.componentId, end.pinId));

function connectWires(circuit: Circuit, uf: UnionFind<string>, pinIndex: ReadonlyMap<string, NetPin>, diagnostics: Diagnostic[]): void {
  for (const wire of circuit.wires) {
    if (isValidEnd(wire.from, pinIndex) && isValidEnd(wire.to, pinIndex)) {
      uf.union(endNode(wire.from), endNode(wire.to));
      continue;
    }
    diagnostics.push({
      source: 'circuit',
      severity: 'error',
      code: 'INVALID_CONNECTION',
      message: 'Un cable está conectado a un terminal que no existe.',
      hint: 'Borra el cable y vuelve a trazarlo entre dos terminales válidos.',
      targets: [{ wireId: wire.id }],
    });
  }
}

function connectLabels(circuit: Circuit, uf: UnionFind<string>, pinIndex: ReadonlyMap<string, NetPin>, groundLabels: ReadonlySet<string>): void {
  for (const label of circuit.labels) {
    if (!isValidEnd(label.attachedTo, pinIndex)) continue;
    const node = labelNode(label.name);
    uf.union(endNode(label.attachedTo), node);
    if (groundLabels.has(label.name)) uf.union(node, GROUND_NODE);
  }
}

/** Agrupa todos los nodos por su raíz en el union-find. */
function groupNodes(uf: UnionFind<string>, pinIndex: ReadonlyMap<string, NetPin>): Group[] {
  const groundRoot = uf.find(GROUND_NODE);
  const groups = new Map<string, Group>();
  for (const key of [...uf.keys()]) {
    const root = uf.find(key);
    let g = groups.get(root);
    if (!g) {
      g = { pins: [], labels: new Set(), ground: root === groundRoot };
      groups.set(root, g);
    }
    const pin = pinIndex.get(key);
    if (pin) g.pins.push(pin);
    else if (key.startsWith('l|')) g.labels.add(key.slice(2));
  }
  return [...groups.values()].filter((g) => g.pins.length > 0);
}

/**
 * Asigna nombres estables: '0' a tierra, la etiqueta (orden alfabético estable) a
 * las redes etiquetadas y N001, N002... al resto, en el orden de los componentes.
 */
function nameNets(groups: readonly Group[], known: readonly Resolved[], circuit: Circuit): { nets: Net[]; netOfPin: Map<string, string> } {
  const order = new Map(known.map(({ inst }, i) => [inst.id, i]));
  const firstPinOrder = (pins: readonly NetPin[]): number =>
    Math.min(...pins.map((p) => order.get(p.componentId) ?? Number.MAX_SAFE_INTEGER));
  const sorted = [...groups].sort((a, b) => firstPinOrder(a.pins) - firstPinOrder(b.pins));

  // Reservar los nombres de etiqueta para que un nombre automático nunca coincida.
  const used = new Set<string>([GROUND_NET, ...circuit.labels.map((l) => l.name)]);
  let counter = 0;
  const autoName = (): string => {
    let id: string;
    do id = `N${String(++counter).padStart(3, '0')}`;
    while (used.has(id));
    used.add(id);
    return id;
  };

  const nets: Net[] = [];
  const netOfPin = new Map<string, string>();
  for (const g of sorted) {
    const labels = [...g.labels].sort((a, b) => a.localeCompare(b, 'en'));
    const id = netName(g, labels, autoName);
    nets.push({ id, pins: g.pins, isGround: g.ground, labels });
    for (const p of g.pins) netOfPin.set(pinKey(p.componentId, p.pinId), id);
  }
  return { nets, netOfPin };
}

function netName(g: Group, labels: readonly string[], autoName: () => string): string {
  if (g.ground) return GROUND_NET;
  return labels[0] ?? autoName();
}

function checkConnectivity(known: readonly Resolved[], nets: readonly Net[], netOfPin: ReadonlyMap<string, string>): Diagnostic[] {
  const out: Diagnostic[] = [];
  const netById = new Map(nets.map((n) => [n.id, n]));

  for (const { inst, def } of known) {
    const rules = new Map((def.connectionRules ?? []).map((r) => [r.pinId, r]));
    for (const pin of def.pins) {
      const netId = netOfPin.get(pinKey(inst.id, pin.id));
      const net = netId === undefined ? undefined : netById.get(netId);
      const problem = checkPin(inst, pin, rules.get(pin.id), net);
      if (problem) out.push(problem);
    }
  }

  // Un circuito puramente lógico se simula sin referencia de 0 V; cualquier otro la necesita.
  const logicOnly = known.every(({ def }) => def.models.digital !== undefined && def.models.ngspice === undefined && def.models.mna === undefined);
  if (known.length > 0 && !logicOnly && !nets.some((n) => n.isGround)) {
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

function isIsolated(net: Net | undefined): boolean {
  return !net || (net.pins.length === 1 && net.labels.length === 0 && !net.isGround);
}

function checkPin(inst: ComponentInstance, pin: PinDef, rule: ConnectionRule | undefined, net: Net | undefined): Diagnostic | null {
  if (!net || isIsolated(net)) {
    if (rule?.optional === true) return null;
    return {
      source: 'circuit',
      severity: rule?.required ? 'error' : 'warning',
      code: 'FLOATING_PIN',
      message: `${inst.ref}: el pin ${pin.label} no está conectado.`,
      hint: 'Conecta el terminal con un cable o elimina el componente si no se usa.',
      targets: [{ componentId: inst.id, pinId: pin.id }],
    };
  }
  const forbidden = rule?.forbidKinds;
  if (!forbidden) return null;
  const clash = net.pins.find((p) => !(p.componentId === inst.id && p.pinId === pin.id) && forbidden.includes(p.kind));
  if (!clash) return null;
  return {
    source: 'circuit',
    severity: 'error',
    code: 'FORBIDDEN_CONNECTION',
    message: `${inst.ref}: el pin ${pin.label} no puede conectarse a un pin de tipo ${clash.kind}.`,
    targets: [
      { componentId: inst.id, pinId: pin.id, netId: net.id },
      { componentId: clash.componentId, pinId: clash.pinId, netId: net.id },
    ],
  };
}
