import { sourceFile } from '@elab/arduino';
import { buildNetlist } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { resolveType } from '../app/catalog';
import { boardSpec } from '../stores/boards';

/** Receta en JSON de un proyecto ya hecho, como la escribiría un modelo (sin posiciones ni cables). */
export function recipeOf(project: Project): string {
  const { circuit, simulation } = project;
  // Algunos ejemplos repiten referencias; un modelo no puede.
  const taken = new Set<string>();
  const refs = new Map(
    circuit.components.map((c) => {
      let ref = c.ref;
      while (taken.has(ref)) ref += 'x';
      taken.add(ref);
      return [c.id, ref] as const;
    }),
  );
  const nets = buildNetlist(circuit, { resolve: resolveType }).nets.filter((n) => n.isGround || n.pins.length > 1);
  const boards = new Map(circuit.components.flatMap((c) => (boardSpec(c.typeId) ? [[c.id, boardSpec(c.typeId)] as const] : [])));
  return JSON.stringify({
    title: project.name,
    explanation: '',
    analysis: simulation.analysis,
    stop: simulation.tran?.stop ?? simulation.digital?.stop,
    parts: circuit.components.map((c) => ({ ref: refs.get(c.id), type: c.typeId, props: c.props })),
    nets: nets.map((n) => ({ name: n.isGround ? 'GND' : n.id, pins: n.pins.map((p) => `${refs.get(p.componentId) ?? ''}.${p.pinId}`) })),
    programs: (project.code ?? []).flatMap((u) => {
      const board = boards.get(u.boardComponentId);
      const source = board && u.files[sourceFile(board)];
      return source ? [{ board: refs.get(u.boardComponentId), source }] : [];
    }),
  });
}
