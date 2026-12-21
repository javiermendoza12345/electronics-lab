import { lowerToAnalog, mnaOperatingPoint, probeValues } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, LibraryPart, PropertyValue, Wire } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { BlockError, blockFromCircuit, expandBlocks } from './blocks';
import { resolveType } from './catalog';
import { boxSymbol, registerParts } from './user-parts';

/** Circuito a partir de piezas y conexiones «ref.pin — ref.pin». */
function circuit(parts: readonly [string, string, Record<string, PropertyValue>?][], links: readonly [string, string][], labels: Circuit['labels'] = []): Circuit {
  const components: ComponentInstance[] = parts.map(([ref, typeId, props = {}], i) => ({ id: ref, typeId, typeVersion: 1, ref, position: { x: i * 8, y: 0 }, rotation: 0, flipped: false, props }));
  const end = (s: string) => {
    const [componentId = '', pinId = ''] = s.split('.');
    return { componentId, pinId };
  };
  const wires: Wire[] = links.map(([a, b], i) => ({ id: `w${i}`, from: end(a), to: end(b), points: [] }));
  return { components, wires, junctions: [], labels };
}

// Divisor de tensión a la mitad, con puertos IN, OUT y GND.
const divider = circuit(
  [['PIN', 'custom.block-port', { name: 'IN' }], ['POUT', 'custom.block-port', { name: 'OUT' }], ['PG', 'custom.block-port', { name: 'GND' }], ['R1', 'passive.resistor', { resistance: 1000 }], ['R2', 'passive.resistor', { resistance: 1000 }]],
  [['PIN.P', 'R1.1'], ['R1.2', 'POUT.P'], ['R2.1', 'POUT.P'], ['R2.2', 'PG.P']],
  [{ id: 'l1', name: 'MITAD', attachedTo: { componentId: 'R1', pinId: '2' }, position: { x: 0, y: 0 } }],
);
const block = blockFromCircuit(divider, { typeId: 'user.divisor-test', name: 'Divisor', refPrefix: 'X', description: '' }, boxSymbol);
registerParts([block]);
const lookup = (t: string): LibraryPart | undefined => (t === block.typeId ? block : undefined);

const outer = (blockType: string) =>
  circuit(
    [['V1', 'power.dc-voltage', { voltage: 10 }], ['X1', blockType], ['GND', 'power.ground'], ['VM', 'instrument.voltmeter']],
    [['V1.-', 'GND.G'], ['V1.+', 'X1.IN'], ['X1.GND', 'GND.G'], ['VM.+', 'X1.OUT'], ['VM.-', 'GND.G']],
  );

function measure(c: Circuit, look: (t: string) => LibraryPart | undefined): number {
  const { circuit: analog, diagnostics } = lowerToAnalog(buildNetlist(expandBlocks(c, look), { resolve: resolveType }), resolveType);
  expect(diagnostics.map((d) => d.message)).toEqual([]);
  const result = mnaOperatingPoint(analog);
  return probeValues(result, analog.probes[0] as never)?.[0] ?? Number.NaN;
}

describe('bloques reutilizables', () => {
  it('cada puerto es un pin del bloque', () => {
    expect(block.pins.map((p) => p.id)).toEqual(['IN', 'OUT', 'GND']);
    expect(block.model.kind).toBe('block');
  });

  it('se simulan sustituidos por su circuito', () => {
    expect(measure(outer(block.typeId), lookup)).toBeCloseTo(5, 6);
  });

  it('las piezas de dentro llevan referencia propia y las etiquetas quedan dentro del bloque', () => {
    const flat = expandBlocks(outer(block.typeId), lookup);
    expect(flat.components.map((c) => c.ref)).toContain('X1.R1');
    expect(flat.labels.map((l) => l.name)).toEqual(['X1/MITAD']);
    expect(expandBlocks(divider, lookup)).toBe(divider);
  });

  it('un bloque dentro de otro', () => {
    const wrap = circuit(
      [['A', 'custom.block-port', { name: 'IN' }], ['B', 'custom.block-port', { name: 'OUT' }], ['C', 'custom.block-port', { name: 'GND' }], ['Y1', block.typeId]],
      [['A.P', 'Y1.IN'], ['B.P', 'Y1.OUT'], ['C.P', 'Y1.GND']],
    );
    const outerBlock = blockFromCircuit(wrap, { typeId: 'user.envoltorio-test', name: 'Envoltorio', refPrefix: 'X', description: '' }, boxSymbol);
    registerParts([outerBlock]);
    const look = (t: string) => (t === outerBlock.typeId ? outerBlock : lookup(t));
    expect(measure(outer(outerBlock.typeId), look)).toBeCloseTo(5, 6);
    expect(expandBlocks(outer(outerBlock.typeId), look).components.map((c) => c.ref)).toContain('X1.Y1.R2');
  });

  it('un bloque que se contiene a sí mismo es un error claro', () => {
    const selfRef: LibraryPart = { ...block, typeId: 'user.bucle-test', model: { kind: 'block', circuit: circuit([['Z', 'user.bucle-test']], []) } };
    expect(() => expandBlocks(outer(selfRef.typeId), (t) => (t === selfRef.typeId ? selfRef : undefined))).toThrow(BlockError);
  });

  it('sin puertos no hay bloque', () => {
    expect(() => blockFromCircuit(circuit([['R', 'passive.resistor']], []), { typeId: 'user.x-test', name: 'X', refPrefix: 'X', description: '' }, boxSymbol)).toThrow(/Puerto de bloque/);
  });
});
