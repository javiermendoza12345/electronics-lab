import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import {
  DIODE_MODELS,
  GROUND,
  LED_MODELS,
  MnaError,
  VT,
  lowerToAnalog,
  mnaOperatingPoint,
  mnaTransient,
  probeValues,
  sampleAt,
  toSpice,
  type AnalogCircuit,
  type Element,
} from './index.js';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

const el = (e: Omit<Element, 'componentId'> & Record<string, unknown>): Element => ({ componentId: 'x', ...e }) as Element;
const circuit = (nodes: string[], elements: Element[]): AnalogCircuit => ({ nodes, elements, probes: [] });

/** Corriente del diodo en serie con R desde V (solución de referencia por bisección). */
function diodeCurrent(v: number, r: number, model: { is: number; n: number; rs: number }): number {
  let lo = 0;
  let hi = v / r;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const vd = model.n * VT * Math.log(mid / model.is + 1);
    if (mid * (r + model.rs) + vd > v) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

describe('solver MNA frente a soluciones analíticas', () => {
  it('divisor de tensión y corriente de la fuente (convención SPICE)', () => {
    const r = mnaOperatingPoint(
      circuit(['in', 'mid'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 9 }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: 'mid', value: 1000 }),
        el({ kind: 'R', name: 'R_R2', a: 'mid', b: GROUND, value: 2000 }),
      ]),
    );
    expect(r.voltages['mid']![0]).toBeCloseTo(6, 6);
    expect(r.currents['V_V1']![0]).toBeCloseTo(-0.003, 9);
  });

  it('fuente de corriente: 1 mA por 2 kΩ da 2 V', () => {
    const r = mnaOperatingPoint(
      circuit(['a'], [el({ kind: 'I', name: 'I_I1', p: GROUND, n: 'a', dc: 1e-3 }), el({ kind: 'R', name: 'R_R1', a: 'a', b: GROUND, value: 2000 })]),
    );
    expect(r.voltages['a']![0]).toBeCloseTo(2, 6);
  });

  it('diodo 1N4148 en serie con 1 kΩ a 5 V: coincide con Shockley + RS', () => {
    const model = DIODE_MODELS['1N4148']!;
    const r = mnaOperatingPoint(
      circuit(['in', 'a'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 5 }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: 'a', value: 1000 }),
        el({ kind: 'D', name: 'D_D1', a: 'a', k: GROUND, model }),
      ]),
    );
    const i = diodeCurrent(5, 1000, model);
    expect(-r.currents['V_V1']![0]!).toBeCloseTo(i, 9);
    expect(r.voltages['a']![0]).toBeCloseTo(5 - 1000 * i, 5);
  });

  it('LED rojo con 330 Ω a 5 V: unos 1,8 V y 9,7 mA', () => {
    const r = mnaOperatingPoint(
      circuit(['in', 'a'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 5 }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: 'a', value: 330 }),
        el({ kind: 'D', name: 'D_D1', a: 'a', k: GROUND, model: LED_MODELS['rojo']! }),
      ]),
    );
    const vf = r.voltages['a']![0]!;
    expect(vf).toBeGreaterThan(1.75);
    expect(vf).toBeLessThan(1.85);
  });

  it('carga RC: v(t) = 5(1 − e^(−t/τ)) con error < 0,1 %', () => {
    const r = mnaTransient(
      circuit(['in', 'out'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 5 }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: 'out', value: 1000 }),
        el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: 1e-6, ic: 0 }),
      ]),
      5e-6,
      5e-3,
    );
    expect(r.voltages['out']![0]).toBeCloseTo(0, 6);
    for (const t of [0.5e-3, 1e-3, 2e-3, 5e-3]) {
      const v = sampleAt(r.axis!, r.voltages['out']!, t);
      expect(Math.abs(v - 5 * (1 - Math.exp(-t / 1e-3)))).toBeLessThan(5e-3);
    }
  });

  it('RLC serie subamortiguado: tensión del condensador analítica con error < 0,5 %', () => {
    const R = 10;
    const L = 1e-3;
    const C = 1e-6;
    const a = R / (2 * L);
    const wd = Math.sqrt(1 / (L * C) - a * a);
    const exact = (t: number) => 1 - Math.exp(-a * t) * (Math.cos(wd * t) + (a / wd) * Math.sin(wd * t));
    const r = mnaTransient(
      circuit(['in', 'm', 'out'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 1 }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: 'm', value: R }),
        el({ kind: 'L', name: 'L_L1', a: 'm', b: 'out', value: L, ic: 0 }),
        el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: C, ic: 0 }),
      ]),
      2e-7,
      1e-3,
    );
    for (const t of [5e-5, 1e-4, 2e-4, 4e-4, 8e-4]) {
      expect(Math.abs(sampleAt(r.axis!, r.voltages['out']!, t) - exact(t))).toBeLessThan(5e-3);
    }
    // La corriente de la bobina es la del condensador: C·dv/dt en el primer pico ≈ 0.
    expect(Math.abs(sampleAt(r.axis!, r.currents['L_L1']!, Math.PI / wd))).toBeLessThan(2e-3);
  });

  it('fuente sinusoidal: sigue offset + A·sen(2πft)', () => {
    const r = mnaTransient(
      circuit(['in'], [
        el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 1, sine: { offset: 1, amplitude: 2, frequency: 50, phaseDeg: 0 } }),
        el({ kind: 'R', name: 'R_R1', a: 'in', b: GROUND, value: 100 }),
      ]),
      1e-4,
      0.04,
    );
    expect(sampleAt(r.axis!, r.voltages['in']!, 0.005)).toBeCloseTo(3, 6);
    expect(sampleAt(r.axis!, r.voltages['in']!, 0.015)).toBeCloseTo(-1, 6);
  });

  it('dos fuentes ideales en paralelo con distinto valor: error claro, no un resultado falso', () => {
    const c = circuit(['a'], [el({ kind: 'V', name: 'V_V1', p: 'a', n: GROUND, dc: 5 }), el({ kind: 'V', name: 'V_V2', p: 'a', n: GROUND, dc: 3 })]);
    expect(() => mnaOperatingPoint(c)).toThrow(MnaError);
  });

  it('un nodo flotante (solo un condensador) no rompe el punto de operación', () => {
    const r = mnaOperatingPoint(
      circuit(['in', 'f'], [el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 5 }), el({ kind: 'C', name: 'C_C1', a: 'in', b: 'f', value: 1e-6, ic: 0 })]),
    );
    expect(Number.isFinite(r.voltages['f']![0]!)).toBe(true);
  });

  it('redes aisladas (instrumentos sin conectar) no vuelven singular el transitorio', () => {
    const r = mnaTransient(
      circuit(
        ['in', 'out', 'iso1', 'iso2'],
        [
          el({ kind: 'V', name: 'V_V1', p: 'in', n: GROUND, dc: 1 }),
          el({ kind: 'R', name: 'R_R1', a: 'in', b: 'out', value: 1000 }),
          el({ kind: 'C', name: 'C_C1', a: 'out', b: GROUND, value: 1e-6, ic: 0 }),
        ],
      ),
      1e-5,
      1e-3,
    );
    expect(r.voltages['iso1']![10]!).toBeCloseTo(0, 12);
    expect(r.voltages['out']!.at(-1)!).toBeCloseTo(1 - Math.exp(-1), 3);
  });

  it('las fuentes de tensión en paralelo siguen detectándose como singulares', () => {
    expect(() =>
      mnaOperatingPoint(
        circuit(['a'], [el({ kind: 'V', name: 'V_V1', p: 'a', n: GROUND, dc: 5 }), el({ kind: 'V', name: 'V_V2', p: 'a', n: GROUND, dc: 3 })]),
      ),
    ).toThrow(MnaError);
  });
});

