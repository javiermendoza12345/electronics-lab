import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import {
  DigitalError,
  DigitalSimulator,
  L0,
  L1,
  LX,
  LZ,
  busValue,
  digitalSignals,
  lowerToDigital,
  resolve as resolveNet,
  truthTable,
  valueAt,
  type DigitalCircuit,
  type Logic,
} from './index.js';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

type Part = [id: string, typeId: string, props?: Record<string, number | string | boolean>];

/** Esquema mínimo: componentes y cables por pin, como los traza el editor. */
function schematic(parts: Part[], wires: [string, string, string, string][]): Circuit {
  const counters = new Map<string, number>();
  const components: ComponentInstance[] = parts.map(([id, typeId, props]) => {
    const prefix = resolve(typeId)?.refPrefix ?? 'X';
    const n = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, n);
    return { id, typeId, typeVersion: 1, ref: `${prefix}${n}`, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: props ?? {} };
  });
  const end = (c: string, p: string): WireEnd => ({ componentId: c, pinId: p });
  return { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
}

function lower(c: Circuit): DigitalCircuit {
  const { circuit, diagnostics } = lowerToDigital(buildNetlist(c, { resolve }), resolve);
  expect(diagnostics).toEqual([]);
  return circuit;
}

/** Red de un pin en el circuito ya traducido. */
function netOf(c: Circuit, componentId: string, pin: string): string {
  const id = buildNetlist(c, { resolve }).netOfPin.get(`${componentId}:${pin}`);
  if (!id) throw new Error(`sin red ${componentId}:${pin}`);
  return id;
}

const bitOf = (v: Logic): number | string => (v === L0 ? 0 : v === L1 ? 1 : v === LX ? 'X' : 'Z');

describe('lógica de cuatro valores', () => {
  it('resuelve redes con varios conductores', () => {
    expect(resolveNet([LZ, L1, LZ])).toBe(L1);
    expect(resolveNet([L1, L1])).toBe(L1);
    expect(resolveNet([L0, L1])).toBe(LX);
    expect(resolveNet([LZ, LZ])).toBe(LZ);
  });
});

describe('compuertas contra su tabla de verdad', () => {
  const expected: Record<string, number[]> = {
    'logic.and': [0, 0, 0, 1],
    'logic.or': [0, 1, 1, 1],
    'logic.nand': [1, 1, 1, 0],
    'logic.nor': [1, 0, 0, 0],
    'logic.xor': [0, 1, 1, 0],
    'logic.xnor': [1, 0, 0, 1],
  };
  for (const [typeId, out] of Object.entries(expected)) {
    it(typeId, () => {
      const c = schematic(
        [['a', 'logic.input'], ['b', 'logic.input'], ['u', typeId], ['p', 'logic.probe']],
        [['a', 'Y', 'u', 'A'], ['b', 'Y', 'u', 'B'], ['u', 'Y', 'p', 'A']],
      );
      const table = truthTable(lower(c));
      expect(table.inputs).toEqual(['IN1', 'IN2']);
      expect(table.rows.map((r) => r.in.join(''))).toEqual(['00', '01', '10', '11']);
      expect(table.rows.map((r) => bitOf(r.out[0] ?? LX))).toEqual(out);
      expect(table.unstable).toEqual([]);
    });
  }

  it('inversor y semisumador (XOR + AND)', () => {
    const inv = schematic([['a', 'logic.input'], ['n', 'logic.not'], ['p', 'logic.probe']], [['a', 'Y', 'n', 'A'], ['n', 'Y', 'p', 'A']]);
    expect(truthTable(lower(inv)).rows.map((r) => bitOf(r.out[0] ?? LX))).toEqual([1, 0]);

    const half = schematic(
      [['a', 'logic.input'], ['b', 'logic.input'], ['x', 'logic.xor'], ['y', 'logic.and'], ['s', 'logic.probe'], ['c', 'logic.probe']],
      [['a', 'Y', 'x', 'A'], ['b', 'Y', 'x', 'B'], ['a', 'Y', 'y', 'A'], ['b', 'Y', 'y', 'B'], ['x', 'Y', 's', 'A'], ['y', 'Y', 'c', 'A']],
    );
    const t = truthTable(lower(half));
    expect(t.outputs).toEqual(['P1', 'P2']);
    expect(t.rows.map((r) => r.out.map(bitOf).join(''))).toEqual(['00', '10', '10', '01']); // suma, acarreo
  });

  it('la tabla de verdad rechaza circuitos secuenciales', () => {
    const c = schematic([['k', 'logic.clock'], ['p', 'logic.probe']], [['k', 'Y', 'p', 'A']]);
    expect(() => truthTable(lower(c))).toThrow(DigitalError);
  });
});

