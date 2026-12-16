import { ComponentRegistry, defineComponent, type ComponentDefinition } from '@elab/component-sdk';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { GROUND_NET, buildNetlist, pinKey } from './index.js';

const two = (typeId: string, prefix: string, a: string, b: string, kind: 'passive' | 'power' = 'passive'): ComponentDefinition =>
  defineComponent({
    typeId,
    version: 1,
    name: typeId,
    category: kind === 'power' ? 'power' : 'passive',
    refPrefix: prefix,
    pins: [
      { id: a, label: a, kind, position: { x: 0, y: 0 } },
      { id: b, label: b, kind, position: { x: 0, y: 4 } },
    ],
    properties: [],
    symbol: { width: 1, height: 4, shapes: [] },
    models: {},
    docs: { description: typeId },
  });

const registry = new ComponentRegistry();
registry.registerAll([
  two('passive.resistor', 'R', '1', '2'),
  two('power.dc-voltage', 'V', '+', '-', 'power'),
  defineComponent({
    typeId: 'power.ground',
    version: 1,
    name: 'Tierra',
    category: 'power',
    refPrefix: 'GND',
    pins: [{ id: 'G', label: 'GND', kind: 'power', position: { x: 0, y: 0 } }],
    properties: [],
    symbol: { width: 1, height: 1, shapes: [] },
    models: {},
    docs: { description: 'Referencia 0 V' },
  }),
]);
const resolve = (t: string) => registry.get(t);

const comp = (id: string, typeId: string, ref: string): ComponentInstance => ({
  id, typeId, typeVersion: 1, ref, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: {},
});
const wire = (id: string, a: [string, string], b: [string, string]) => ({
  id, from: { componentId: a[0], pinId: a[1] }, to: { componentId: b[0], pinId: b[1] }, points: [],
});

/** Divisor de tensión: V1+ -> R1 -> R2 -> V1-, con tierra en V1-. */
const divider: Circuit = {
  components: [comp('v1', 'power.dc-voltage', 'V1'), comp('r1', 'passive.resistor', 'R1'), comp('r2', 'passive.resistor', 'R2'), comp('g', 'power.ground', 'GND1')],
  wires: [
    wire('w1', ['v1', '+'], ['r1', '1']),
    wire('w2', ['r1', '2'], ['r2', '1']),
    wire('w3', ['r2', '2'], ['v1', '-']),
    wire('w4', ['v1', '-'], ['g', 'G']),
  ],
  junctions: [],
  labels: [],
};

