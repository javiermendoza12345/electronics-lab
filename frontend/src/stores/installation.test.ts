import { CircuitBuilder, resolveType, withProps } from '@elab/academy';
import { lowerToAnalog, mnaTransient } from '@elab/analog';
import { PRACTICE_PROJECTS } from '@elab/content/practice';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { diagnose } from '../tutor/tutor';
import { adviseCircuit } from './advice';
import { detectDamage } from './damage';
import { conductors, liveReadings, mainsState, protectionState, transientMains, wiringMistakes } from './installation';

const practice = (id: string) => PRACTICE_PROJECTS.find((p) => p.id === id)!.project;
const netlistOf = (c: Circuit) => buildNetlist(c, { resolve: resolveType });

/** Transitorio de cuatro ciclos de la red, con sus avisos y fallas. */
function transient(circuit: Circuit, stop = 4 / 60) {
  const { circuit: analog, diagnostics } = lowerToAnalog(netlistOf(circuit), resolveType);
  expect(diagnostics).toEqual([]);
  const result = mnaTransient(analog, 1e-4, stop);
  const advice = adviseCircuit(circuit.components, analog, result);
  return { analog, result, advice, damage: detectDamage(circuit.components, analog, result, advice) };
}

/** Acometida y un contacto con lo que se diga; sin tierra física si `earth` es falso. */
const outlet = (props: Record<string, string | number | boolean>, earth = true): Circuit => {
  const b = new CircuitBuilder()
    .add('ac', 'wiring.service-1ph', 0, 0)
    .add('qf', 'wiring.breaker-1p', 0, 10, { rating: 15 })
    .add('tc', 'wiring.outlet', 10, 20, { appliance: 'plancha', plugged: true, ...props })
    .wire('ac.L', 'qf.1')
    .wire('qf.2', 'tc.L')
    .wire('ac.N', 'tc.N');
  return (earth ? b.wire('ac.PE', 'tc.PE') : b).build();
};

describe('conductores de la instalación', () => {
  it('sigue cada fase, el neutro y la tierra a través de las protecciones', () => {
    const { circuit } = practice('casa-pequena');
    const netlist = netlistOf(circuit);
    const kinds = conductors(circuit.components, netlist);
    const at = (pin: string) => kinds.get(netlist.netOfPin.get(pin) ?? '');
    expect([at('qf2:2'), at('tc1:L'), at('eq1:1'), at('eq1:2'), at('e2:2'), at('tc2:PE')]).toEqual(['phase1', 'phase2', 'phase1', 'phase2', 'neutral', 'earth']);
    // El retorno del apagador no es la fase.
    expect(at('e1:1')).toBeUndefined();
  });

  it('en un inversor de giro cada fase conserva su color aunque el segundo contactor las cruce', () => {
    const { circuit } = practice('inversor-giro-motor');
    const netlist = netlistOf(circuit);
    const kinds = conductors(circuit.components, netlist);
    expect(['U', 'V', 'W', 'PE'].map((pin) => kinds.get(netlist.netOfPin.get(`mt1:${pin}`) ?? ''))).toEqual(['phase1', 'phase2', 'phase3', 'earth']);
  });

  it('un circuito sin acometida no tiene conductores que seguir', () => {
    const { circuit } = practice('led-con-resistencia');
    expect(conductors(circuit.components, netlistOf(circuit)).size).toBe(0);
  });
});

describe('errores de cableado', () => {
  const mistakes = (c: Circuit) => wiringMistakes(c.components, netlistOf(c)).map((m) => `${m.kind}:${m.componentId}`);

  it('el apagador en el neutro y el aparato sin tierra', () => {
    const c = new CircuitBuilder()
      .add('ac', 'wiring.service-1ph', 0, 0)
      .add('sa', 'wiring.switch-1way', 10, 10)
      .add('e', 'wiring.lamp', 20, 10)
      .wire('ac.N', 'sa.1')
      .wire('sa.2', 'e.2')
      .wire('ac.L', 'e.1')
      .build();
    expect(mistakes(c)).toEqual(['switched-neutral:sa']);
    expect(mistakes(outlet({}, false))).toEqual(['no-earth:tc']);
    expect(mistakes(outlet({}))).toEqual([]);
  });

  it('el tutor los explica y no encuentra nada que corregir en las prácticas', () => {
    const ids = (c: Circuit) => diagnose({ circuit: c, analysis: 'op', code: [], resolve: resolveType }).findings.map((f) => f.id);
    expect(ids(outlet({}, false))).toContain('no-earth:tc');
    for (const p of PRACTICE_PROJECTS.filter((x) => x.project.circuit.components.some((c) => c.typeId.startsWith('wiring.')))) expect([p.id, ids(p.project.circuit)]).toEqual([p.id, []]);
  });
});

