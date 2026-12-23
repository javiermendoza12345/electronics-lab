import { buildNetlist, pinKey, type Diagnostic } from '@elab/netlist';
import { sourceFile } from '@elab/arduino';
import type { Circuit, CodeUnit, ComponentInstance, SimulationConfig, WireEnd } from '@elab/schema';
import { wirePath, type Point, type Rotation } from '../stores/circuit/geometry';
import { EMPTY_CIRCUIT, addLabel, addWire, nextRef, pinEnd, splitWire, type EditContext } from '../stores/circuit/operations';
import { boardSpec } from '../stores/boards';
import { placeParts, type Measure } from './place';
import type { Recipe, RecipePart } from './recipe';
import { cellsOf, routeNets, type PinAt, type RouteStep } from './route';

/** Circuito dibujado a partir de una receta, listo para insertarlo en un proyecto. */
export interface BuiltCircuit {
  readonly circuit: Circuit;
  readonly code: readonly CodeUnit[];
  readonly simulation: SimulationConfig;
  /** Avisos de conexión (terminales sueltos, uniones prohibidas). */
  readonly diagnostics: readonly Diagnostic[];
}

/** Pieza ya colocada, con la posición de cada terminal. */
export interface DrawnPart {
  readonly part: RecipePart;
  readonly position: Point;
  readonly rotation: Rotation;
  readonly pins: readonly { readonly id: string; readonly at: Point }[];
}

export class BuildError extends Error {
  override readonly name = 'BuildError';
}

const GROUND_TYPE = 'power.ground';

export function buildCircuit(recipe: Recipe, ctx: EditContext, measure: Measure = (def) => def): BuiltCircuit {
  const placed = placeParts(recipe, measure);
  return drawCircuit(recipe, ctx, placed, routeNets(placed, recipe.nets.map((n) => n.name)));
}

/** Dibuja una receta con las piezas ya colocadas y sus cables ya trazados. */
export function drawCircuit(recipe: Recipe, ctx: EditContext, placed: readonly DrawnPart[], steps: readonly RouteStep[]): BuiltCircuit {
  const ids = new Map<string, string>();
  const components = placed.map((p): ComponentInstance => {
    const id = ctx.newId();
    ids.set(p.part.ref, id);
    return { id, typeId: p.part.def.typeId, typeVersion: p.part.def.version, ref: p.part.ref, position: { x: p.position.x, y: p.position.y }, rotation: p.rotation, flipped: false, props: { ...p.part.props } };
  });
  let circuit: Circuit = { ...EMPTY_CIRCUIT, components };
  const end = (p: PinAt): WireEnd => pinEnd(ids.get(p.ref) ?? '', p.pinId);
  const pinsAt = new Map(placed.flatMap((p) => p.pins.map((x) => [`${x.at.x},${x.at.y}`, end({ ref: p.part.ref, pinId: x.id, at: x.at })] as const)));
  /** Cables de cada conexión, para encontrar dónde engancha el siguiente. */
  const wiresOf = new Map<string, Set<string>>();

  for (const step of steps) {
    if (step.kind === 'label') circuit = addLabel(circuit, ctx, end(step.pin), step.net).circuit;
    else if (step.kind === 'ground') {
      const at = step.path.at(-1) ?? step.pin.at;
      const def = ctx.resolve(GROUND_TYPE);
      if (!def) throw new BuildError(GROUND_TYPE);
      const ground: ComponentInstance = { id: ctx.newId(), typeId: GROUND_TYPE, typeVersion: def.version, ref: nextRef(circuit, def.refPrefix), position: { x: at.x, y: at.y }, rotation: 0, flipped: false, props: {} };
      circuit = { ...circuit, components: [...circuit.components, ground] };
      circuit = addWire(circuit, ctx, end(step.pin), pinEnd(ground.id, 'G'), step.path.slice(1, -1).map((p) => ({ x: p.x, y: p.y }))).circuit;
    } else {
      const own = wiresOf.get(step.net) ?? new Set<string>();
      wiresOf.set(step.net, own);
      const tap = tapAt(circuit, ctx, own, step.from, pinsAt);
      for (const w of tap.circuit.wires) if (!circuit.wires.includes(w)) own.add(w.id);
      const wired = addWire(tap.circuit, ctx, tap.end, end(step.to), step.path.slice(1, -1).map((p) => ({ x: p.x, y: p.y })));
      circuit = wired.circuit;
      if (wired.id !== null) own.add(wired.id);
    }
  }
  const diagnostics = checkBuilt(recipe, circuit, ids, ctx);
  return { circuit, code: codeOf(recipe, ids, ctx), simulation: simulationOf(recipe), diagnostics };
}

/** Extremo del que sale un cable: un terminal, o una unión en medio de un cable de la misma conexión. */
function tapAt(circuit: Circuit, ctx: EditContext, own: ReadonlySet<string>, at: Point, pins: ReadonlyMap<string, WireEnd>): { circuit: Circuit; end: WireEnd } {
  const pin = pins.get(`${at.x},${at.y}`);
  if (pin) return { circuit, end: pin };
  const wire = circuit.wires.find((w) => own.has(w.id) && cellsOf(wirePath(circuit, w, ctx.resolve) ?? []).some((c) => c.x === at.x && c.y === at.y));
  if (!wire) throw new BuildError(`Sin cable en ${at.x},${at.y}`);
  return splitWire(circuit, ctx, wire.id, { x: at.x, y: at.y });
}

/**
 * El dibujo tiene que dar exactamente las conexiones de la receta. Si no fuera así, sería un
 * fallo del trazado: es mejor no insertar nada que un circuito distinto del que se explica.
 */
function checkBuilt(recipe: Recipe, circuit: Circuit, ids: ReadonlyMap<string, string>, ctx: EditContext): readonly Diagnostic[] {
  const netlist = buildNetlist(circuit, { resolve: ctx.resolve });
  const key = (ref: string, pinId: string): string => pinKey(ids.get(ref) ?? '', pinId);
  const used = new Set<string>();
  for (const net of recipe.nets) {
    const found = new Set(net.pins.map((p) => netlist.netOfPin.get(key(p.ref, p.pinId))));
    const [id] = found;
    if (found.size !== 1 || id === undefined || used.has(id)) throw new BuildError(net.name);
    used.add(id);
  }
  return netlist.diagnostics;
}

function codeOf(recipe: Recipe, ids: ReadonlyMap<string, string>, ctx: EditContext): CodeUnit[] {
  return recipe.programs.flatMap((p): CodeUnit[] => {
    const board = boardSpec(recipe.parts.find((x) => x.ref === p.ref)?.def.typeId ?? '');
    if (!board) return [];
    return [{ id: ctx.newId(), boardComponentId: ids.get(p.ref) ?? '', language: board.language === 'micropython' ? 'micropython' : 'arduino-cpp', files: { [sourceFile(board)]: p.source } }];
  });
}

const DEFAULT_TRAN_STOP = 0.02;
const DEFAULT_DIGITAL_STOP = 0.01;

function simulationOf({ analysis, stop }: Recipe): SimulationConfig {
  switch (analysis) {
    case 'tran': {
      const end = Math.min(stop ?? DEFAULT_TRAN_STOP, 100);
      return { analysis, tran: { step: end / 1000, stop: end } };
    }
    case 'ac':
      return { analysis, ac: { sweep: 'dec', points: 20, fStart: 10, fStop: 1e6 } };
    case 'digital':
      return { analysis, digital: { stop: Math.min(stop ?? DEFAULT_DIGITAL_STOP, 10) } };
    default:
      return { analysis };
  }
}
