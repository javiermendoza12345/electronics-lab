import { buildNetlist, pinKey } from '@elab/netlist';
import { cloneWithNewIds, Project, type Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { editContext, resolveType } from '../../../app/catalog';
import { registerParts } from '../../../app/user-parts';
import { createEditorStore, currentProject } from '../../../stores/editor-store';
import { buildBoard3D } from '../pcb/board3d';
import { buildBom } from '../pcb/bom';
import { runDrc } from '../pcb/drc';
import { gerberFiles } from '../pcb/gerber';
import type { PcbLayout } from '../pcb/layout';
import { sheetsPdf } from '../pcb/pdf';
import { PCB_RULES } from '../pcb/rules';
import { pcbSheets } from '../pcb/sheets';
import { checkBoard } from './board-check';
import { joinBoard, openBoard, slimBoard, type OpenBoard } from './board-file';
import { boardLayout } from './board-layout';
import { boardFootprints } from './board-return';
import { kicadProject } from './export';
import { board, dividerBoard, DIVIDER, footprint } from './fixtures';
import { openKicad, readBoardFile } from './open';
import { readBoard } from './pcb-reader';

const file = (name: string, text: string): File => new File([text], name);

async function opened(...files: readonly File[]): Promise<{ project: Project; open: OpenBoard; layout: PcbLayout; warnings: readonly string[] }> {
  const r = await openKicad(files, resolveType);
  if (!r.ok) throw new Error(r.message);
  registerParts(r.project.library ?? []);
  const open = await openBoard(r.project.board as NonNullable<Project['board']>);
  return { project: r.project, open, layout: boardLayout(open, r.project.circuit, resolveType), warnings: r.warnings };
}
const both = () => opened(file('d.kicad_sch', DIVIDER), file('d.kicad_pcb', dividerBoard()));
const check = (open: OpenBoard, circuit: Circuit): string[] => checkBoard(open, circuit, resolveType, { x: 0, y: 0 }).map((i) => i.text);

/** Grupos de patillas unidas, según la placa enlazada. */
function groups({ circuit, board: b }: Project): string[] {
  const { netOfPin } = buildNetlist(circuit, { resolve: resolveType });
  const out = new Map<string, string[]>();
  for (const l of b?.links ?? []) {
    const net = netOfPin.get(pinKey(l.componentId, l.pinId)) ?? l.pad;
    out.set(net, [...(out.get(net) ?? []), l.pad]);
  }
  return [...out.values()].map((g) => g.sort().join(' ')).sort();
}
const EXPECTED = ['BT1.1 R1.1', 'BT1.2 J1.2 R2.2', 'J1.1 R1.2 R2.1'];

describe('leer la placa', () => {
  it('trae piezas, pistas, zonas y borde, con los pads girados en su sitio', () => {
    const b = readBoard(dividerBoard());
    expect(b.parts.map((p) => p.ref)).toEqual(['BT1', 'R1', 'R2', 'J1']);
    expect(b.tracks).toHaveLength(5);
    expect(b.fills).toHaveLength(1);
    expect(b.outline).toHaveLength(1);
    const pad = b.parts[2]?.pads[1];
    expect(pad?.at.x).toBeCloseTo(126);
    expect(pad?.at.y).toBeCloseTo(114.16);
    expect(pad?.net).toBe('GND');
  });

  it('entiende las redes por número y por nombre (KiCad 10)', () => {
    const [a, b] = [readBoard(dividerBoard()), readBoard(dividerBoard({ version: 20260206 }))];
    expect(b.tracks).toEqual(a.tracks);
    expect(b.parts.flatMap((p) => p.pads.map((x) => x.net))).toEqual(a.parts.flatMap((p) => p.pads.map((x) => x.net)));
  });

  it('desde KiCad 10 quita el número que va detrás del nombre de la patilla', () => {
    const part = footprint('X:Y', 'Q1', 'BC547', [110, 110], 0, [{ n: '3', at: [0, 0], net: 'A', name: 'E_3' }]);
    expect(readBoard(board([part], { version: 20260206 })).parts[0]?.pads[0]?.name).toBe('E');
    expect(readBoard(board([part])).parts[0]?.pads[0]?.name).toBe('E_3');
  });

  it('una placa guardada sin lo que sobra se lee igual', () => {
    const text = dividerBoard();
    expect(slimBoard(text).length).toBeLessThan(text.length * 0.8);
    expect(readBoard(slimBoard(text))).toEqual(readBoard(text));
  });
});

describe('esquema y placa', () => {
  it('cada pin queda enlazado con su patilla y no hay diferencias', async () => {
    const { project, open, layout } = await both();
    expect(groups(project)).toEqual(EXPECTED);
    expect(check(open, project.circuit)).toEqual([]);
    expect(runDrc(layout, PCB_RULES.fab).issues).toEqual([]);
    expect(layout.parts.map((p) => p.inst.typeId)).toContain('passive.resistor');
  });

  it('avisa de lo que cambia después en el circuito', async () => {
    const { project, open } = await both();
    const { circuit } = project;
    const r2 = circuit.components.find((c) => c.ref === 'R2');
    const without: Circuit = { ...circuit, components: circuit.components.filter((c) => c !== r2), wires: circuit.wires.filter((w) => ![w.from, w.to].some((e) => 'componentId' in e && e.componentId === r2?.id)) };
    expect(check(open, without).join('\n')).toContain('R2 está en la placa, pero no en el circuito.');
    const more: Circuit = { ...circuit, components: [...circuit.components, { ...(r2 as Circuit['components'][number]), id: 'nueva', ref: 'R9' }] };
    expect(check(open, more).join('\n')).toContain('R9 está en el circuito, pero no en la placa.');
    expect(check(open, { ...circuit, wires: [], junctions: [], labels: [] }).join('\n')).toMatch(/van unidos en la placa, pero no en el circuito/);
  });

  it('avisa de zonas sin rellenar y de un borde abierto', async () => {
    const edge = '(gr_line (start 100 100) (end 140 100) (stroke (width 0.1) (type default)) (layer "Edge.Cuts"))';
    const { project, open } = await opened(file('d.kicad_sch', DIVIDER), file('d.kicad_pcb', dividerBoard({ filled: false, edge })));
    const text = check(open, project.circuit).join('\n');
    expect(text).toContain('sin rellenar');
    expect(text).toContain('no está cerrado');
  });

  it('una placa ilegible no impide abrir el esquema, y una vacía no se menciona', async () => {
    const bad = await openKicad([file('d.kicad_sch', DIVIDER), file('d.kicad_pcb', '(kicad_pcb (version 1)')], resolveType);
    expect(bad.ok && bad.warnings.join('\n')).toContain('No se ha podido traer la placa');
    const empty = await openKicad([file('d.kicad_sch', DIVIDER), file('d.kicad_pcb', '(kicad_pcb (version 20241229))')], resolveType);
    expect(empty.ok && [empty.project.board, empty.warnings.join('\n').includes('placa')]).toEqual([undefined, false]);
  });

  it('salen el PDF, el 3D, los Gerber y las huellas de verdad en los materiales', async () => {
    const { project, open, layout } = await both();
    const gerbers = gerberFiles(layout, 'd');
    expect(gerbers.map((g) => g.name)).toEqual(expect.arrayContaining(['d-F_Cu.gtl', 'd-B_Cu.gbl', 'd-Edge_Cuts.gm1', 'd-B_Silkscreen.gbo', 'd.drl']));
    expect(gerbers.find((g) => g.name === 'd-B_Cu.gbl')?.text).toContain('G36*');
    expect(gerbers.find((g) => g.name === 'd.drl')?.text.match(/^X/gm)).toHaveLength(8);
    expect(sheetsPdf(pcbSheets(layout, 'd'), 'd').length).toBeGreaterThan(1000);
    expect(buildBoard3D(layout).group.children.length).toBeGreaterThan(3);
    expect(buildBom(project.circuit, resolveType, boardFootprints(open)).find((l) => l.refs.includes('R1'))?.footprint).toBe('R_Axial_DIN0207');
  });
});

describe('placa sola', () => {
  it('rehace el circuito a partir de sus conexiones', async () => {
    const { project, open, warnings } = await opened(file('d.kicad_pcb', dividerBoard()));
    expect(groups(project)).toEqual(EXPECTED);
    expect(check(open, project.circuit)).toEqual([]);
    const r1 = project.circuit.components.find((c) => c.ref === 'R1');
    expect([r1?.typeId, r1?.props['resistance']]).toEqual(['passive.resistor', 1000]);
    expect(project.circuit.components.some((c) => c.typeId === 'power.ground')).toBe(true);
    expect(warnings[0]).toContain('no traía su esquema');
  });

  it('separa las unidades de un integrado y distingue NPN de PNP', async () => {
    const pads = ['1', '2', '3', '4', '5', '6', '7', '8'].map((n, i) => ({ n, at: [i * 2.54, 0] as const, net: { '1': 'OUT', '2': 'OUT', '4': 'GND', '8': 'VCC' }[n] ?? `N${n}` }));
    const bjt = (ref: string, value: string, x: number) => footprint('Package_TO_SOT_THT:TO-92', ref, value, [x, 116], 0, [{ n: '1', at: [0, 0], net: 'N3', name: 'C' }, { n: '2', at: [2.54, 0], net: 'N5', name: 'B' }, { n: '3', at: [5.08, 0], net: 'GND', name: 'E' }]);
    const { project, open } = await opened(file('d.kicad_pcb', board([footprint('Package_DIP:DIP-8', 'U1', 'LM358', [105, 106], 0, pads), bjt('Q1', 'BC547', 105), bjt('Q2', 'BC557', 120)])));
    const type = (ref: string) => project.circuit.components.find((c) => c.ref === ref)?.typeId;
    expect(['U1A', 'U1B', 'Q1', 'Q2'].map(type)).toEqual(['analog.opamp', 'analog.opamp', 'semiconductor.npn', 'semiconductor.pnp']);
    expect(check(open, project.circuit)).toEqual([]);

    // En KiCad vuelve a ser un solo integrado de dos unidades, con las patillas de la placa.
    const sch = kicadProject(project.circuit, 'd', resolveType, { board: open }).files.find((f) => f.name.endsWith('.kicad_sch'))?.text ?? '';
    expect(sch.match(/"Reference"\s+"U1"/g)).toHaveLength(2);
    expect(sch).toMatch(/\(unit 2\)/);
  });

  it('deja fuera los agujeros de montaje y los puentes de cable', async () => {
    const more = [footprint('MountingHole:M3', 'H1', 'M3', [137, 122], 0, [{ n: '1', at: [0, 0], net: 'unconnected-(H1-Pad1)' }]), footprint('Puente', 'JP1', 'Puente', [130, 116], 0, [{ n: '1', at: [0, 0], net: 'GND' }, { n: '1', at: [5, 0], net: 'GND' }])];
    const { project, open } = await opened(file('d.kicad_pcb', dividerBoard({ more })));
    expect(project.circuit.components.filter((c) => c.typeId !== 'power.ground').map((c) => c.ref).sort()).toEqual(['BT1', 'J1', 'R1', 'R2']);
    expect(check(open, project.circuit)).toEqual([]);
  });

  it('con muchas patillas pone etiquetas en vez de cables', async () => {
    const parts = Array.from({ length: 70 }, (_, i) => footprint('Resistor_THT:R_Axial', `R${i + 1}`, '1k', [101, 101 + i], 0, [{ n: '1', at: [0, 0], net: `A${i % 9}` }, { n: '2', at: [10, 0], net: 'GND' }]));
    const { project, open } = await opened(file('d.kicad_pcb', board(parts)));
    expect(project.circuit.wires).toHaveLength(0);
    expect(project.circuit.labels).toHaveLength(140);
    expect(check(open, project.circuit)).toEqual([]);
  });

  it('explica por qué no se puede abrir', async () => {
    const message = async (text: string) => {
      const r = await openKicad([file('a.kicad_pcb', text)], resolveType);
      return r.ok ? '' : r.message;
    };
    expect(await message('(kicad_pcb (version 20241229))')).toContain('vacía');
    expect(await message('(kicad_sch (version 20241229))')).toContain('No es una placa');
    const none = await readBoardFile([file('a.kicad_sch', DIVIDER)]);
    expect(none.ok ? '' : none.message).toContain('No hay ninguna placa');
  });
});

describe('volver a KiCad', () => {
  it('devuelve la misma placa, enlazada con el esquema nuevo, y se puede volver a traer', async () => {
    for (const version of [20241229, 20260206]) {
      const first = await opened(file('d.kicad_sch', DIVIDER), file('d.kicad_pcb', dividerBoard({ version })));
      const { files } = kicadProject(first.project.circuit, 'd', resolveType, { board: first.open });
      const pcb = files.find((f) => f.name.endsWith('.kicad_pcb'))?.text ?? '';
      const [a, b] = [readBoard(dividerBoard({ version })), readBoard(pcb)];
      const bare = (x: typeof a) => ({ tracks: x.tracks.map(({ net: _, ...s }) => s), pads: x.parts.map((p) => p.pads.map((q) => [q.at, q.number, q.drill])), fills: x.fills.map((f) => f.pts) });
      expect(bare(b)).toEqual(bare(a));
      // La batería va a la placa por un cable: también está enlazada.
      expect(pcb.match(/\(path "/g)).toHaveLength(4);
      const again = await opened(...files.filter((f) => /\.kicad_(sch|pcb|pro)$/.test(f.name)).map((f) => file(f.name, f.text)));
      expect(groups(again.project)).toEqual(EXPECTED);
      expect(check(again.open, again.project.circuit)).toEqual([]);
    }
  });
});

describe('exportar y volver sin pasar por KiCad', () => {
  it('no guarda una placa que nadie ha tocado, pero sí en cuanto KiCad la guarda', async () => {
    const { project } = await both();
    const files = kicadProject(project.circuit, 'd', resolveType).files.filter((f) => /\.kicad_(sch|pcb|pro)$/.test(f.name));
    const own = await openKicad(files.map((f) => file(f.name, f.text)), resolveType);
    expect(own.ok && own.project.board).toBeUndefined();
    const saved = await opened(...files.map((f) => file(f.name, f.text.replace(/\(generator "?electronics_lab"?\)/, '(generator "pcbnew")'))));
    expect(groups(saved.project)).toEqual(EXPECTED);
    // Solo falta el relleno del plano de tierra.
    expect(check(saved.open, saved.project.circuit).join('\n')).toMatch(/^Hay 1 zonas/);
  });
});

describe('la placa en el proyecto', () => {
  it('se une a un circuito que ya existe por la referencia y conserva lo que ya estaba enlazado', async () => {
    const { project } = await both();
    const { circuit, board: first } = project;
    const joined = await joinBoard(dividerBoard(), 'otra', circuit, resolveType);
    expect(joined.links).toHaveLength(8);
    // Una pieza a la que se le ha cambiado el nombre sigue enlazada.
    const renamed: Circuit = { ...circuit, components: circuit.components.map((c) => (c.ref === 'R1' ? { ...c, ref: 'R50' } : c)) };
    expect((await joinBoard(dividerBoard(), 'otra', renamed, resolveType)).links).toHaveLength(6);
    expect((await joinBoard(dividerBoard(), 'otra', renamed, resolveType, first)).links).toHaveLength(8);
  });

  it('viaja con el proyecto: copias, versiones y quitarla', async () => {
    const { project } = await both();
    const copy = cloneWithNewIds(project);
    const ids = new Set(copy.circuit.components.map((c) => c.id));
    expect(copy.board?.links.every((l) => ids.has(l.componentId))).toBe(true);
    expect(Project.safeParse(copy).success).toBe(true);

    const store = createEditorStore(project, editContext);
    store.getState().setBoard(null);
    expect(currentProject(store.getState()).board).toBeUndefined();
    store.getState().restore(project);
    expect(currentProject(store.getState()).board).toEqual(project.board);
  });
});
