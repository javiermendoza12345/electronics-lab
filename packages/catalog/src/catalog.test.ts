import { validateDefinition } from '@elab/component-sdk';
import { describe, expect, it } from 'vitest';
import { ALL_COMPONENTS, createCatalog } from './index.js';

describe('catálogo', () => {
  it('todas las definiciones son válidas y los typeId son únicos', () => {
    for (const def of ALL_COMPONENTS) expect(validateDefinition(def), def.typeId).toEqual([]);
    expect(createCatalog().list()).toHaveLength(ALL_COMPONENTS.length);
  });

  it('los componentes analógicos declaran el mismo elemento para ngspice y MNA', () => {
    for (const def of ALL_COMPONENTS.filter((d) => d.models.avr === undefined && d.models.digital === undefined)) {
      expect(def.models.ngspice?.kind, def.typeId).toBe('analog');
      expect(def.models.mna, def.typeId).toEqual(def.models.ngspice);
    }
  });

  it('las placas solo tienen modelo en MNA (co-simulación) y en el motor AVR', () => {
    for (const def of ALL_COMPONENTS.filter((d) => d.models.avr !== undefined)) {
      expect(def.models.ngspice, def.typeId).toBeUndefined();
      expect(def.models.mna, def.typeId).toEqual({ kind: 'analog', element: 'MCU' });
      expect(def.models.avr?.kind, def.typeId).toBe('mcu');
      expect(def.pins.filter((p) => p.ground === true).map((p) => p.id), def.typeId).toEqual(['GND2', 'GND']);
    }
  });

  it('los componentes digitales solo tienen modelo lógico y sus salidas no admiten otra salida', () => {
    const digital = ALL_COMPONENTS.filter((d) => d.models.digital !== undefined);
    expect(digital).toHaveLength(16);
    for (const def of digital) {
      expect(def.models.ngspice, def.typeId).toBeUndefined();
      expect(def.models.mna, def.typeId).toBeUndefined();
      for (const pin of def.pins.filter((p) => p.kind === 'digital-out')) {
        expect(def.connectionRules?.find((r) => r.pinId === pin.id)?.forbidKinds, `${def.typeId}.${pin.id}`).toEqual(['digital-out']);
      }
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
