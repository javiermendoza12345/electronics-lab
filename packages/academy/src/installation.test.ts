import { lowerToAnalog, measure, mnaTransient, probeValues, protectionTrips, type AnalogCircuit } from '@elab/analog';
import { ArduinoSimulation, type CosimSnapshot } from '@elab/arduino';
import type { PropertyValue } from '@elab/component-sdk';
import { buildNetlist } from '@elab/netlist';
import { describe, expect, it } from 'vitest';
import { CircuitBuilder, resolveType } from './builder.js';

type Props = Record<string, PropertyValue>;

function lower(b: CircuitBuilder, realtime: boolean, damaged?: ReadonlySet<string>): AnalogCircuit {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(b.build(), { resolve: resolveType }), resolveType, { realtime, ...(damaged ? { damaged } : {}) });
  expect(diagnostics).toEqual([]);
  return circuit;
}

const live = (b: CircuitBuilder): ArduinoSimulation => new ArduinoSimulation(lower(b, true), new Map());

/** Medias del último tramo de `seconds`. */
function after(sim: ArduinoSimulation, seconds: number): CosimSnapshot {
  sim.run(seconds - 0.1);
  sim.snapshot();
  sim.run(0.1);
  return sim.snapshot();
}

/** Acometida, termomagnético, diferencial opcional y un contacto con el aparato indicado. */
function outletCircuit(props: Props, options: { readonly rating?: number; readonly residual?: boolean; readonly earth?: boolean } = {}): CircuitBuilder {
  const b = new CircuitBuilder()
    .add('ac', 'wiring.service-1ph', 0, 0)
    .add('qf', 'wiring.breaker-1p', 0, 10, { rating: options.rating ?? 15 })
    .add('am', 'instrument.multimeter', 10, 10, { mode: 'A alterna' })
    .add('tc', 'wiring.outlet', 0, 40, props)
    .chain('ac.L', 'qf.1')
    .chain('qf.2', 'am.+');
  if (options.residual) b.add('id', 'wiring.rcd', 0, 20).chain('am.-', 'id.L').chain('ac.N', 'id.N').chain('id.L2', 'tc.L').chain('id.N2', 'tc.N');
  else b.chain('am.-', 'tc.L').chain('ac.N', 'tc.N');
  return options.earth === false ? b : b.chain('ac.PE', 'tc.PE');
}

describe('acometida', () => {
  it('da 127 V de fase a neutro y 220 V entre fases', () => {
    const b = new CircuitBuilder().add('ac', 'wiring.service-3ph', 0, 0);
    for (const [id, plus, minus] of [['vn', 'L1', 'N'], ['v12', 'L1', 'L2'], ['v23', 'L2', 'L3'], ['v31', 'L3', 'L1']] as const) {
      b.add(id, 'instrument.multimeter', 20, 0, { mode: 'V alterna' }).wire(`${id}.+`, `ac.${plus}`).wire(`${id}.-`, `ac.${minus}`);
    }
    const [vn, ...lines] = after(live(b), 0.2).probes;
    expect(vn).toBeCloseTo(127, 0);
    for (const v of lines) expect(v).toBeCloseTo(220, 0);
  });
});

describe('apagadores', () => {
  it('dos de tres vías y uno de cuatro mandan el mismo foco desde tres lugares', () => {
    const sim = live(
      new CircuitBuilder()
        .add('ac', 'wiring.service-1ph', 0, 0)
        .add('a', 'wiring.switch-3way', 0, 10)
        .add('x', 'wiring.switch-4way', 10, 10)
        .add('b', 'wiring.switch-3way', 30, 10)
        .add('e', 'wiring.lamp', 40, 10)
        .chain('ac.L', 'a.COM')
        .chain('a.1', 'x.A1')
        .chain('a.2', 'x.A2')
        .chain('x.B1', 'b.1')
        .chain('x.B2', 'b.2')
        .chain('b.COM', 'e.1')
        .chain('e.2', 'ac.N'),
    );
    const lit = (): boolean => (after(sim, 0.15).indicators['e'] ?? 0) > 0.9;
    expect(lit()).toBe(true);
    let on = true;
    for (const [id, up] of [['a', true], ['b', true], ['x', true], ['a', false], ['x', false], ['b', false]] as const) {
      sim.setClosed(id, up);
      on = !on;
      expect(lit()).toBe(on);
    }
  });

  it('dos focos en serie quedan a la cuarta parte de su potencia', () => {
    const sim = live(new CircuitBuilder().add('ac', 'wiring.service-1ph', 0, 0).add('e1', 'wiring.lamp', 0, 10).add('e2', 'wiring.lamp', 10, 10).chain('ac.L', 'e1.1').chain('e1.2', 'e2.1').chain('e2.2', 'ac.N'));
    expect(after(sim, 0.2).indicators['e1']).toBeCloseTo(0.25, 1);
  });
});

