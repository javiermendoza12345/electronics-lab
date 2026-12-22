import { createCatalog } from '@elab/catalog';
import { describe, expect, it } from 'vitest';
import { PRACTICE_PROJECTS } from '../../../../../content/practice/index';
import { pcbLayout } from '../pcb/layout';
import { PCB_RULES } from '../pcb/rules';
import { kicadProject } from './export';
import { children, parseSexpr, type Sexpr } from './sexpr';

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
const astable = PRACTICE_PROJECTS.find((p) => p.id === 'astable-555')?.project ?? PRACTICE_PROJECTS.find((p) => p.project.circuit.components.length > 5)?.project;
if (!astable) throw new Error('sin práctica');
const project = kicadProject(astable.circuit, 'Mi circuito', resolve);
const text = (ending: string): string => project.files.find((f) => f.name.endsWith(ending))?.text ?? '';
const uuids = (s: string): string[] => [...s.matchAll(/\((?:uuid|tstamp) "?([0-9a-f-]{36})"?\)/g)].map((m) => m[1] as string);

describe('exportar a KiCad', () => {
  it('trae proyecto, esquema, placa y bibliotecas con el mismo nombre', () => {
    const names = project.files.map((f) => f.name);
    for (const ext of ['kicad_pro', 'kicad_sch', 'kicad_pcb']) expect(names).toContain(`${project.folder}.${ext}`);
    expect(names).toContain('ElectronicsLab.kicad_sym');
    expect(names.some((n) => n.startsWith('ElectronicsLab.pretty/'))).toBe(true);
    const settings = JSON.parse(text('.kicad_pro')) as { meta: { filename: string }; board: { design_settings: { rules: { min_track_width: number } } } };
    expect(settings.meta.filename).toBe(`${project.folder}.kicad_pro`);
    expect(settings.board.design_settings.rules.min_track_width).toBe(PCB_RULES.fab.minTrace);
  });

  it('usa los formatos de KiCad 7, que abren también las versiones posteriores', () => {
    expect(parseSexpr(text('.kicad_sch')).slice(0, 2)).toEqual(['kicad_sch', ['version', '20230121']]);
    expect(parseSexpr(text('.kicad_pcb')).slice(0, 2)).toEqual(['kicad_pcb', ['version', '20221018']]);
  });

  it('cada símbolo tiene su definición y cada pieza de la placa, su símbolo', () => {
    const sch = parseSexpr(text('.kicad_sch'));
    const first = (nodes: Sexpr[][], tag: string): string[] => nodes.flatMap((n) => children(n, tag).map((c) => String(c[1])));
    const defined = new Set(children(children(sch, 'lib_symbols')[0], 'symbol').map((s) => String(s[1])));
    const symbols = children(sch, 'symbol');
    expect(first(symbols, 'lib_id').filter((id) => !defined.has(id))).toEqual([]);
    const footprints = project.files.filter((f) => f.name.endsWith('.kicad_mod')).map((f) => f.name.replace(/^.*\/|\.kicad_mod$/g, ''));
    const placed = children(parseSexpr(text('.kicad_pcb')), 'footprint').map((f) => String(f[1]).split(':')[1]);
    expect(placed.length).toBeGreaterThan(3);
    expect(placed.filter((f) => !footprints.includes(f as string))).toEqual([]);
  });

  it('los identificadores no se repiten y exportar dos veces da lo mismo', () => {
    for (const ext of ['.kicad_sch', '.kicad_pcb']) {
      const ids = uuids(text(ext));
      expect(ids.length).toBeGreaterThan(10);
      expect(ids.length - new Set(ids).size).toBe(0);
    }
    expect(kicadProject(astable.circuit, 'Mi circuito', resolve)).toEqual(project);
  });

  it('respeta la placa y las reglas elegidas en la ventana de diseño', () => {
    const rules = PCB_RULES.marker;
    const layout = pcbLayout(astable.circuit, resolve, { sides: 1, plane: false, rules });
    const own = kicadProject(astable.circuit, 'Mi circuito', resolve, { layout, rules });
    const board = own.files.find((f) => f.name.endsWith('.kicad_pcb'))?.text ?? '';
    const tracks = children(parseSexpr(board), 'segment');
    expect(tracks.length).toBeGreaterThan(0);
    expect(new Set(tracks.flatMap((s) => children(s, 'layer').map((l) => String(l[1]))))).toEqual(new Set(['B.Cu']));
    expect(children(parseSexpr(board), 'zone')).toHaveLength(0);
    expect(own.files.find((f) => f.name === 'LEEME.txt')?.text).not.toContain('plano de tierra');
  });
});
