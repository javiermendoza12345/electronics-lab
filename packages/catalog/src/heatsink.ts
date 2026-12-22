import type { PropertyDef } from '@elab/component-sdk';

/** Disipador atornillado a la pieza: baja su temperatura y, con ella, lo que el calor cambia en la pieza. */
export const HEATSINK: PropertyDef = { key: 'heatsink', label: 'Disipador (0 = sin disipador)', type: 'number', unit: '°C/W', default: 0, min: 0, max: 200 };