/** Biestable con sus entradas en entradas lógicas que la prueba mueve a mano. */
function flipFlopBench(typeId: string, dataPins: string[], initial: 0 | 1) {
  const parts: Part[] = [['ff', typeId, { initial: String(initial) }], ['clk', 'logic.input'], ...dataPins.map((p): Part => [`in-${p}`, 'logic.input'])];
  const wires: [string, string, string, string][] = [['clk', 'Y', 'ff', 'CLK'], ...dataPins.map((p): [string, string, string, string] => [`in-${p}`, 'Y', 'ff', p])];
  parts.push(['q', 'logic.probe'], ['qn', 'logic.probe']);
  wires.push(['ff', 'Q', 'q', 'A'], ['ff', 'QN', 'qn', 'A']);
  const c = schematic(parts, wires);
  const sim = new DigitalSimulator(lower(c));
  const q = netOf(c, 'ff', 'Q');
  const qn = netOf(c, 'ff', 'QN');
  let t = 0;
  const settle = () => {
    t += 100;
    sim.run({ stop: t, record: false });
  };
  settle();
  return {
    set: (pin: string, v: 0 | 1) => {
      sim.setSwitch(`in-${pin}`, v);
      settle();
    },
    clock: () => {
      sim.setSwitch('clk', 1);
      settle();
      sim.setSwitch('clk', 0);
      settle();
    },
    q: () => [bitOf(sim.value(q)), bitOf(sim.value(qn))],
  };
}

