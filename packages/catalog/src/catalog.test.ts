import { validateDefinition } from '@elab/component-sdk';
import { describe, expect, it } from 'vitest';
import { ALL_COMPONENTS, createCatalog } from './index.js';

describe('catálogo', () => {
  it('todas las definiciones son válidas y los typeId son únicos', () => {
    for (const def of ALL_COMPONENTS) expect(validateDefinition(def), def.typeId).toEqual([]);
    expect(createCatalog().list()).toHaveLength(ALL_COMPONENTS.length);
  });

  it('todos declaran el mismo elemento analógico para ngspice y MNA', () => {
    for (const def of ALL_COMPONENTS) {
      expect(def.models.ngspice?.kind, def.typeId).toBe('analog');
      expect(def.models.mna, def.typeId).toEqual(def.models.ngspice);
    }
  });

  it('los pines de cada componente están en posiciones distintas', () => {
    for (const def of ALL_COMPONENTS) {
      const keys = def.pins.map((p) => `${p.position.x},${p.position.y}`);
      expect(new Set(keys).size, def.typeId).toBe(keys.length);
    }
  });

  it('las figuras solo usan coordenadas finitas', () => {
    for (const def of ALL_COMPONENTS) {
      for (const shape of def.symbol.shapes) {
        const nums = Object.values(shape).flat().filter((v): v is number => typeof v === 'number');
        expect(nums.every(Number.isFinite), def.typeId).toBe(true);
      }
    }
  });
});
