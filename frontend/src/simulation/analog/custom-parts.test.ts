/**
 * Piezas propias con modelo SPICE de fabricante: se importan de una biblioteca, se
 * colocan como cualquier otra pieza y ngspice las simula dentro del circuito.
 */
import { lowerToAnalog, parseSpiceLibrary, probeValues } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, PropertyValue, Wire } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { resolveType } from '../../app/catalog';
import { partFromImport, registerParts } from '../../app/user-parts';
import { connectInMemory } from '../core/in-memory-worker';
import { MnaEngine } from '../engines/mna/mna-engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';
import { AnalogSimulator } from './simulator';
import { UA741_LIB } from '../../../../packages/analog/src/fixtures/ua741';

const dir = new URL('../../../public/engines/ngspice/', import.meta.url);
const wasmBinary = readFileSync(fileURLToPath(new URL('ngspice.wasm', dir)));
const factory: NgspiceFactory = async (opts) => {
  const mod = (await import(fileURLToPath(new URL('ngspice.mjs', dir)))) as { default: NgspiceFactory };
  return mod.default({ ...opts, wasmBinary });
};
const sim = new AnalogSimulator({
  factories: {
    ngspice: () => connectInMemory(new NgspiceEngine(factory) as never).worker,
    mna: () => connectInMemory(new MnaEngine() as never).worker,
  },
});
afterAll(() => sim.dispose());

const lib = UA741_LIB;
const imported = parseSpiceLibrary(lib).models;
const parts = imported.map((m, i) => partFromImport(m, resolveType, `user.prueba-${i}`));
registerParts(parts);
const typeOf = (name: string): string => parts.find((p) => p.name === name)?.typeId ?? '';

/** Circuito a partir de piezas y conexiones «ref.pin — ref.pin». */
function circuit(parts: readonly [string, string, Record<string, PropertyValue>?][], links: readonly [string, string][]): Circuit {
  const components: ComponentInstance[] = parts.map(([ref, typeId, props = {}], i) => ({
    id: ref, typeId, typeVersion: 1, ref, position: { x: i * 10, y: 0 }, rotation: 0, flipped: false, props,
  }));
  const end = (s: string) => {
    const [componentId = '', pinId = ''] = s.split('.');
    return { componentId, pinId };
  };
  const wires: Wire[] = links.map(([a, b], i) => ({ id: `w${i}`, from: end(a), to: end(b), points: [] }));
  return { components, wires, junctions: [], labels: [] };
}

async function measure(c: Circuit, engine: 'ngspice' | 'mna' = 'ngspice'): Promise<number> {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(c, { resolve: resolveType }), resolveType);
  expect(diagnostics).toEqual([]);
  const { result } = await sim.run(analog, { kind: 'op' }, engine);
  const probe = analog.probes[0];
  return probe ? (probeValues(result, probe)?.[0] ?? Number.NaN) : Number.NaN;
}

describe('piezas propias con modelo SPICE', () => {
  it('el operacional uA741 de fabricante amplifica ×−10 en inversor', { timeout: 60_000 }, async () => {
    const c = circuit(
      [
        ['VP', 'power.dc-voltage', { voltage: 15 }],
        ['VN', 'power.dc-voltage', { voltage: 15 }],
        ['VI', 'power.dc-voltage', { voltage: 0.5 }],
        ['R1', 'passive.resistor', { resistance: 10_000 }],
        ['RF', 'passive.resistor', { resistance: 100_000 }],
        ['U1', typeOf('uA741')],
        ['GND', 'power.ground'],
        ['VM', 'instrument.voltmeter'],
      ],
      [
        ['VP.-', 'GND.G'], ['VP.+', 'U1.3'],
        ['VN.+', 'GND.G'], ['VN.-', 'U1.4'],
        ['VI.-', 'GND.G'], ['VI.+', 'R1.1'], ['R1.2', 'U1.2'], ['RF.1', 'U1.2'], ['RF.2', 'U1.5'],
        ['U1.1', 'GND.G'], ['VM.+', 'U1.5'], ['VM.-', 'GND.G'],
      ],
    );
    expect(await measure(c)).toBeCloseTo(-5, 1);
  });

  it('el diodo 1N4148 importado (limpio de parámetros de PSpice) conduce a unos 0,65 V', { timeout: 60_000 }, async () => {
    const c = circuit(
      [['V1', 'power.dc-voltage', { voltage: 5 }], ['R1', 'passive.resistor', { resistance: 1000 }], ['D1', typeOf('1N4148')], ['GND', 'power.ground'], ['VM', 'instrument.voltmeter']],
      [['V1.-', 'GND.G'], ['V1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'GND.G'], ['VM.+', 'D1.A'], ['VM.-', 'GND.G']],
    );
    expect(await measure(c)).toBeCloseTo(0.653, 2);
  });

  it('los parámetros de la pieza llegan al subcircuito', { timeout: 60_000 }, async () => {
    const c = circuit(
      [['V1', 'power.dc-voltage', { voltage: 10 }], ['R1', 'passive.resistor', { resistance: 1000 }], ['X1', typeOf('RPARAM'), { R: 3000 }], ['GND', 'power.ground'], ['VM', 'instrument.voltmeter']],
      [['V1.-', 'GND.G'], ['V1.+', 'R1.1'], ['R1.2', 'X1.A'], ['X1.B', 'GND.G'], ['VM.+', 'X1.A'], ['VM.-', 'GND.G']],
    );
    expect(await measure(c)).toBeCloseTo(7.5, 3);
  });

  it('el solver MNA no las simula y lo dice', { timeout: 60_000 }, async () => {
    const c = circuit(
      [['V1', 'power.dc-voltage', { voltage: 5 }], ['R1', 'passive.resistor', { resistance: 1000 }], ['D1', typeOf('1N4148')], ['GND', 'power.ground'], ['VM', 'instrument.voltmeter']],
      [['V1.-', 'GND.G'], ['V1.+', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', 'GND.G'], ['VM.+', 'D1.A'], ['VM.-', 'GND.G']],
    );
    await expect(measure(c, 'mna')).rejects.toThrow(/solo se simulan con ngspice/);
  });
});
