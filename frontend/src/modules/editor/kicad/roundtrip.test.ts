import { createCatalog } from '@elab/catalog';
import { buildNetlist, pinKey } from '@elab/netlist';
import { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { PRACTICE_PROJECTS } from '../../../../../content/practice/index';
import { importKicad } from './import';
import { pinNumbers } from './parts';
import { buildSchematic, kicadRefs } from './schematic';

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
/** No son piezas del esquema: la tierra es un símbolo y la protoboard solo une. */
const DRAWN_ONLY = new Set(['power.ground', 'board.breadboard']);

/** Redes como listas de patillas de KiCad, sin las de una sola patilla. */
function nets(circuit: Circuit, name: (componentId: string, pinId: string) => string | undefined): string[] {
  return buildNetlist(circuit, { resolve })
    .nets.map((n) => [...new Set(n.pins.flatMap((p) => name(p.componentId, p.pinId) ?? []))].sort())
    .filter((pins) => pins.length > 1)
    .map((pins) => pins.join(' '))
    .sort();
}

describe('ida y vuelta por KiCad', () => {
  const practices = PRACTICE_PROJECTS.filter((p) => p.project.circuit.components.length > 0);

  it.each(practices.map((p) => [p.id, p.project.circuit] as const))('%s conserva piezas, valores y conexiones', (id, circuit) => {
    const { schematic } = buildSchematic({ circuit, name: id, title: id, resolve, footprints: new Map() });
    const back = importKicad(new Map([[`${id}.kicad_sch`, schematic]]), resolve);
    expect(Circuit.safeParse(back.circuit).success).toBe(true);
    expect(back.library).toEqual([]);

    const refs = kicadRefs(circuit);
    const parts = new Map(circuit.components.map((c) => [c.id, c]));
    const before = nets(circuit, (c, pin) => {
      const inst = parts.get(c);
      const def = inst && resolve(inst.typeId);
      return !inst || !def || DRAWN_ONLY.has(inst.typeId) ? undefined : `${refs.get(c)}.${pinNumbers(def, inst.props).get(pin)}`;
    });
    expect(nets(back.circuit, (c, pin) => back.origins.get(pinKey(c, pin)))).toEqual(before);

    const summary = (c: Circuit['components'][number], ref: string | undefined) => {
      const defaults = Object.fromEntries((resolve(c.typeId)?.properties ?? []).map((p) => [p.key, p.default]));
      return [ref, c.typeId, { ...defaults, ...c.props }] as const;
    };
    const byRef = (a: readonly [string | undefined, ...unknown[]], b: readonly [string | undefined, ...unknown[]]) => (a[0] ?? '').localeCompare(b[0] ?? '');
    const kept = (c: Circuit['components'][number]) => !DRAWN_ONLY.has(c.typeId);
    expect(back.circuit.components.filter(kept).map((c) => summary(c, c.ref)).sort(byRef)).toEqual(circuit.components.filter(kept).map((c) => summary(c, refs.get(c.id))).sort(byRef));
  });
});
