import { CircuitBuilder, resolveType } from '@elab/academy';
import { lowerToAnalog, mnaOperatingPoint } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { adviseCircuit } from './advice';
import { damageEnabled, detectDamage, setDamageEnabled } from './damage';

function damageOf(circuit: Circuit, damaged = new Set<string>()) {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(circuit, { resolve: resolveType }), resolveType, { damaged });
  expect(diagnostics).toEqual([]);
  const result = mnaOperatingPoint(analog);
  return detectDamage(circuit.components, analog, result, adviseCircuit(circuit.components, analog, result));
}

/** Pila de 9 V, fusible y una carga de `ohms` con un LED rojo en paralelo (con su resistencia). */
function bench(ohms: number, rating: number, ledResistor = 470): Circuit {
  return new CircuitBuilder()
    .add('v', 'power.dc-voltage', 0, 0, { voltage: 9 })
    .add('g', 'power.ground', 0, 10)
    .add('f', 'passive.fuse', 4, 0, { rating })
    .add('r', 'passive.resistor', 12, 0, { resistance: ohms })
    .add('g2', 'power.ground', 20, 6)
    .add('rl', 'passive.resistor', 12, 8, { resistance: ledResistor })
    .add('d', 'semiconductor.led', 20, 8)
    .add('g3', 'power.ground', 28, 12)
    .wire('v.-', 'g.G')
    .wire('v.+', 'f.1')
    .wire('f.2', 'r.1')
    .wire('r.2', 'g2.G')
    .wire('f.2', 'rl.1')
    .wire('rl.2', 'd.A')
    .wire('d.K', 'g3.G')
    .build();
}

const idOf = (c: Circuit, typeId: string) => c.components.find((x) => x.typeId === typeId)!.id;

describe('fallas simuladas', () => {
  it('un circuito sano no se rompe', () => {
    expect(damageOf(bench(1000, 0.5))).toEqual([]);
  });

  it('el fusible se funde con un cortocircuito', () => {
    const c = bench(2, 0.5);
    const d = damageOf(c);
    expect(d.map((x) => [x.componentId, x.kind])).toContainEqual([idOf(c, 'passive.fuse'), 'blown']);
    // Con el fusible abierto ya no circula corriente y nada más se rompe.
    expect(damageOf(c, new Set([idOf(c, 'passive.fuse')]))).toEqual([]);
  });

  it('un LED sin resistencia se quema y, roto, deja de conducir', () => {
    const c = bench(1000, 5, 1);
    const led = idOf(c, 'semiconductor.led');
    expect(damageOf(c).map((x) => [x.componentId, x.kind])).toContainEqual([led, 'burnt']);
    expect(damageOf(c, new Set([led]))).toEqual([]);
  });

  it('se pueden desactivar y la preferencia se recuerda', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(damageEnabled(storage)).toBe(true);
    setDamageEnabled(false, storage);
    expect(damageEnabled(storage)).toBe(false);
  });
});