describe('avisos y disparos de un transitorio', () => {
  it('un cortocircuito dispara el termomagnético sin romper nada', () => {
    const { damage } = transient(outlet({ fault: 'cortocircuito' }));
    expect(damage).toMatchObject([{ componentId: 'qf', kind: 'tripped', title: 'QF1 se disparó' }]);
    expect(damage[0]?.detail).toContain('cortocircuito');
  });

  it('sin tierra física la carcasa queda con tensión y nada la corta', () => {
    const { advice, damage } = transient(outlet({ fault: 'fase tocando la carcasa' }, false));
    expect(advice.map((a) => a.id)).toEqual(['live-chassis:tc']);
    expect(damage).toEqual([]);
  });

  it('una sobrecarga avisa aunque el transitorio acabe antes de que se dispare', () => {
    const { advice } = transient(outlet({ appliance: 'otro', power: 3000 }));
    expect(advice.map((a) => [a.id, a.severity])).toEqual([['overload:qf', 'warning']]);
  });

  it('un aparato de 127 V entre dos fases se quema', () => {
    const c = new CircuitBuilder().add('ac', 'wiring.service-2ph', 0, 0).add('e', 'wiring.lamp', 10, 10).wire('ac.L1', 'e.1').wire('ac.L2', 'e.2').build();
    const { analog, result, damage } = transient(c);
    expect(transientMains(analog, result).get('e')).toBeCloseTo(3, 1);
    expect(damage).toMatchObject([{ componentId: 'e', kind: 'burnt' }]);
  });

  it('una instalación sana no avisa de nada', () => {
    const { advice, damage } = transient(withProps(practice('foco-apagador'), 'sa1', { closed: true }).circuit);
    expect(advice).toEqual([]);
    expect(damage).toEqual([]);
  });
});

describe('estado en vivo', () => {
  it('describe cada pieza', () => {
    expect(mainsState('wiring.lamp', 0)).toBe('apagado');
    expect(mainsState('wiring.lamp', 0.98)).toBe('encendido 98 %');
    expect(mainsState('wiring.outlet', 3)).toContain('sobretensión');
    expect(mainsState('wiring.motor-3ph', 1740)).toBe('1740 rpm ↻');
    expect(mainsState('wiring.motor-3ph', -1740)).toBe('1740 rpm ↺');
    expect(mainsState('wiring.motor-3ph', 3)).toBe('parado');
    expect(mainsState('wiring.contactor', 1)).toBe('cerrado');
    expect(mainsState('passive.resistor', 1)).toBeNull();
  });

  it('describe las protecciones', () => {
    expect(protectionState({ closed: false, protection: { trip: 'leak', heat: 0 } })).toBe('disparado por fuga a tierra');
    expect(protectionState({ closed: false, protection: { trip: null, heat: 0 } })).toBe('abierto');
    expect(protectionState({ closed: true, protection: { trip: null, heat: 0.5 } })).toBe('cerrado · calor 50 %');
    expect(protectionState({ closed: true, protection: { trip: null, heat: 0 } })).toBe('cerrado');
    expect(protectionState({})).toBeNull();
  });

  it('una carcasa con tensión pesa más que el estado del aparato', () => {
    const { components } = outlet({});
    const devices = { tc: { chassisVolts: 127 }, qf: { protection: { trip: 'short' as const, heat: 0 } } };
    expect([...liveReadings(components, { indicators: { tc: 1 }, devices })]).toEqual([['qf', 'disparado por cortocircuito'], ['tc', '¡carcasa a 127 V!']]);
  });
});