describe('biestables contra su tabla característica', () => {
  it('D: Q+ = D en el flanco; sin flanco se mantiene', () => {
    for (const q0 of [0, 1] as const) {
      for (const d of [0, 1] as const) {
        const ff = flipFlopBench('logic.d-flipflop', ['D'], q0);
        expect(ff.q()).toEqual([q0, 1 - q0]);
        ff.set('D', d);
        expect(ff.q(), 'sin flanco no cambia').toEqual([q0, 1 - q0]);
        ff.clock();
        expect(ff.q(), `Q=${q0} D=${d}`).toEqual([d, 1 - d]);
      }
    }
  });

  it('T: Q+ = Q xor T', () => {
    for (const q0 of [0, 1] as const) {
      for (const t of [0, 1] as const) {
        const ff = flipFlopBench('logic.t-flipflop', ['T'], q0);
        ff.set('T', t);
        ff.clock();
        const next = q0 ^ t;
        expect(ff.q(), `Q=${q0} T=${t}`).toEqual([next, 1 - next]);
      }
    }
  });

  it('JK: mantiene, pone a 0, pone a 1 e invierte', () => {
    const table: [0 | 1, 0 | 1, (q: number) => number][] = [
      [0, 0, (q) => q],
      [0, 1, () => 0],
      [1, 0, () => 1],
      [1, 1, (q) => 1 - q],
    ];
    for (const q0 of [0, 1] as const) {
      for (const [j, k, next] of table) {
        const ff = flipFlopBench('logic.jk-flipflop', ['J', 'K'], q0);
        ff.set('J', j);
        ff.set('K', k);
        ff.clock();
        expect(ff.q(), `Q=${q0} J=${j} K=${k}`).toEqual([next(q0), 1 - next(q0)]);
      }
    }
  });

  it('S y R asíncronas fuerzan Q sin reloj', () => {
    const ff = flipFlopBench('logic.d-flipflop', ['D', 'S', 'R'], 0);
    ff.set('S', 1);
    expect(ff.q()).toEqual([1, 0]);
    ff.set('S', 0);
    ff.set('R', 1);
    expect(ff.q()).toEqual([0, 1]);
    ff.set('D', 1);
    ff.clock();
    expect(ff.q(), 'R activa manda sobre el reloj').toEqual([0, 1]);
  });

  it('SR asíncrono: pone, mantiene, repone y la combinación prohibida', () => {
    const c = schematic(
      [['ff', 'logic.sr-latch'], ['s', 'logic.input'], ['r', 'logic.input'], ['q', 'logic.probe'], ['qn', 'logic.probe']],
      [['s', 'Y', 'ff', 'S'], ['r', 'Y', 'ff', 'R'], ['ff', 'Q', 'q', 'A'], ['ff', 'QN', 'qn', 'A']],
    );
    const sim = new DigitalSimulator(lower(c));
    const read = () => [bitOf(sim.value(netOf(c, 'ff', 'Q'))), bitOf(sim.value(netOf(c, 'ff', 'QN')))];
    let t = 0;
    const step = (sw: string, v: 0 | 1) => {
      sim.setSwitch(sw, v);
      sim.run({ stop: (t += 100), record: false });
    };
    sim.run({ stop: (t += 100), record: false });
    expect(read()).toEqual([0, 1]);
    step('s', 1);
    expect(read()).toEqual([1, 0]);
    step('s', 0);
    expect(read(), 'mantiene').toEqual([1, 0]);
    step('r', 1);
    expect(read()).toEqual([0, 1]);
    step('s', 1);
    expect(read(), 'S=R=1').toEqual([0, 0]);
  });
});

