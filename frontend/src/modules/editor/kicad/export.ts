import type { Circuit } from '@elab/schema';
import type { Resolver } from '../../../stores/circuit/geometry';
import { t } from '../../../app/i18n';
import { safeName } from '../pcb/gerber';
import { pcbLayout, type PcbLayout } from '../pcb/layout';
import { PCB_RULES, type PcbRules } from '../pcb/rules';
import { zip } from '../pcb/zip';
import { buildBoard, planBoard } from './board';
import { LIB } from './parts';
import { buildSchematic, kicadRefs } from './schematic';
import { q, writeSexpr } from './sexpr';

/**
 * Proyecto completo de KiCad en un ZIP: esquema, placa enrutada y sus bibliotecas de símbolos y
 * huellas. Se descomprime y se abre el `.kicad_pro`.
 */

export interface KicadFile {
  readonly name: string;
  readonly text: string;
}

export interface KicadExport {
  readonly folder: string;
  readonly files: readonly KicadFile[];
}

/** Ajustes del proyecto: las reglas de fabricación elegidas y el ancho de pista. */
function projectJson(file: string, name: string, rootUuid: string, rules: PcbRules): string {
  const project = {
    board: {
      design_settings: {
        defaults: { board_outline_line_width: 0.1, silk_line_width: 0.15, silk_text_size_h: 1, silk_text_size_v: 1, silk_text_thickness: 0.15 },
        rules: {
          min_clearance: rules.minGap,
          min_copper_edge_clearance: rules.minEdge,
          min_hole_clearance: 0.25,
          min_hole_to_hole: rules.minHoleGap,
          min_through_hole_diameter: rules.minDrill,
          min_track_width: rules.minTrace,
          min_via_annular_width: rules.minRing,
          min_via_diameter: rules.minDrill + 2 * rules.minRing,
        },
      },
    },
    meta: { filename: `${file}.kicad_pro`, version: 1 },
    net_settings: {
      classes: [{ name: 'Default', clearance: rules.minGap, track_width: rules.trace, via_diameter: rules.via, via_drill: rules.viaDrill, bus_width: 12, wire_width: 6, line_style: 0, pcb_color: 'rgba(0, 0, 0, 0.000)', schematic_color: 'rgba(0, 0, 0, 0.000)', microvia_diameter: 0.3, microvia_drill: 0.1, diff_pair_width: 0.2, diff_pair_gap: 0.25, diff_pair_via_gap: 0.25 }],
      meta: { version: 3 },
    },
    sheets: [[rootUuid, '']],
    text_variables: {},
    title: name,
  };
  return `${JSON.stringify(project, null, 2)}\n`;
}

const libTable = (kind: 'sym' | 'fp', uri: string): string =>
  `${writeSexpr([`${kind}_lib_table`, ['version', 7], ['lib', ['name', q(LIB)], ['type', q('KiCad')], ['uri', q(uri)], ['options', q('')], ['descr', q('Electronics Lab')]]])}\n`;

function readme(file: string, layout: PcbLayout, moved: readonly string[]): string {
  return [
    t('Proyecto de KiCad exportado desde Electronics Lab'),
    '',
    t('Descomprime la carpeta y abre {0}.kicad_pro con KiCad 7 o posterior.', { 0: file }),
    ...(layout.plane ? [t('En el editor de placas pulsa B para rellenar el plano de tierra: hasta entonces KiCad muestra la tierra sin conectar.')] : []),
    ...(layout.jumpers.length > 0 ? [t('Hay {0} puentes de cable (JP): KiCad marca sin conectar sus dos extremos, porque los une un cable soldado y no una pista.', { 0: layout.jumpers.length })] : []),
    ...(moved.length > 0 ? [t('Se han separado estas piezas, que en el esquema tenían un pin encima del de otra: {0}.', { 0: moved.join(', ') })] : []),
    t('Para volver a Electronics Lab, importa la carpeta en un ZIP o el archivo .kicad_sch. El código de las placas y los ajustes de simulación no viajan a KiCad.'),
    '',
  ].join('\n');
}

export function kicadProject(circuit: Circuit, name: string, resolve: Resolver, options: { readonly layout?: PcbLayout; readonly rules?: PcbRules } = {}): KicadExport {
  const rules = options.rules ?? PCB_RULES.fab;
  const layout = options.layout ?? pcbLayout(circuit, resolve, { sides: 2, plane: true, rules });
  const file = safeName(name);
  const plan = planBoard(layout, kicadRefs(circuit));
  const sch = buildSchematic({ circuit, name: file, title: name, resolve, footprints: plan.footprintOf });
  return {
    folder: file,
    files: [
      { name: `${file}.kicad_pro`, text: projectJson(file, name, sch.rootUuid, rules) },
      { name: `${file}.kicad_sch`, text: sch.schematic },
      { name: `${file}.kicad_pcb`, text: buildBoard({ layout, plan, name: file, title: name, rules, netNames: sch.netNames }) },
      { name: `${LIB}.kicad_sym`, text: sch.symbols },
      ...plan.library.map((f) => ({ name: `${LIB}.pretty/${f.name}.kicad_mod`, text: f.text })),
      { name: 'sym-lib-table', text: libTable('sym', `\${KIPRJMOD}/${LIB}.kicad_sym`) },
      { name: 'fp-lib-table', text: libTable('fp', `\${KIPRJMOD}/${LIB}.pretty`) },
      { name: 'LEEME.txt', text: readme(file, layout, sch.moved) },
    ],
  };
}

export function kicadZip(circuit: Circuit, name: string, resolve: Resolver, options: { readonly layout?: PcbLayout; readonly rules?: PcbRules } = {}): Uint8Array<ArrayBuffer> {
  const { folder, files } = kicadProject(circuit, name, resolve, options);
  const enc = new TextEncoder();
  return zip(files.map((f) => ({ name: `${folder}/${f.name}`, data: enc.encode(f.text) })));
}
