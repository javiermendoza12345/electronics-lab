/**
 * Tipos del SDK de componentes. Una {@link ComponentDefinition} describe un TIPO de
 * componente (código versionado con la app); una instancia en un circuito solo
 * guarda `typeId`, `typeVersion` y valores de propiedades.
 */

export type PinKind =
  | 'passive'
  | 'power'
  | 'digital-in'
  | 'digital-out'
  | 'digital-io'
  | 'analog-in'
  | 'analog-out';

export interface GridPoint {
  readonly x: number;
  readonly y: number;
}

export interface PinDef {
  /** Identificador estable dentro del componente: 'A', 'K', 'D13', 'VCC'. */
  readonly id: string;
  readonly label: string;
  readonly kind: PinKind;
  /** Posición relativa al origen del símbolo, en unidades de rejilla. */
  readonly position: GridPoint;
  readonly polarity?: '+' | '-';
  /** El pin es la referencia de 0 V del circuito (por ejemplo, GND de una placa). */
  readonly ground?: boolean;
}

interface PropertyDefBase {
  readonly key: string;
  readonly label: string;
  readonly description?: string;
}

export interface NumberPropertyDef extends PropertyDefBase {
  readonly type: 'number';
  readonly default: number;
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
}

export interface EnumPropertyDef extends PropertyDefBase {
  readonly type: 'enum';
  readonly default: string;
  readonly options: readonly string[];
}

export interface BooleanPropertyDef extends PropertyDefBase {
  readonly type: 'boolean';
  readonly default: boolean;
}

export interface StringPropertyDef extends PropertyDefBase {
  readonly type: 'string';
  readonly default: string;
  readonly maxLength?: number;
}

export type PropertyDef = NumberPropertyDef | EnumPropertyDef | BooleanPropertyDef | StringPropertyDef;

export type PropertyValue = number | string | boolean;

export type ComponentCategory =
  | 'passive'
  | 'semiconductor'
  | 'power'
  | 'electromechanical'
  | 'installation'
  | 'instrument'
  | 'digital'
  | 'board'
  | 'sensor'
  | 'actuator'
  | 'display'
  /** Piezas y bloques que crea el usuario. */
  | 'custom';

/** Identificadores de motores que pueden aportar un modelo de comportamiento. */
export type EngineId = 'ngspice' | 'mna' | 'digital' | 'avr' | 'rp2040' | 'plc';

/**
 * Enlace entre un componente y un motor. `kind` es interpretado por el adaptador del
 * motor; por ejemplo, para ngspice `{ kind: 'spice-element', prefix: 'R' }`.
 */
export interface ModelBinding {
  readonly kind: string;
  readonly [option: string]: unknown;
}

export interface ConnectionRule {
  /** Pin al que aplica la regla. */
  readonly pinId: string;
  /** Tipos de pin con los que no debe compartir red. */
  readonly forbidKinds?: readonly PinKind[];
  /** Si es true, dejar el pin sin conectar es un error (por defecto es un aviso). */
  readonly required?: boolean;
  /** Si es true, dejarlo sin conectar es normal y no genera aviso (pines de una placa). */
  readonly optional?: boolean;
}

/** Descripción declarativa del símbolo; el editor Konva la interpreta. */
export interface SymbolSpec {
  readonly width: number;
  readonly height: number;
  readonly shapes: readonly SymbolShape[];
}

export type SymbolShape =
  | { readonly type: 'line'; readonly points: readonly number[] }
  | { readonly type: 'rect'; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly type: 'circle'; readonly x: number; readonly y: number; readonly radius: number }
  | { readonly type: 'polygon'; readonly points: readonly number[]; readonly filled?: boolean }
  | { readonly type: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly size?: number };

export interface ComponentDefinition {
  /** Identificador global con espacio de nombres: 'passive.resistor'. */
  readonly typeId: string;
  readonly version: number;
  readonly name: string;
  readonly category: ComponentCategory;
  /** Prefijo de referencia para R1, C2, D3... */
  readonly refPrefix: string;
  readonly pins: readonly PinDef[];
  readonly properties: readonly PropertyDef[];
  readonly symbol: SymbolSpec;
  /** Propiedad cuyo valor se muestra junto al símbolo (por ejemplo `resistance`). */
  readonly valueProperty?: string;
  readonly models: Readonly<Partial<Record<EngineId, ModelBinding>>>;
  readonly connectionRules?: readonly ConnectionRule[];
  /**
   * Grupos de pines unidos internamente (las tiras de una protoboard): forman una sola
   * red aunque ningún cable los una.
   */
  readonly buses?: readonly (readonly string[])[];
  /**
   * Zócalo: el pin de cualquier otro componente colocado exactamente sobre uno de sus
   * pines queda conectado a él, como una pata insertada en un agujero.
   */
  readonly socket?: boolean;
  readonly docs: {
    readonly description: string;
    readonly examples?: readonly string[];
  };
}