describe('contador de 4 bits', () => {
  it('el contador integrado cuenta de 0 a 15, da acarreo en 15 y vuelve a 0', () => {
    const c = schematic(
      [['k', 'logic.clock', { frequency: 1e6 }], ['u', 'logic.counter-4bit'], ['d', 'logic.hex-display'], ['co', 'logic.probe']],
      [['k', 'Y', 'u', 'CLK'], ['u', 'Q0', 'd', 'D0'], ['u', 'Q1', 'd', 'D1'], ['u', 'Q2', 'd', 'D2'], ['u', 'Q3', 'd', 'D3'], ['u', 'CO', 'co', 'A']],
    );
    const circuit = lower(c);
    const result = new DigitalSimulator(circuit).run({ stop: 20_000 });
    const bus = ['Q0', 'Q1', 'Q2', 'Q3'].map((p) => netOf(c, 'u', p));
    // El reloj de 1 MHz sube en 500 ns, 1500 ns…: tras el flanco k la cuenta vale k.
    const counts = Array.from({ length: 19 }, (_v, k) => busValue(bus.map((net) => valueAt(result.waves[net], 1000 * k + 900))));
    expect(counts).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3]);
    const co = netOf(c, 'u', 'CO');
    expect(bitOf(valueAt(result.waves[co], 14_900))).toBe(1);
    expect(bitOf(valueAt(result.waves[co], 15_900))).toBe(0);
    expect(digitalSignals(circuit).map((s) => s.label)).toEqual(['CLK1', 'P1', 'DSP1']);
    expect(result.truncated).toBe(false);
  });

  it('EN=0 detiene la cuenta y CLR la pone a 0 al instante', () => {
    const c = schematic(
      [['k', 'logic.clock', { frequency: 1e6 }], ['u', 'logic.counter-4bit'], ['en', 'logic.input', { value: '1' }], ['clr', 'logic.input'], ['d', 'logic.hex-display']],
      [['k', 'Y', 'u', 'CLK'], ['en', 'Y', 'u', 'EN'], ['clr', 'Y', 'u', 'CLR'], ['u', 'Q0', 'd', 'D0'], ['u', 'Q1', 'd', 'D1'], ['u', 'Q2', 'd', 'D2'], ['u', 'Q3', 'd', 'D3']],
    );
    const sim = new DigitalSimulator(lower(c));
    const count = () => busValue(['Q0', 'Q1', 'Q2', 'Q3'].map((p) => sim.value(netOf(c, 'u', p))));
    sim.run({ stop: 4_900 });
    expect(count()).toBe(5);
    sim.setSwitch('en', 0);
    sim.run({ stop: 8_900 });
    expect(count(), 'EN=0').toBe(5);
    sim.setSwitch('clr', 1);
    sim.run({ stop: 8_950 });
    expect(count(), 'CLR asíncrono').toBe(0);
  });

  it('contador asíncrono de 4 bits hecho con biestables T', () => {
    // T=1 en todos; el reloj del bit n es Q̅ del bit n-1 (cada bit cambia cuando el anterior baja).
    const parts: Part[] = [['k', 'logic.clock', { frequency: 1e6 }], ['one', 'logic.input', { value: '1' }]];
    const wires: [string, string, string, string][] = [];
    for (let i = 0; i < 4; i++) {
      parts.push([`ff${i}`, 'logic.t-flipflop'], [`p${i}`, 'logic.probe']);
      wires.push(['one', 'Y', `ff${i}`, 'T'], [i === 0 ? 'k' : `ff${i - 1}`, i === 0 ? 'Y' : 'QN', `ff${i}`, 'CLK'], [`ff${i}`, 'Q', `p${i}`, 'A']);
    }
    const c = schematic(parts, wires);
    const result = new DigitalSimulator(lower(c)).run({ stop: 40_000 });
    const bus = [0, 1, 2, 3].map((i) => netOf(c, `ff${i}`, 'Q'));
    // Antes del flanco de 500 + 1000k ns la cuenta es k (el rizado ya se ha asentado).
    const before = Array.from({ length: 20 }, (_v, k) => busValue(bus.map((net) => valueAt(result.waves[net], 1000 * k + 499))));
    expect(before).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2, 3]);
  });
});