describe('protecciones', () => {
  it('un aparato normal no dispara nada y toma su corriente', () => {
    const f = after(live(outletCircuit({ appliance: 'plancha', plugged: true }, { residual: true })), 1);
    expect(f.probes[0]).toBeCloseTo(1200 / 127, 1);
    expect(f.devices['qf']?.protection?.trip).toBeNull();
    expect(f.devices['id']?.protection?.trip).toBeNull();
  });

  it('el termomagnético abre al instante un cortocircuito y se puede rearmar', () => {
    const sim = live(outletCircuit({ fault: 'cortocircuito' }));
    expect(after(sim, 0.2).devices['qf']?.closed).toBe(true);
    sim.setClosed('tc', true);
    const f = after(sim, 0.12);
    expect(f.devices['qf']).toMatchObject({ closed: false, protection: { trip: 'short' } });
    expect(f.probes[0]).toBeLessThan(0.01);
    sim.setClosed('tc', false);
    sim.setClosed('qf', true);
    expect(after(sim, 0.2).devices['qf']).toMatchObject({ closed: true, protection: { trip: null } });
  });

  it('una sobrecarga tarda en dispararlo y, sin ella, aguanta', () => {
    const over = live(outletCircuit({ appliance: 'otro', power: 3000, plugged: true }));
    expect(after(over, 1).devices['qf']?.closed).toBe(true);
    expect(after(over, 9).devices['qf']).toMatchObject({ closed: false, protection: { trip: 'overload' } });
    const fine = live(outletCircuit({ appliance: 'otro', power: 1800, plugged: true }));
    expect(after(fine, 10).devices['qf']?.closed).toBe(true);
  }, 30_000);

  it.each(['fuga por humedad', 'persona tocando la fase'])('el diferencial corta con «%s» y el termomagnético no se entera', (fault) => {
    const f = after(live(outletCircuit({ plugged: true, fault }, { residual: true })), 0.2);
    expect(f.devices['id']).toMatchObject({ closed: false, protection: { trip: 'leak' } });
    expect(f.devices['qf']?.closed).toBe(true);
    expect(after(live(outletCircuit({ plugged: true, fault })), 0.2).devices['qf']?.closed).toBe(true);
  });

  it('la fase en la carcasa: con tierra dispara el termomagnético; sin ella, la carcasa queda a 127 V', () => {
    const props = { plugged: true, fault: 'fase tocando la carcasa' };
    expect(after(live(outletCircuit(props)), 0.2).devices['qf']?.protection?.trip).toBe('short');
    const b = outletCircuit(props, { earth: false }).add('vm', 'instrument.multimeter', 30, 0, { mode: 'V alterna' }).wire('vm.+', 'tc.PE').wire('vm.-', 'ac.PE');
    const f = after(live(b), 0.2);
    expect(f.devices['qf']?.closed).toBe(true);
    expect(f.probes[1]).toBeCloseTo(127, 0);
  });

  it('en un transitorio también se ve el disparo, y con la protección abierta no pasa corriente', () => {
    const b = outletCircuit({ plugged: true, fault: 'cortocircuito' });
    const circuit = lower(b, false);
    const [trip] = protectionTrips(circuit, mnaTransient(circuit, 1e-4, 0.05));
    expect(trip).toMatchObject({ componentId: 'qf', cause: 'short' });
    const open = lower(b, false, new Set(['qf']));
    const result = mnaTransient(open, 1e-4, 0.05);
    const probe = open.probes[0];
    expect(result.axis && probe ? measure(result.axis, probeValues(result, probe) ?? new Float64Array()).rms : 1).toBeLessThan(1e-3);
  });
});