/** Esquema mínimo: componentes y cables por pin, como los traza el editor. */
function schematic(parts: [string, string, Record<string, number | string | boolean>?][], wires: [string, string, string, string][]): Circuit {
  const components: ComponentInstance[] = parts.map(([id, typeId, props], i) => ({
    id,
    typeId,
    typeVersion: 1,
    ref: `${resolve(typeId)!.refPrefix}${i + 1}`,
    position: { x: 0, y: 0 },
    rotation: 0,
    flipped: false,
    props: props ?? {},
  }));
  const end = (c: string, p: string): WireEnd => ({ componentId: c, pinId: p });
  return { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
}

describe('del esquema al circuito analógico', () => {
  const divider = schematic(
    [['v', 'power.dc-voltage', { voltage: 9 }], ['r1', 'passive.resistor', { resistance: 1000 }], ['r2', 'passive.resistor', { resistance: 2000 }], ['g', 'power.ground'], ['vm', 'instrument.voltmeter'], ['am', 'instrument.ammeter']],
    [['v', '+', 'am', '+'], ['am', '-', 'r1', '1'], ['r1', '2', 'r2', '1'], ['r2', '2', 'g', 'G'], ['v', '-', 'g', 'G'], ['vm', '+', 'r1', '2'], ['vm', '-', 'g', 'G']],
  );

  it('convierte componentes, instrumentos y sondas', () => {
    const { circuit: c, diagnostics } = lowerToAnalog(buildNetlist(divider, { resolve }), resolve);
    expect(diagnostics).toEqual([]);
    expect(c.elements.map((e) => `${e.kind}:${e.name}`)).toEqual(['V:V_V1', 'R:R_R2', 'R:R_R3', 'V:V_AM6']);
    expect(c.probes.map((p) => p.label)).toEqual(['VM5', 'AM6']);
    const r = mnaOperatingPoint(c);
    expect(probeValues(r, c.probes[0]!)![0]).toBeCloseTo(6, 6);
    expect(probeValues(r, c.probes[1]!)![0]).toBeCloseTo(0.003, 9);
  });

  it('interruptor abierto no conduce; cerrado es un cable de 1 mΩ', () => {
    const make = (closed: boolean) =>
      schematic(
        [['v', 'power.dc-voltage', { voltage: 5 }], ['s', 'electromechanical.switch-spst', { closed }], ['r', 'passive.resistor', { resistance: 100 }], ['g', 'power.ground']],
        [['v', '+', 's', '1'], ['s', '2', 'r', '1'], ['r', '2', 'g', 'G'], ['v', '-', 'g', 'G']],
      );
    const current = (closed: boolean) => {
      const { circuit: c } = lowerToAnalog(buildNetlist(make(closed), { resolve }), resolve);
      return -mnaOperatingPoint(c).currents['V_V1']![0]!;
    };
    expect(current(false)).toBeLessThan(1e-9);
    expect(current(true)).toBeCloseTo(5 / 100.001, 9);
  });

  it('potenciómetro al 25 %: divide la resistencia total', () => {
    const c = schematic(
      [['v', 'power.dc-voltage', { voltage: 10 }], ['p', 'passive.potentiometer', { resistance: 10_000, position: 25 }], ['g', 'power.ground']],
      [['v', '+', 'p', '1'], ['p', '2', 'g', 'G'], ['v', '-', 'g', 'G']],
    );
    const nl = buildNetlist(c, { resolve });
    const { circuit: ac } = lowerToAnalog(nl, resolve);
    const r = mnaOperatingPoint(ac);
    const w = nl.netOfPin.get('p:W')!;
    expect(r.voltages[w]![0]).toBeCloseTo(7.5, 3);
  });

  it('sin tierra o con valores imposibles no se simula: devuelve diagnósticos', () => {
    const noGround = schematic([['v', 'power.dc-voltage'], ['r', 'passive.resistor']], [['v', '+', 'r', '1'], ['r', '2', 'v', '-']]);
    expect(lowerToAnalog(buildNetlist(noGround, { resolve }), resolve).diagnostics.map((d) => d.code)).toContain('NO_GROUND');
    const bad = schematic([['v', 'power.dc-voltage'], ['r', 'passive.resistor', { resistance: Number.NaN }], ['g', 'power.ground']], [['v', '+', 'r', '1'], ['r', '2', 'g', 'G'], ['v', '-', 'g', 'G']]);
    expect(lowerToAnalog(buildNetlist(bad, { resolve }), resolve).diagnostics.map((d) => d.code)).toContain('INVALID_VALUE');
  });
});

describe('netlist SPICE', () => {
  it('genera elementos, modelos, GMIN por nodo y análisis', () => {
    const deck = toSpice(
      circuit(['VOUT', 'vout', 'N001'], [
        el({ kind: 'V', name: 'V_V1', p: 'N001', n: GROUND, dc: 0, sine: { offset: 0, amplitude: 1, frequency: 1000, phaseDeg: 0 }, ac: { magnitude: 1, phaseDeg: 0 } }),
        el({ kind: 'R', name: 'R_R1', a: 'N001', b: 'VOUT', value: 1000 }),
        el({ kind: 'C', name: 'C_C1', a: 'VOUT', b: GROUND, value: 1e-7, ic: 0 }),
        el({ kind: 'D', name: 'D_D1', a: 'vout', b: GROUND, k: GROUND, model: DIODE_MODELS['1N4148']! }),
      ]),
      { kind: 'tran', step: 1e-6, stop: 1e-3 },
    );
    expect(deck.text.split('\n')).toEqual([
      '* Electronics Lab',
      'V_V1 n_n001 0 DC 0 AC 1 0 SIN(0 1 1000 0 0 0)',
      'R_R1 n_n001 n_vout 1000',
      'C_C1 n_vout 0 1e-7 IC=0',
      'D_D1 n_vout_2 0 D1N4148',
      '.model D1N4148 D(IS=2.52e-9 N=1.752 RS=0.568)',
      'R__gmin1 n_vout 0 1000000000000',
      'R__gmin2 n_vout_2 0 1000000000000',
      'R__gmin3 n_n001 0 1000000000000',
      '.tran 0.000001 0.001 0 0.000001 uic',
      '.end',
    ]);
    expect(deck.nodeOf.get('n_vout_2')).toBe('vout');
    expect(deck.branchOf.get('v_v1#branch')).toBe('V_V1');
  });
});