describe('comportamiento del motor', () => {
  it('un pulso más corto que el retardo de la compuerta no pasa (retardo inercial)', () => {
    const c = schematic([['a', 'logic.input'], ['n', 'logic.not'], ['p', 'logic.probe']], [['a', 'Y', 'n', 'A'], ['n', 'Y', 'p', 'A']]);
    const sim = new DigitalSimulator(lower(c));
    const y = netOf(c, 'n', 'Y');
    sim.run({ stop: 100 });
    sim.setSwitch('a', 1);
    sim.run({ stop: 105 });
    sim.setSwitch('a', 0);
    const result = sim.run({ stop: 300 });
    expect(bitOf(sim.value(y))).toBe(1);
    expect(result.waves[y]?.v.every((v) => v === L1)).toBe(true);
  });

  it('un inversor realimentado sin valor inicial queda en X', () => {
    const c = schematic([['n', 'logic.not'], ['p', 'logic.probe']], [['n', 'Y', 'n', 'A'], ['n', 'Y', 'p', 'A']]);
    const sim = new DigitalSimulator(lower(c));
    expect(sim.run({ stop: 1000 }).unsettled).toBe(false);
    expect(bitOf(sim.value(netOf(c, 'n', 'Y')))).toBe('X');
  });

  it('un biestable SR de dos NOR oscila si S y R bajan a la vez (carrera)', () => {
    const c = schematic(
      [['s', 'logic.input', { value: '1' }], ['r', 'logic.input', { value: '1' }], ['a', 'logic.nor'], ['b', 'logic.nor'], ['q', 'logic.probe']],
      [['s', 'Y', 'a', 'A'], ['r', 'Y', 'b', 'A'], ['a', 'Y', 'b', 'B'], ['b', 'Y', 'a', 'B'], ['a', 'Y', 'q', 'A']],
    );
    const sim = new DigitalSimulator(lower(c));
    sim.run({ stop: 100 });
    expect(bitOf(sim.value(netOf(c, 'a', 'Y')))).toBe(0);
    sim.setSwitch('s', 0);
    sim.setSwitch('r', 0);
    const result = sim.run({ stop: 1000 });
    expect(result.unsettled).toBe(true);
    expect(result.waves[netOf(c, 'a', 'Y')]?.t.length).toBeGreaterThan(40);
  });

  it('el límite de eventos corta la simulación y lo indica', () => {
    const c = schematic([['k', 'logic.clock', { frequency: 1e7 }], ['p', 'logic.probe']], [['k', 'Y', 'p', 'A']]);
    const result = new DigitalSimulator(lower(c)).run({ stop: 1e9, maxEvents: 1000 });
    expect(result.truncated).toBe(true);
    expect(result.stop).toBeLessThan(1e9);
  });

  it('una entrada al aire se lee como X', () => {
    const c = schematic([['u', 'logic.and'], ['a', 'logic.input', { value: '1' }], ['p', 'logic.probe']], [['a', 'Y', 'u', 'A'], ['u', 'Y', 'p', 'A']]);
    const { circuit, diagnostics } = lowerToDigital(buildNetlist(c, { resolve }), resolve);
    expect(diagnostics.map((d) => d.code)).toEqual(['FLOATING_PIN']);
    const sim = new DigitalSimulator(circuit);
    sim.run({ stop: 100 });
    expect(bitOf(sim.value(netOf(c, 'u', 'Y')))).toBe('X');
  });
});

describe('del esquema al circuito digital', () => {
  it('un circuito solo digital no necesita tierra; uno con resistencias no se simula en digital', () => {
    const ok = schematic([['a', 'logic.input'], ['p', 'logic.probe']], [['a', 'Y', 'p', 'A']]);
    expect(buildNetlist(ok, { resolve }).diagnostics).toEqual([]);
    const mixed = schematic([['a', 'logic.input'], ['r', 'passive.resistor'], ['g', 'power.ground']], [['a', 'Y', 'r', '1'], ['r', '2', 'g', 'G']]);
    expect(lowerToDigital(buildNetlist(mixed, { resolve }), resolve).diagnostics.map((d) => d.code)).toEqual(['NO_DIGITAL_MODEL']);
  });

  it('dos salidas en la misma red son un error de conexión', () => {
    const c = schematic([['a', 'logic.input'], ['b', 'logic.input', { value: '1' }], ['p', 'logic.probe']], [['a', 'Y', 'b', 'Y'], ['a', 'Y', 'p', 'A']]);
    const codes = lowerToDigital(buildNetlist(c, { resolve }), resolve).diagnostics.map((d) => d.code);
    expect(codes).toContain('FORBIDDEN_CONNECTION');
  });

  it('la tierra fija un 0 lógico', () => {
    const c = schematic([['g', 'power.ground'], ['n', 'logic.not'], ['p', 'logic.probe']], [['g', 'G', 'n', 'A'], ['n', 'Y', 'p', 'A']]);
    const sim = new DigitalSimulator(lower(c));
    sim.run({ stop: 100 });
    expect(bitOf(sim.value(netOf(c, 'n', 'Y')))).toBe(1);
  });

  it('valida la frecuencia del reloj', () => {
    const c = schematic([['k', 'logic.clock', { frequency: 0 }], ['p', 'logic.probe']], [['k', 'Y', 'p', 'A']]);
    expect(lowerToDigital(buildNetlist(c, { resolve }), resolve).diagnostics.map((d) => d.code)).toEqual(['INVALID_VALUE']);
  });
});
