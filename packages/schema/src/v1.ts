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
  /** Grupo del editor: los componentes con el mismo grupo se seleccionan y mueven juntos. */
  group: Id.optional(),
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

const Percent = Finite.min(0).max(100);

export const Variation = z.strictObject({
  mode: z.enum(['none', 'sweep', 'montecarlo']),
  sweep: z
    .strictObject({
      /** Pieza y propiedad numérica que cambian. */
      componentId: Id,
      property: z.string().min(1).max(64),
      from: Finite,
      to: Finite,
      steps: z.number().int().min(2).max(100),
      scale: z.enum(['lin', 'log']),
    })
    .optional(),
  monteCarlo: z
    .strictObject({
      runs: z.number().int().min(2).max(500),
      /** La misma semilla repite los mismos circuitos. */
      seed: z.number().int().min(0).max(4_294_967_295),
      /** Tolerancias (± %) de cada clase de pieza. */
      resistor: Percent,
      capacitor: Percent,
      inductor: Percent,
      /** Dispersión de la ganancia (hFE) de los transistores bipolares. */
      gain: Percent,
    })
    .optional(),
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
  /** Temperatura del aire alrededor del circuito (°C), para el análisis térmico; 25 si falta. */
  ambient: Finite.min(-55).max(150).optional(),
  /** Repetir el análisis cambiando un valor (barrido) o todos según su tolerancia (Monte Carlo). */
  variation: Variation.optional(),
});

/** Columnas de un escalón de Ladder. */
export const LADDER_COLUMNS = 8;
/** Filas como máximo de un escalón (ramas en paralelo). */
export const LADDER_MAX_ROWS = 8;

const PlcIdent = z.string().regex(/^[A-Za-z_]\w{0,31}$/, 'nombre de variable inválido');
/** Variable, miembro de un bloque (T1.Q) o dirección de E/S (%IX0.0). */
const PlcOperand = z.string().max(64);

export const PlcVariableDecl = z.strictObject({
  name: PlcIdent,
  type: z.enum(['BOOL', 'INT', 'DINT', 'REAL', 'TIME']),
  address: z.string().max(16).optional(),
  initial: z.string().max(64).optional(),
  comment: z.string().max(200).optional(),
});

export const LadderCell = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('wire') }),
  z.strictObject({ kind: z.literal('contact'), operand: PlcOperand, mode: z.enum(['no', 'nc', 'p', 'n']) }),
  z.strictObject({ kind: z.literal('coil'), operand: PlcOperand, mode: z.enum(['normal', 'negated', 'set', 'reset']) }),
  z.strictObject({
    kind: z.literal('fb'),
    instance: PlcIdent,
    type: z.enum(['TON', 'TOF', 'TP', 'CTU', 'CTD']),
    /** Tiempo (T#5s) o valor de preselección. */
    preset: z.string().max(64),
    /** Reset (CTU) o carga (CTD); vacío = FALSE. */
    reset: PlcOperand.optional(),
  }),
]);

export const LadderRung = z.strictObject({
  comment: z.string().max(500),
  /** Celdas por fila; null = vacía. */
  cells: z.array(z.array(LadderCell.nullable()).length(LADDER_COLUMNS)).min(1).max(LADDER_MAX_ROWS),
  /** links[r][c]: unión vertical entre la fila r y la r+1 en el borde izquierdo de la columna c. */
  links: z.array(z.array(z.boolean()).length(LADDER_COLUMNS)).max(LADDER_MAX_ROWS),
});

export const FBD_BLOCK_TYPES = ['input', 'output', 'AND', 'OR', 'XOR', 'NOT', 'TON', 'TOF', 'TP', 'CTU', 'CTD', 'R_TRIG', 'F_TRIG', 'SR', 'RS', 'GT', 'GE', 'LT', 'LE', 'EQ', 'NE', 'ADD', 'SUB', 'MUL', 'DIV', 'SEL'] as const;

export const FbdBlock = z.strictObject({
  id: Id,
  type: z.enum(FBD_BLOCK_TYPES),
  x: z.number().int().min(0).max(200),
  y: z.number().int().min(0).max(200),
  /** input: variable, dirección o constante; output: variable o dirección de salida. */
  operand: PlcOperand.optional(),
  /** Bloques de función: nombre de la instancia. */
  instance: PlcIdent.optional(),
});

export const FbdPinRef = z.strictObject({ block: Id, pin: z.string().min(1).max(8) });
export const FbdWire = z.strictObject({ from: FbdPinRef, to: FbdPinRef });

export const PlcProgram = z.strictObject({
  language: z.enum(['st', 'ld', 'fbd']),
  /** Periodo del ciclo de escaneo en ms. */
  cycleMs: z.number().int().min(1).max(1000),
  /** Proceso visual conectado a las E/S. */
  process: z.enum(['none', 'start-stop', 'traffic-light', 'tank', 'conveyor', 'elevator']),
  st: z.string().max(200_000),
  variables: z.array(PlcVariableDecl).max(256),
  rungs: z.array(LadderRung).max(200),
  blocks: z.array(FbdBlock).max(500),
  wires: z.array(FbdWire).max(2_000),
});

/** Trazo del símbolo de una pieza propia, en unidades de rejilla (igual que el SDK). */
const ShapeCoord = Finite.min(-200).max(200);
export const SymbolShape = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('line'), points: z.array(ShapeCoord).min(4).max(400) }),
  z.strictObject({ type: z.literal('rect'), x: ShapeCoord, y: ShapeCoord, width: Finite.positive().max(400), height: Finite.positive().max(400) }),
  z.strictObject({ type: z.literal('circle'), x: ShapeCoord, y: ShapeCoord, radius: Finite.positive().max(200) }),
  z.strictObject({ type: z.literal('polygon'), points: z.array(ShapeCoord).min(6).max(400), filled: z.boolean().optional() }),
  z.strictObject({ type: z.literal('text'), x: ShapeCoord, y: ShapeCoord, text: z.string().min(1).max(40), size: Finite.min(4).max(64).optional() }),
]);

