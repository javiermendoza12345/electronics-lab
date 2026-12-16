import { ComponentRegistry, type ComponentCategory, type ComponentDefinition } from '@elab/component-sdk';
import { ANALOG_COMPONENTS } from './analog.js';
import { BOARDS } from './boards.js';
import { DIGITAL_COMPONENTS } from './digital.js';
import { INSTRUMENTS } from './instruments.js';

export * from './analog.js';
export * from './boards.js';
export * from './digital.js';
export * from './instruments.js';

/** Catálogo completo disponible en esta versión. */
export const ALL_COMPONENTS: readonly ComponentDefinition[] = [...ANALOG_COMPONENTS, ...INSTRUMENTS, ...DIGITAL_COMPONENTS, ...BOARDS];

/** Crea un registro con todo el catálogo. */
export function createCatalog(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerAll(ALL_COMPONENTS);
  return registry;
}

export const CATEGORY_LABELS: Readonly<Record<ComponentCategory, string>> = {
  passive: 'Pasivos',
  semiconductor: 'Semiconductores',
  power: 'Alimentación',
  electromechanical: 'Electromecánicos',
  instrument: 'Instrumentos',
  digital: 'Digital',
  board: 'Placas',
  sensor: 'Sensores',
  actuator: 'Actuadores',
  display: 'Pantallas',
};
