import { z } from 'zod';

/**
 * Esquema del formato de proyecto `elab.project`, versión 1.
 * Todos los objetos son estrictos: una clave desconocida es un error, no se ignora.
 */

export const FORMAT = 'elab.project' as const;
export const FORMAT_VERSION_V1 = 1 as const;

export const Id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'identificador inválido');
const Finite = z.number().finite();
const Coord = Finite.min(-1_000_000).max(1_000_000);

export const GridPoint = z.strictObject({ x: Coord, y: Coord });

export const PropertyValue = z.union([Finite, z.string().max(10_000), z.boolean()]);

export const ComponentInstance = z.strictObject({
  id: Id,
  typeId: z.string().regex(/^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/, 'typeId inválido'),
  typeVersion: z.number().int().min(1),
  ref: z.string().min(1).max(32),
  position: GridPoint,
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  flipped: z.boolean(),
  props: z.record(z.string().max(64), PropertyValue),
});

export const PinRef = z.strictObject({ componentId: Id, pinId: z.string().min(1).max(32) });
export const JunctionRef = z.strictObject({ junctionId: Id });
export const WireEnd = z.union([PinRef, JunctionRef]);

export const Wire = z.strictObject({
  id: Id,
  from: WireEnd,
  to: WireEnd,
  points: z.array(GridPoint).max(1_000),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const Junction = z.strictObject({ id: Id, position: GridPoint });

/** Etiqueta de red: todos los pines unidos a etiquetas con el mismo nombre comparten nodo. */
export const NetLabel = z.strictObject({
  id: Id,
  name: z.string().min(1).max(64),
  attachedTo: WireEnd,
  position: GridPoint,
});

export const Circuit = z.strictObject({
  components: z.array(ComponentInstance).max(5_000),
  wires: z.array(Wire).max(20_000),
  junctions: z.array(Junction).max(20_000),
  labels: z.array(NetLabel).max(5_000),
});

export const CodeUnit = z.strictObject({
  id: Id,
  boardComponentId: Id,
  language: z.enum(['arduino-cpp', 'micropython']),
  files: z.record(z.string().regex(/^[\w.-]{1,64}$/), z.string().max(1_000_000)),
});

export const SimulationConfig = z.strictObject({
  analysis: z.enum(['op', 'tran', 'ac', 'interactive', 'digital']),
  tran: z.strictObject({ step: Finite.positive(), stop: Finite.positive() }).optional(),
  ac: z
    .strictObject({
      sweep: z.enum(['dec', 'oct', 'lin']),
      points: z.number().int().min(1).max(10_000),
      fStart: Finite.positive(),
      fStop: Finite.positive(),
    })
    .optional(),
  /** Simulación digital por eventos: instante final en segundos. */
  digital: z.strictObject({ stop: Finite.positive().max(10) }).optional(),
});

export const ProjectKind = z.enum(['analog', 'digital', 'arduino', 'plc', 'mixed']);

export const Project = z.strictObject({
  id: Id,
  name: z.string().min(1).max(200),
  kind: ProjectKind,
  circuit: Circuit,
  code: z.array(CodeUnit).max(16).optional(),
  simulation: SimulationConfig,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const Integrity = z.strictObject({
  algo: z.literal('SHA-256'),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});

export const ProjectFileV1 = z.strictObject({
  $schema: z.string().url().optional(),
  format: z.literal(FORMAT),
  formatVersion: z.literal(FORMAT_VERSION_V1),
  app: z.strictObject({ name: z.string().max(100), version: z.string().max(32) }),
  exportedAt: z.iso.datetime(),
  project: Project,
  integrity: Integrity.optional(),
});

export type GridPoint = z.infer<typeof GridPoint>;
export type PropertyValue = z.infer<typeof PropertyValue>;
export type ComponentInstance = z.infer<typeof ComponentInstance>;
export type PinRef = z.infer<typeof PinRef>;
export type JunctionRef = z.infer<typeof JunctionRef>;
export type WireEnd = z.infer<typeof WireEnd>;
export type Wire = z.infer<typeof Wire>;
export type Junction = z.infer<typeof Junction>;
export type NetLabel = z.infer<typeof NetLabel>;
export type Circuit = z.infer<typeof Circuit>;
export type CodeUnit = z.infer<typeof CodeUnit>;
export type SimulationConfig = z.infer<typeof SimulationConfig>;
export type ProjectKind = z.infer<typeof ProjectKind>;
export type Project = z.infer<typeof Project>;
export type ProjectFileV1 = z.infer<typeof ProjectFileV1>;