const GridInt = z.number().int().min(-200).max(200);
export const LibraryPin = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9_+-]{1,16}$/, 'identificador de pin inválido'),
  label: z.string().max(32),
  position: z.strictObject({ x: GridInt, y: GridInt }),
});

/** Parámetro numérico de una pieza propia (los `params:` de un `.subckt`). */
export const LibraryParam = z.strictObject({
  key: z.string().regex(/^[A-Za-z_]\w{0,31}$/, 'nombre de parámetro inválido'),
  label: z.string().min(1).max(64),
  default: Finite,
  unit: z.string().max(8).optional(),
});

/**
 * Modelo SPICE de una pieza propia: el texto del `.subckt` (con sus `.model` y
 * subcircuitos auxiliares) y qué pin del símbolo va a cada puerto, en orden. Solo lo
 * simula ngspice.
 */
export const SpicePartModel = z.strictObject({
  kind: z.literal('spice'),
  subckt: z.string().regex(/^[^\s]{1,64}$/, 'nombre de subcircuito inválido'),
  text: z.string().min(1).max(200_000),
  /** Pin del símbolo conectado a cada puerto del `.subckt`, en el orden de sus puertos. */
  ports: z.array(z.string().max(16)).min(1).max(64),
});

/** Bloque reutilizable: un circuito con «puertos» que se coloca como una sola pieza. */
export const BlockPartModel = z.strictObject({
  kind: z.literal('block'),
  circuit: Circuit,
});

/** Pieza de la biblioteca del usuario (símbolo dibujado por él y su modelo). */
export const LibraryPart = z.strictObject({
  typeId: z.string().regex(/^user\.[a-z0-9][a-z0-9-]{0,62}$/, 'typeId de pieza propia inválido'),
  version: z.number().int().min(1),
  name: z.string().min(1).max(64),
  refPrefix: z.string().regex(/^[A-Z]{1,4}$/, 'prefijo de referencia inválido'),
  description: z.string().max(2_000),
  pins: z.array(LibraryPin).min(1).max(64),
  symbol: z.strictObject({ width: Finite.positive().max(400), height: Finite.positive().max(400), shapes: z.array(SymbolShape).max(500) }),
  params: z.array(LibraryParam).max(16),
  model: z.discriminatedUnion('kind', [SpicePartModel, BlockPartModel]),
});

/**
 * Placa hecha en KiCad y traída al proyecto. Se guarda su archivo entero (sin identificadores,
 * comprimido con deflate y en base64url) para poder devolverla a KiCad sin perder nada; al
 * abrirla se vuelve a leer.
 */
export const ImportedBoard = z.strictObject({
  format: z.literal('kicad_pcb'),
  name: z.string().min(1).max(200),
  data: z.string().max(4_000_000).regex(/^[A-Za-z0-9_-]+$/, 'datos de placa inválidos'),
  /** A qué pin del circuito corresponde cada patilla de la placa («U1.8»). */
  links: z.array(z.strictObject({ componentId: Id, pinId: z.string().min(1).max(64), pad: z.string().min(1).max(80) })).max(20_000),
});

export const ProjectKind = z.enum(['analog', 'digital', 'arduino', 'plc', 'mixed']);

/** Textos del informe de práctica. Quién lo firma no se guarda aquí: el proyecto se comparte. */
export const PracticeReport = z.strictObject({
  objective: z.string().max(20_000).optional(),
  procedure: z.string().max(20_000).optional(),
  conclusions: z.string().max(20_000).optional(),
});

export const Project = z.strictObject({
  id: Id,
  name: z.string().min(1).max(200),
  kind: ProjectKind,
  circuit: Circuit,
  code: z.array(CodeUnit).max(16).optional(),
  plc: PlcProgram.optional(),
  /** Piezas propias y bloques que usa el circuito: viajan con el proyecto. */
  library: z.array(LibraryPart).max(200).optional(),
  /** Placa importada: manda sobre la que se traza a partir del circuito. */
  board: ImportedBoard.optional(),
  simulation: SimulationConfig,
  report: PracticeReport.optional(),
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
export type Variation = z.infer<typeof Variation>;
export type SimulationConfig = z.infer<typeof SimulationConfig>;
export type ImportedBoard = z.infer<typeof ImportedBoard>;
export type ProjectKind = z.infer<typeof ProjectKind>;
export type PlcVariableDecl = z.infer<typeof PlcVariableDecl>;
export type LadderCell = z.infer<typeof LadderCell>;
export type LadderRung = z.infer<typeof LadderRung>;
export type FbdBlockType = (typeof FBD_BLOCK_TYPES)[number];
export type FbdBlock = z.infer<typeof FbdBlock>;
export type FbdPinRef = z.infer<typeof FbdPinRef>;
export type FbdWire = z.infer<typeof FbdWire>;
export type PlcProgram = z.infer<typeof PlcProgram>;
export type PracticeReport = z.infer<typeof PracticeReport>;
export type Project = z.infer<typeof Project>;
export type SymbolShapeData = z.infer<typeof SymbolShape>;
export type LibraryPin = z.infer<typeof LibraryPin>;
export type LibraryParam = z.infer<typeof LibraryParam>;
export type SpicePartModel = z.infer<typeof SpicePartModel>;
export type BlockPartModel = z.infer<typeof BlockPartModel>;
export type LibraryPart = z.infer<typeof LibraryPart>;
export type ProjectFileV1 = z.infer<typeof ProjectFileV1>;