describe('buildNetlist', () => {
  it('deriva tres redes de un divisor de tensión, con tierra 0', () => {
    const nl = buildNetlist(divider, { resolve });
    expect(nl.diagnostics).toEqual([]);
    expect(nl.nets.map((n) => n.id).sort()).toEqual([GROUND_NET, 'N001', 'N002'].sort());
    const ground = nl.nets.find((n) => n.isGround);
    expect(ground?.pins.map((p) => pinKey(p.componentId, p.pinId)).sort()).toEqual(['g:G', 'r2:2', 'v1:-']);
    expect(nl.netOfPin.get('r1:2')).toBe(nl.netOfPin.get('r2:1'));
    expect(nl.netOfPin.get('v1:+')).toBe(nl.netOfPin.get('r1:1'));
  });

  it('une redes a través de uniones y etiquetas, y la etiqueta da nombre a la red', () => {
    const c: Circuit = {
      ...divider,
      wires: [
        { id: 'a', from: { componentId: 'v1', pinId: '+' }, to: { junctionId: 'j1' }, points: [] },
        { id: 'b', from: { junctionId: 'j1' }, to: { componentId: 'r1', pinId: '1' }, points: [] },
        wire('w3', ['r2', '2'], ['v1', '-']),
        wire('w4', ['v1', '-'], ['g', 'G']),
      ],
      junctions: [{ id: 'j1', position: { x: 1, y: 1 } }],
      labels: [
        { id: 'l1', name: 'MID', attachedTo: { componentId: 'r1', pinId: '2' }, position: { x: 0, y: 0 } },
        { id: 'l2', name: 'MID', attachedTo: { componentId: 'r2', pinId: '1' }, position: { x: 0, y: 0 } },
      ],
    };
    const nl = buildNetlist(c, { resolve });
    expect(nl.diagnostics).toEqual([]);
    expect(nl.netOfPin.get('r1:2')).toBe('MID');
    expect(nl.netOfPin.get('r2:1')).toBe('MID');
    expect(nl.netOfPin.get('v1:+')).toBe(nl.netOfPin.get('r1:1'));
  });

  it('todos los símbolos de tierra son el mismo nodo 0, aunque no estén unidos por cable', () => {
    const c: Circuit = {
      ...divider,
      components: [...divider.components, comp('g2', 'power.ground', 'GND2')],
      wires: [...divider.wires.filter((w) => w.id !== 'w3'), wire('w5', ['r2', '2'], ['g2', 'G'])],
    };
    const nl = buildNetlist(c, { resolve });
    expect(nl.netOfPin.get('r2:2')).toBe(GROUND_NET);
    expect(nl.netOfPin.get('v1:-')).toBe(GROUND_NET);
    expect(nl.nets.filter((n) => n.isGround)).toHaveLength(1);
  });

  it('un nombre automático nunca coincide con una etiqueta del usuario', () => {
    const c: Circuit = {
      ...divider,
      labels: [{ id: 'l', name: 'N001', attachedTo: { componentId: 'r1', pinId: '2' }, position: { x: 0, y: 0 } }],
    };
    const ids = buildNetlist(c, { resolve }).nets.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('N001');
  });

  it('una etiqueta GND equivale a tierra', () => {
    const c: Circuit = {
      ...divider,
      components: divider.components.filter((x) => x.id !== 'g'),
      wires: divider.wires.filter((w) => w.id !== 'w4'),
      labels: [{ id: 'l', name: 'GND', attachedTo: { componentId: 'v1', pinId: '-' }, position: { x: 0, y: 0 } }],
    };
    const nl = buildNetlist(c, { resolve });
    expect(nl.netOfPin.get('v1:-')).toBe(GROUND_NET);
    expect(nl.diagnostics).toEqual([]);
  });

  it('avisa de pines flotantes y de falta de tierra', () => {
    const c: Circuit = { components: [comp('r1', 'passive.resistor', 'R1')], wires: [], junctions: [], labels: [] };
    const codes = buildNetlist(c, { resolve }).diagnostics.map((d) => `${d.severity}:${d.code}`);
    expect(codes).toEqual(['warning:FLOATING_PIN', 'warning:FLOATING_PIN', 'error:NO_GROUND']);
  });

  it('marca como error los tipos desconocidos y los cables a pines inexistentes', () => {
    const c: Circuit = {
      ...divider,
      components: [...divider.components, comp('x', 'mystery.part', 'X1')],
      wires: [...divider.wires, wire('bad', ['r1', '1'], ['r1', '99'])],
    };
    const d = buildNetlist(c, { resolve }).diagnostics;
    expect(d.map((x) => x.code)).toEqual(['UNKNOWN_COMPONENT_TYPE', 'INVALID_CONNECTION']);
    expect(d.every((x) => x.source === 'circuit' && x.severity === 'error')).toBe(true);
  });

  it('aplica reglas de conexión prohibida', () => {
    const reg = new ComponentRegistry();
    reg.registerAll([
      registry.get('power.ground')!,
      defineComponent({
        ...registry.get('passive.resistor')!,
        typeId: 'test.guarded',
        connectionRules: [{ pinId: '1', forbidKinds: ['power'] }],
      }),
    ]);
    const c: Circuit = {
      components: [comp('t', 'test.guarded', 'T1'), comp('g', 'power.ground', 'GND1')],
      wires: [wire('a', ['t', '1'], ['g', 'G']), wire('b', ['t', '2'], ['g', 'G'])],
      junctions: [],
      labels: [],
    };
    const d = buildNetlist(c, { resolve: (t) => reg.get(t) }).diagnostics;
    expect(d.map((x) => x.code)).toEqual(['FORBIDDEN_CONNECTION']);
  });
});

describe('buses y zócalos', () => {
  const socket = defineComponent({
    typeId: 'board.socket',
    version: 1,
    name: 'Zócalo',
    category: 'board',
    refPrefix: 'PB',
    pins: [
      { id: 'a', label: 'a', kind: 'passive', position: { x: 0, y: 0 } },
      { id: 'b', label: 'b', kind: 'passive', position: { x: 0, y: 1 } },
      { id: 'c', label: 'c', kind: 'passive', position: { x: 4, y: 0 } },
    ],
    properties: [],
    symbol: { width: 4, height: 1, shapes: [] },
    models: {},
    buses: [['a', 'b']],
    socket: true,
    docs: { description: 'zócalo' },
  });
  const reg = new ComponentRegistry();
  reg.registerAll([socket, two('passive.resistor', 'R', '1', '2')]);
  const res = (t: string) => reg.get(t);

  it('une los pines de un bus y los pines colocados sobre el zócalo, también girados', () => {
    // La resistencia tiene sus pines en (0,0) y (0,4); girada 270° quedan en (10,10) y (14,10).
    const circuit: Circuit = {
      components: [
        { ...comp('s', 'board.socket', 'PB1'), position: { x: 10, y: 9 } },
        { ...comp('r', 'passive.resistor', 'R1'), position: { x: 10, y: 10 }, rotation: 270 },
      ],
      wires: [],
      junctions: [],
      labels: [],
    };
    const nl = buildNetlist(circuit, { resolve: res });
    expect(nl.netOfPin.get(pinKey('s', 'a'))).toBe(nl.netOfPin.get(pinKey('s', 'b')));
    expect(nl.netOfPin.get(pinKey('r', '1'))).toBe(nl.netOfPin.get(pinKey('s', 'b')));
    expect(nl.netOfPin.get(pinKey('r', '2'))).not.toBe(nl.netOfPin.get(pinKey('s', 'c')));
  });
});