/** Arranque directo con botones, contactor y relé de sobrecarga. `order` son las fases que llegan a U, V y W. */
function starter(order: readonly (string | null)[] = ['2', '4', '6'], hp = 2): CircuitBuilder {
  const b = new CircuitBuilder()
    .add('ac', 'wiring.service-3ph', 0, 0)
    .add('qf', 'wiring.breaker-3p', 0, 10, { rating: 15 })
    .add('km', 'wiring.contactor', 0, 20)
    .add('fr', 'wiring.overload', 0, 30, { setting: 6 })
    .add('mt', 'wiring.motor-3ph', 0, 40, { power: hp })
    .add('paro', 'wiring.push-button', 20, 0, { contact: 'paro (NC)' })
    .add('arranque', 'wiring.push-button', 20, 10)
    .add('am', 'instrument.multimeter', 30, 0, { mode: 'A alterna' })
    .chain('ac.L1', 'qf.1')
    .chain('ac.L2', 'qf.3')
    .chain('ac.L3', 'qf.5')
    .chain('qf.2', 'am.+')
    .chain('am.-', 'km.1')
    .chain('qf.4', 'km.3')
    .chain('qf.6', 'km.5')
    .chain('km.2', 'fr.1')
    .chain('km.4', 'fr.3')
    .chain('km.6', 'fr.5')
    .chain('ac.PE', 'mt.PE')
    .chain('qf.2', 'fr.95')
    .chain('fr.96', 'paro.1')
    .chain('paro.2', 'arranque.1', 'km.13')
    .chain('arranque.2', 'km.A1', 'km.14')
    .chain('km.A2', 'ac.N');
  order.forEach((from, i) => {
    if (from !== null) b.wire(`fr.${from}`, `mt.${'UVW'.charAt(i)}`);
  });
  return b;
}

const push = (sim: ArduinoSimulation, id: string): void => {
  sim.setClosed(id, true);
  sim.run(0.1);
  sim.setClosed(id, false);
};

describe('motor trifásico con contactor', () => {
  it('se enclava, toma corriente de arranque y luego la nominal, y para con el botón rojo', () => {
    const sim = live(starter());
    expect(after(sim, 0.2).indicators['mt']).toBeCloseTo(0, 3);
    sim.setClosed('arranque', true);
    sim.run(0.05);
    expect(sim.snapshot().probes[0]).toBeGreaterThan(25);
    sim.setClosed('arranque', false);
    const running = after(sim, 2);
    expect(running.indicators['mt']).toBeCloseTo(1740, 0);
    expect(running.probes[0]).toBeGreaterThan(5);
    expect(running.probes[0]).toBeLessThan(6.2);
    expect(running.supplies.reduce((w, s) => w + s.watts, 0)).toBeCloseTo((2 * 746) / 0.84, -2);
    push(sim, 'paro');
    const stopped = after(sim, 5);
    expect(Math.abs(stopped.indicators['mt'] ?? 1e9)).toBeLessThan(40);
    expect(stopped.probes[0]).toBeLessThan(0.01);
  }, 30_000);

  it('gira al revés al cruzar dos fases', () => {
    const sim = live(starter(['4', '2', '6']));
    push(sim, 'arranque');
    expect(after(sim, 1.5).indicators['mt']).toBeCloseTo(-1740, 0);
  }, 30_000);

  it.each([0, 1, 2])('sin la fase %i no arranca, y el relé de sobrecarga suelta el contactor', (missing) => {
    const sim = live(starter(['2', '4', '6'].map((p, i) => (i === missing ? null : p))));
    push(sim, 'arranque');
    sim.run(0.5);
    expect(Math.abs(sim.snapshot().indicators['mt'] ?? 1e9)).toBeLessThan(100);
    const f = after(sim, 6);
    expect(f.devices['fr']?.protection?.trip).toBe('overload');
    expect(f.indicators['km']).toBeLessThan(0.1);
  }, 30_000);

  it('un motor más grande que el ajuste dispara el relé; al rearmarlo no arranca solo', () => {
    const sim = live(starter(['2', '4', '6'], 3));
    push(sim, 'arranque');
    const f = after(sim, 25);
    expect(f.devices['fr']).toMatchObject({ closed: false, protection: { trip: 'overload' } });
    sim.setClosed('fr', true);
    const reset = after(sim, 0.5);
    expect(reset.devices['fr']?.closed).toBe(true);
    expect(reset.indicators['km']).toBeLessThan(0.1);
  }, 60_000);
});
