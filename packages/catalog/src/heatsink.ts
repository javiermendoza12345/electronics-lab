import type { PropertyDef } from '@elab/component-sdk';

/** Disipador atornillado a la pieza: solo cuenta en el análisis térmico, no en el eléctrico. */
export const HEATSINK: PropertyDef = { key: 'heatsink', label: 'Disipador (0 = sin disipador)', type: 'number', unit: '°C/W', default: 0, min: 0, max: 200 };
