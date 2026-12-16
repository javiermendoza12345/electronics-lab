import { createCatalog } from '@elab/catalog';
import { defaultProps, type ComponentDefinition, type PropertyValue } from '@elab/component-sdk';
import type { Circuit, CodeUnit, ComponentInstance, GridPoint, PlcProgram, Project, SimulationConfig, Wire } from '@elab/schema';

const catalog = createCatalog();

/** Definición del catálogo de un tipo de componente; lanza si no existe. */
export function definitionOf(typeId: string): ComponentDefinition {
  const def = catalog.get(typeId);
  if (!def) throw new Error(`Tipo de componente desconocido: ${typeId}`);
  return def;
}

export const resolveType = (typeId: string): ComponentDefinition | undefined => catalog.get(typeId);

type Rotation = ComponentInstance['rotation'];

export interface PlaceOptions {
  readonly rotation?: Rotation;
  readonly flipped?: boolean;
  /** Referencia visible (R1, LED2…); por defecto, el prefijo del tipo numerado. */
  readonly ref?: string;
}

/** Giro horario del punto local del pin, como en el editor (eje y hacia abajo). */
function orient(p: GridPoint, rotation: Rotation, flipped: boolean): GridPoint {
  const x = flipped ? -p.x : p.x;
  const { y } = p;
  if (rotation === 90) return { x: -y + 0, y: x + 0 };
  if (rotation === 180) return { x: -x + 0, y: -y + 0 };
  if (rotation === 270) return { x: y + 0, y: -x + 0 };
  return { x, y };
}

/**
 * Construye esquemas para los tutoriales con la misma estructura que guarda el editor:
 * componentes en la rejilla y cables entre pines con codos ortogonales.
 */
export class CircuitBuilder {
  readonly #components: ComponentInstance[] = [];
  readonly #wires: Wire[] = [];
  readonly #counters = new Map<string, number>();

  /** Sigue construyendo sobre un esquema existente (soluciones que añaden componentes). */
  static from(circuit: Circuit): CircuitBuilder {
    const b = new CircuitBuilder();
    b.#components.push(...circuit.components);
    b.#wires.push(...circuit.wires);
    for (const c of circuit.components) {
      const prefix = definitionOf(c.typeId).refPrefix;
      const n = Number(c.ref.slice(prefix.length));
      if (c.ref.startsWith(prefix) && Number.isInteger(n)) b.#counters.set(prefix, Math.max(b.#counters.get(prefix) ?? 0, n));
    }
    return b;
  }

  /** Coloca un componente con su punto de anclaje en (x, y) de la rejilla. */
  add(id: string, typeId: string, x: number, y: number, props: Record<string, PropertyValue> = {}, options: PlaceOptions = {}): this {
    const def = definitionOf(typeId);
    if (this.#components.some((c) => c.id === id)) throw new Error(`Identificador repetido: ${id}`);
    for (const key of Object.keys(props)) {
      if (!def.properties.some((p) => p.key === key)) throw new Error(`${typeId} no tiene la propiedad ${key}`);
    }
    const n = (this.#counters.get(def.refPrefix) ?? 0) + 1;
    this.#counters.set(def.refPrefix, n);
    this.#components.push({
      id,
      typeId,
      typeVersion: def.version,
      ref: options.ref ?? `${def.refPrefix}${n}`,
      position: { x, y },
      rotation: options.rotation ?? 0,
      flipped: options.flipped ?? false,
      props: { ...defaultProps(def), ...props },
    });
    return this;
  }

