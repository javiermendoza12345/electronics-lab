import type { ComponentDefinition, NumberPropertyDef, PropertyDef, PropertyValue, StringPropertyDef } from './types.js';

export class ComponentDefinitionError extends Error {
  constructor(
    readonly typeId: string,
    readonly problems: readonly string[],
  ) {
    super(`Definición de componente inválida "${typeId}": ${problems.join('; ')}`);
    this.name = 'ComponentDefinitionError';
  }
}

const TYPE_ID = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const IDENT = /^[A-Za-z0-9_+-]+$/;

/** Devuelve la lista de problemas de una definición; vacía si es válida. */
export function validateDefinition(def: ComponentDefinition): string[] {
  const pinIds = new Set(def.pins.map((p) => p.id));
  return [...identityProblems(def), ...pinProblems(def), ...propertyProblems(def), ...ruleProblems(def, pinIds), ...busProblems(def, pinIds)];
}

function identityProblems(def: ComponentDefinition): string[] {
  const problems: string[] = [];
  if (!TYPE_ID.test(def.typeId)) problems.push(`typeId debe tener forma "categoria.nombre"`);
  if (!Number.isInteger(def.version) || def.version < 1) problems.push('version debe ser un entero >= 1');
  if (def.name.trim() === '') problems.push('name vacío');
  if (!/^[A-Z]+$/.test(def.refPrefix)) problems.push('refPrefix debe ser letras mayúsculas');
  return problems;
}

function pinProblems(def: ComponentDefinition): string[] {
  if (def.pins.length === 0) return ['debe tener al menos un pin'];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const pin of def.pins) {
    if (!IDENT.test(pin.id)) problems.push(`pin "${pin.id}" con identificador inválido`);
    if (seen.has(pin.id)) problems.push(`pin "${pin.id}" duplicado`);
    seen.add(pin.id);
    if (!Number.isInteger(pin.position.x) || !Number.isInteger(pin.position.y)) {
      problems.push(`pin "${pin.id}" fuera de la rejilla (coordenadas enteras)`);
    }
  }
  return problems;
}

function propertyProblems(def: ComponentDefinition): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const prop of def.properties) {
    if (keys.has(prop.key)) problems.push(`propiedad "${prop.key}" duplicada`);
    keys.add(prop.key);
    const err = checkPropertyValue(prop, prop.default);
    if (err) problems.push(`default de "${prop.key}": ${err}`);
  }
  if (def.valueProperty !== undefined && !keys.has(def.valueProperty)) {
    problems.push(`valueProperty "${def.valueProperty}" no es una propiedad`);
  }
  return problems;
}

function ruleProblems(def: ComponentDefinition, pinIds: ReadonlySet<string>): string[] {
  return (def.connectionRules ?? [])
    .filter((rule) => !pinIds.has(rule.pinId))
    .map((rule) => `regla de conexión sobre pin inexistente "${rule.pinId}"`);
}

function busProblems(def: ComponentDefinition, pinIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const bus of def.buses ?? []) {
    if (bus.length < 2) problems.push('un bus debe unir al menos dos pines');
    for (const pin of bus) {
      if (!pinIds.has(pin)) problems.push(`bus con pin inexistente "${pin}"`);
      if (seen.has(pin)) problems.push(`pin "${pin}" en más de un bus`);
      seen.add(pin);
    }
  }
  return problems;
}

/** Valida un valor frente a su definición de propiedad. Devuelve el error o null. */
export function checkPropertyValue(prop: PropertyDef, value: PropertyValue): string | null {
  switch (prop.type) {
    case 'number':
      return checkNumber(prop, value);
    case 'enum':
      return typeof value === 'string' && prop.options.includes(value) ? null : `debe ser uno de: ${prop.options.join(', ')}`;
    case 'boolean':
      return typeof value === 'boolean' ? null : 'debe ser booleano';
    case 'string':
      return checkString(prop, value);
  }
}

function checkNumber(prop: NumberPropertyDef, value: PropertyValue): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'debe ser un número finito';
  if (prop.min !== undefined && value < prop.min) return `menor que el mínimo ${prop.min}`;
  if (prop.max !== undefined && value > prop.max) return `mayor que el máximo ${prop.max}`;
  return null;
}

function checkString(prop: StringPropertyDef, value: PropertyValue): string | null {
  if (typeof value !== 'string') return 'debe ser texto';
  if (prop.maxLength !== undefined && value.length > prop.maxLength) return `supera ${prop.maxLength} caracteres`;
  return null;
}

/**
 * Declara un componente. Valida la definición en el momento de cargarla para que un
 * error en el catálogo falle pronto (y en las pruebas), no en el editor.
 */
export function defineComponent<const T extends ComponentDefinition>(def: T): T {
  const problems = validateDefinition(def);
  if (problems.length > 0) throw new ComponentDefinitionError(def.typeId, problems);
  return Object.freeze(def);
}

/** Valores por defecto de todas las propiedades de una definición. */
export function defaultProps(def: ComponentDefinition): Record<string, PropertyValue> {
  return Object.fromEntries(def.properties.map((p) => [p.key, p.default]));
}
