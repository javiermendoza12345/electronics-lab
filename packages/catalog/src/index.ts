import { ComponentRegistry, type ComponentCategory, type ComponentDefinition } from '@elab/component-sdk';
import { ANALOG_COMPONENTS } from './analog.js';
import { BOARDS } from './boards.js';
import { breadboard } from './breadboard.js';
import { COMBINATIONAL_COMPONENTS } from './combinational.js';
import { DIGITAL_COMPONENTS } from './digital.js';
import { ARDUINO_MODULES } from './arduino-modules.js';
import { ARDUINO_PARTS } from './arduino-parts.js';
import { EXTRA_COMPONENTS } from './extra.js';
import { INSTALLATION_PARTS } from './installation.js';
import { INSTRUMENTS } from './instruments.js';
import { PARTS } from './parts.js';
import { ENERGY_PARTS, POWER_CONTROL_PARTS } from './potencia.js';
import { RADIO_PARTS } from './radio.js';
import { blockPort } from './user-parts.js';

export * from './analog.js';
export * from './boards.js';
export * from './breadboard.js';
export * from './digital.js';
export * from './combinational.js';
export * from './extra.js';
export * from './arduino-modules.js';
export * from './arduino-parts.js';
export * from './installation.js';
export * from './instruments.js';
export * from './parts.js';
export * from './potencia.js';
export * from './radio.js';
export * from './user-parts.js';

/** Catálogo completo disponible en esta versión. */
export const ALL_COMPONENTS: readonly ComponentDefinition[] = [...ANALOG_COMPONENTS, ...PARTS, ...EXTRA_COMPONENTS, ...POWER_CONTROL_PARTS, ...ENERGY_PARTS, ...INSTALLATION_PARTS, ...RADIO_PARTS, ...ARDUINO_PARTS, ...ARDUINO_MODULES, ...INSTRUMENTS, ...DIGITAL_COMPONENTS, ...COMBINATIONAL_COMPONENTS, ...BOARDS, breadboard, blockPort];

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
  installation: 'Instalación eléctrica',
  instrument: 'Instrumentos',
  digital: 'Digital',
  board: 'Placas',
  sensor: 'Sensores',
  actuator: 'Actuadores',
  display: 'Pantallas',
  custom: 'Mis piezas',
};
