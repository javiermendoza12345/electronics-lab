import type { ComponentDefinition } from '@elab/component-sdk';
import { synthesize, type Cell, type Synthesis, type SynthesisOp, type SynthesisStyle } from '@elab/digital';
import { drawCircuit, BuildError, type BuiltCircuit, type DrawnPart } from '../assistant/build';
import type { Recipe, RecipePart, RecipePin } from '../assistant/recipe';
import type { RouteStep } from '../assistant/route';
import { t } from '../app/i18n';
import type { Point } from '../stores/circuit/geometry';
import type { EditContext } from '../stores/circuit/operations';
import { layoutNetwork, type LayoutPin, type PlacedItem } from './layout';

/** Tabla de verdad que escribe la persona. */
export interface TruthTableSpec {
  /** Nombres de las entradas, de la más significativa a la menos. */
  readonly inputs: readonly string[];
  readonly outputs: readonly { readonly name: string; readonly cells: readonly Cell[] }[];
}

export interface DrawnTable {
  readonly synthesis: Synthesis;
  readonly built: BuiltCircuit;
}

const GATE_TYPES: Readonly<Record<SynthesisOp, string>> = { AND: 'logic.and', OR: 'logic.or', NOT: 'logic.not', NAND: 'logic.nand', NOR: 'logic.nor', XOR: 'logic.xor', XNOR: 'logic.xnor' };
const NAME = /^[A-Za-z]\w{0,31}$/;
const STOP = 0.001;

/** Problemas de los nombres: en el circuito son las referencias de las entradas y las sondas. */
export function nameProblems(spec: TruthTableSpec): string[] {
  const names = [...spec.inputs, ...spec.outputs.map((o) => o.name)];
  const problems = names.filter((n) => !NAME.test(n)).map((n) => t('«{0}» no sirve como nombre: empieza por una letra y usa solo letras, números y guion bajo.', { 0: n }));
  const seen = new Set<string>();
  for (const n of names) {
    const id = n.toUpperCase();
    if (seen.has(id)) problems.push(t('El nombre {0} está repetido.', { 0: n }));
    seen.add(id);
  }
  return [...new Set(problems)];
}

/** De la tabla al circuito dibujado: entradas lógicas, compuertas y sondas con los nombres de la tabla. */
export function drawTruthTable(spec: TruthTableSpec, style: SynthesisStyle, useXor: boolean, ctx: EditContext): DrawnTable {
  const synthesis = synthesize(spec.outputs.map((o) => o.cells), style, useXor);
  const layout = layoutNetwork(synthesis, spec.inputs.length);
  const taken = new Set([...spec.inputs, ...spec.outputs.map((o) => o.name)].map((n) => n.toUpperCase()));
  let last = 0;
  const gateRef = (prefix: string): string => {
    do last++;
    while (taken.has(`${prefix}${last}`.toUpperCase()));
    return `${prefix}${last}`;
  };
  const def = (typeId: string): ComponentDefinition => {
    const found = ctx.resolve(typeId);
    if (!found) throw new BuildError(typeId);
    return found;
  };
  const partOf = (item: PlacedItem): RecipePart | null => {
    const node = synthesis.nodes[item.source];
    switch (item.kind) {
      case 'pass':
        return null;
      case 'input': {
        const variable = node?.kind === 'input' ? node.variable : -1 - item.source;
        return { ref: spec.inputs[variable] ?? '', def: def('logic.input'), props: { value: '0' } };
      }
      case 'probe':
        return { ref: spec.outputs[item.source]?.name ?? '', def: def('logic.probe'), props: {} };
      case 'zero':
        return { ref: gateRef('GND'), def: def('power.ground'), props: {} };
      default: {
        if (node?.kind !== 'gate') throw new BuildError(String(item.source));
        return { ref: gateRef('U'), def: def(GATE_TYPES[node.op]), props: {} };
      }
    }
  };

  const drawn = layout.items.map((item): DrawnPart | null => {
    const part = partOf(item);
    if (!part) return null;
    // La tierra solo tiene un terminal, que hace de salida: va en el borde derecho de su columna.
    const position = item.kind === 'zero' ? { x: item.at.x + 4, y: item.at.y } : item.at;
    return { part, position, rotation: 0, pins: part.def.pins.map((p) => ({ id: p.id, at: add(p.position, position) })) };
  });
  const parts = drawn.filter((p) => p !== null);
  const pinOf = ({ item, input }: LayoutPin): RecipePin & { readonly at: Point } => {
    const target = drawn[item];
    const pin = target?.part.def.pins.filter((p) => p.kind === 'digital-in')[input];
    if (!target || !pin) throw new BuildError(String(item));
    return { ref: target.part.ref, pinId: pin.id, at: add(pin.position, target.position) };
  };

  const nets = new Map<number, { name: string; pins: RecipePin[] }>();
  layout.items.forEach((item, i) => {
    const target = drawn[i];
    const pin = target?.part.def.pins.find((p) => p.kind === 'digital-out' || item.kind === 'zero');
    if (target && pin && item.source >= 0 && item.kind !== 'probe') nets.set(item.source, { name: `N${item.source}`, pins: [{ ref: target.part.ref, pinId: pin.id }] });
  });
  const steps = layout.wires.map((w): RouteStep => {
    const to = pinOf(w.to);
    nets.get(w.node)?.pins.push({ ref: to.ref, pinId: to.pinId });
    return { kind: 'wire', net: `N${w.node}`, from: w.from, to, path: w.path };
  });
  const recipe: Recipe = { title: '', explanation: '', analysis: 'digital', stop: STOP, parts: parts.map((p) => p.part), nets: [...nets.values()], programs: [] };
  return { synthesis, built: drawCircuit(recipe, ctx, parts, steps) };
}

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
