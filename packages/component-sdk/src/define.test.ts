import { describe, expect, it } from 'vitest';
import { ComponentDefinitionError, ComponentRegistry, checkPropertyValue, defaultProps, defineComponent } from './index.js';
import type { ComponentDefinition } from './index.js';

const resistor: ComponentDefinition = {
  typeId: 'passive.resistor',
  version: 1,
  name: 'Resistencia',
  category: 'passive',
  refPrefix: 'R',
  pins: [
    { id: '1', label: '1', kind: 'passive', position: { x: 0, y: 0 } },
    { id: '2', label: '2', kind: 'passive', position: { x: 4, y: 0 } },
  ],
  properties: [{ key: 'resistance', label: 'Resistencia', type: 'number', unit: 'Ω', default: 1000, min: 1e-6 }],
  symbol: { width: 4, height: 1, shapes: [{ type: 'rect', x: 1, y: 0, width: 2, height: 1 }] },
  models: { ngspice: { kind: 'spice-element', prefix: 'R' } },
  docs: { description: 'Resistencia lineal.' },
};

describe('defineComponent', () => {
  it('acepta una definición válida y la congela', () => {
    const def = defineComponent(resistor);
    expect(Object.isFrozen(def)).toBe(true);
    expect(defaultProps(def)).toEqual({ resistance: 1000 });
  });

  it('rechaza pines duplicados, typeId sin espacio de nombres y defaults fuera de rango', () => {
    const bad: ComponentDefinition = {
      ...resistor,
      typeId: 'resistor',
      pins: [resistor.pins[0]!, resistor.pins[0]!],
      properties: [{ key: 'r', label: 'R', type: 'number', default: -1, min: 0 }],
    };
    let error: unknown;
    try {
      defineComponent(bad);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ComponentDefinitionError);
    const problems = (error as ComponentDefinitionError).problems.join(' | ');
    expect(problems).toMatch(/typeId/);
    expect(problems).toMatch(/duplicado/);
    expect(problems).toMatch(/mínimo/);
  });

  it('rechaza pines fuera de la rejilla y valueProperty inexistente', () => {
    const offGrid = { ...resistor, pins: [{ ...resistor.pins[0]!, position: { x: 0.5, y: 0 } }, resistor.pins[1]!] };
    expect(() => defineComponent(offGrid)).toThrow(/rejilla/);
    expect(() => defineComponent({ ...resistor, valueProperty: 'nope' })).toThrow(/valueProperty/);
  });

  it('rechaza reglas de conexión sobre pines inexistentes', () => {
    expect(() => defineComponent({ ...resistor, connectionRules: [{ pinId: 'X', required: true }] })).toThrow(/inexistente/);
  });
});

describe('checkPropertyValue', () => {
  it('valida enums, booleanos y textos', () => {
    expect(checkPropertyValue({ key: 'c', label: 'c', type: 'enum', default: 'red', options: ['red', 'green'] }, 'blue')).toMatch(/uno de/);
    expect(checkPropertyValue({ key: 'b', label: 'b', type: 'boolean', default: false }, true)).toBeNull();
    expect(checkPropertyValue({ key: 's', label: 's', type: 'string', default: '', maxLength: 3 }, 'abcd')).toMatch(/supera/);
    expect(checkPropertyValue({ key: 'n', label: 'n', type: 'number', default: 0 }, Number.NaN)).toMatch(/finito/);
  });
});

describe('ComponentRegistry', () => {
  it('registra, consulta por motor e impide duplicados', () => {
    const reg = new ComponentRegistry();
    reg.register(defineComponent(resistor));
    expect(reg.get('passive.resistor')?.name).toBe('Resistencia');
    expect(reg.supportedBy('ngspice')).toHaveLength(1);
    expect(reg.supportedBy('digital')).toHaveLength(0);
    expect(() => reg.register(resistor)).toThrow(/ya está registrado/);
  });
});