  /**
   * Cable entre dos pines escritos «componente.pin». Sin `via`, hace un único codo
   * (primero en horizontal); con `via`, pasa por esos puntos.
   */
  wire(from: string, to: string, via?: readonly GridPoint[]): this {
    const a = this.#pin(from);
    const b = this.#pin(to);
    let points: GridPoint[];
    if (via) points = [...via];
    else if (a.at.x === b.at.x || a.at.y === b.at.y) points = [];
    else points = [{ x: b.at.x, y: a.at.y }];
    let n = this.#wires.length + 1;
    while (this.#wires.some((w) => w.id === `w${n}`)) n++;
    this.#wires.push({ id: `w${n}`, from: a.end, to: b.end, points });
    return this;
  }

  /** Une en cadena una lista de pines: a–b, b–c… */
  chain(...pins: string[]): this {
    for (let i = 0; i + 1 < pins.length; i++) this.wire(pins[i] ?? '', pins[i + 1] ?? '');
    return this;
  }

  build(): Circuit {
    return { components: [...this.#components], wires: [...this.#wires], junctions: [], labels: [] };
  }

  #pin(spec: string): { end: { componentId: string; pinId: string }; at: GridPoint } {
    const dot = spec.indexOf('.');
    const componentId = spec.slice(0, dot);
    const pinId = spec.slice(dot + 1);
    const inst = this.#components.find((c) => c.id === componentId);
    if (dot < 1 || !inst) throw new Error(`Pin desconocido: ${spec}`);
    const pin = definitionOf(inst.typeId).pins.find((p) => p.id === pinId);
    if (!pin) throw new Error(`${inst.typeId} no tiene el pin ${pinId}`);
    const o = orient(pin.position, inst.rotation, inst.flipped);
    return { end: { componentId, pinId }, at: { x: inst.position.x + o.x, y: inst.position.y + o.y } };
  }
}

/** Fecha fija de los proyectos de la Academia: el contenido no cambia entre compilaciones. */
const CONTENT_DATE = '2026-12-16T00:00:00.000Z';

export interface ProjectSpec {
  readonly id: string;
  readonly name: string;
  readonly kind: Project['kind'];
  readonly circuit?: Circuit;
  readonly simulation?: SimulationConfig;
  readonly code?: readonly CodeUnit[];
  readonly plc?: PlcProgram;
}

export function tutorialProject(spec: ProjectSpec): Project {
  return {
    id: spec.id,
    name: spec.name,
    kind: spec.kind,
    circuit: spec.circuit ?? { components: [], wires: [], junctions: [], labels: [] },
    ...(spec.code ? { code: [...spec.code] } : {}),
    ...(spec.plc ? { plc: spec.plc } : {}),
    simulation: spec.simulation ?? { analysis: 'op' },
    createdAt: CONTENT_DATE,
    updatedAt: CONTENT_DATE,
  };
}

/** Archivos que el laboratorio Arduino guarda para una placa (ver frontend/src/stores/programs.ts). */
export const SKETCH_FILE = 'sketch.ino';
export const HEX_FILE = 'programa.hex';
export const META_FILE = 'programa.json';

/** Huella FNV-1a de 32 bits del sketch, la misma que usa el laboratorio Arduino. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.codePointAt(i) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Unidad de código de una placa con el sketch y su .hex compilado (ejemplo incluido). */
export function arduinoProgram(boardComponentId: string, name: string, sketch: string, hex: string): CodeUnit {
  return {
    id: `code-${boardComponentId}`,
    boardComponentId,
    language: 'arduino-cpp',
    files: {
      [SKETCH_FILE]: sketch,
      [HEX_FILE]: hex,
      [META_FILE]: JSON.stringify({ kind: 'example', name, sketchHash: textHash(sketch) }),
    },
  };
}

/** Copia del proyecto con el esquema ampliado por `edit` (componentes y cables nuevos). */
export function extendCircuit(project: Project, edit: (b: CircuitBuilder) => CircuitBuilder): Project {
  return { ...project, circuit: edit(CircuitBuilder.from(project.circuit)).build() };
}

/** Copia del proyecto con las propiedades de un componente cambiadas (para soluciones de ejercicios). */
export function withProps(project: Project, componentId: string, props: Record<string, PropertyValue>): Project {
  const found = project.circuit.components.some((c) => c.id === componentId);
  if (!found) throw new Error(`No existe el componente ${componentId}`);
  return {
    ...project,
    circuit: {
      ...project.circuit,
      components: project.circuit.components.map((c) => (c.id === componentId ? { ...c, props: { ...c.props, ...props } } : c)),
    },
  };
}
