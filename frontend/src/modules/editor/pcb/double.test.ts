import { createCatalog } from '@elab/catalog';
import { buildNetlist, pinKey } from '@elab/netlist';
import { describe, expect, it } from 'vitest';
import { PRACTICE_PROJECTS } from '../../../../../content/practice/index';
import { buildBoard3D, disposeBoard3D } from './board3d';
import { runDrc } from './drc';
import { gerberFiles } from './gerber';
import { PITCH_MM, pcbLayout, type PcbLayout } from './layout';
import { multivibrator } from './pcb.test';
import { sheetsPdf } from './pdf';
import { PLANE_BRUSH_MM } from './plane';
import { PCB_RULES, traceAmps } from './rules';
import { pcbSheets, sideOf } from './sheets';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);
const double = (plane: boolean, process: keyof typeof PCB_RULES = 'fab') => pcbLayout(multivibrator(), resolve, { sides: 2, plane, rules: PCB_RULES[process] });
const errors = (l: PcbLayout, process: keyof typeof PCB_RULES = 'fab') => runDrc(l, PCB_RULES[process]).issues.filter((i) => i.severity === 'error').map((i) => `${i.kind}: ${i.text}`);

/** Menor distancia (mm) del relleno al cobre de otras redes en la cara de abajo, medida aparte. */
function planeGap(l: PcbLayout): number {
  let min = Infinity;
  const clamp = (v: number, a: number, b: number) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
  const copper = [
    ...l.pads.map((p) => ({ net: p.net, a: p, b: p, r: p.diameter / 2 })),
    ...l.vias.map((v) => ({ net: v.net, a: v, b: v, r: v.diameter / 2 })),
    ...l.traces.filter((s) => s.layer !== 'top').map((s) => ({ net: s.net, a: s.a, b: s.b, r: (s.width ?? 1) / 2 })),
  ].filter((c) => c.net !== '0');
  for (const s of [...(l.plane?.runs ?? []), ...(l.plane?.spokes ?? [])])
    for (const c of copper) {
      // Rectángulos paralelos a los ejes: la distancia es la de sus proyecciones.
      const dx = Math.max(0, Math.min(c.a.x, c.b.x) - Math.max(s.a.x, s.b.x), Math.min(s.a.x, s.b.x) - Math.max(c.a.x, c.b.x));
      const y = clamp(s.a.y, c.a.y, c.b.y);
      const dy = Math.max(0, Math.min(s.a.y, s.b.y) - Math.max(c.a.y, c.b.y), Math.min(c.a.y, c.b.y) - Math.max(s.a.y, s.b.y), s.a.y === s.b.y ? Math.abs(s.a.y - y) : 0);
      min = Math.min(min, Math.hypot(dx, dy) * PITCH_MM - c.r - PLANE_BRUSH_MM / 2);
    }
  return min;
}

describe('placa de dos caras', () => {
  it('sin plano, reparte las pistas entre las dos caras sin puentes', () => {
    const l = double(false);
    expect(l.jumpers).toEqual([]);
    expect(new Set(l.traces.map((s) => s.layer))).toEqual(new Set(['top', undefined]));
    expect(errors(l)).toEqual([]);
  });

  it('el plano une todas las tierras y no se acerca a otras redes', () => {
    const l = double(true);
    expect(l.plane?.runs.length).toBeGreaterThan(50);
    expect(l.jumpers).toEqual([]);
    expect(errors(l)).toEqual([]);
    expect(planeGap(l)).toBeGreaterThanOrEqual(0.3 - 1e-6);
    // Sin el plano, las tierras quedarían sueltas: es él quien las une.
    const bare = { ...sideOf(l, 'top'), traces: l.traces };
    expect(errors(bare).some((e) => e.startsWith('open'))).toBe(true);
  });

  it('las 54 prácticas salen sin puentes y dentro de las reglas de cada proceso', () => {
    for (const p of PRACTICE_PROJECTS)
      for (const [process, plane] of [['fab', true], ['marker', false]] as const) {
        const l = pcbLayout(p.project.circuit, resolve, { sides: 2, plane, rules: PCB_RULES[process] });
        // Las patillas encimadas en el esquema son un fallo del dibujo, no del enrutado.
        if (l.clashes.length > 0) continue;
        expect(`${p.id} ${process}: ${l.jumpers.length} ${errors(l, process).join('; ')}`).toBe(`${p.id} ${process}: 0 `);
        if (l.plane) expect(planeGap(l)).toBeGreaterThanOrEqual(0.3 - 1e-6);
      }
  }, 60_000);

  it('el Gerber lleva las dos capas de cobre y un taladro por pad y por vía', () => {
    const l = double(false);
    const files = gerberFiles(l, 'x');
    const text = (end: string) => files.find((f) => f.name.endsWith(end))?.text ?? '';
    expect(text('-F_Cu.gtl')).toContain('Copper,L1,Top');
    expect(text('-B_Cu.gbl')).toContain('Copper,L2,Bot');
    expect(text('.drl').match(/^X[\d.]+Y[\d.]+$/gm)).toHaveLength(l.pads.length + l.vias.length);
    expect(text('LEEME.txt')).toContain('2 capas');
  });

  it('PDF de seis hojas y escena 3D con el plano', () => {
    const l = double(true);
    const sheets = pcbSheets(l, 'x');
    expect(sheets).toHaveLength(6);
    expect(new TextDecoder('latin1').decode(sheetsPdf(sheets, 'x')).match(/\/Type \/Page /g)).toHaveLength(6);
    const { group } = buildBoard3D(l);
    expect(group.children.length).toBeGreaterThan(l.pads.length * 3);
    disposeBoard3D(group);
  });
});

describe('esquemas de las prácticas', () => {
  it('ninguna pieza de dos patillas tiene un cable que la deja en corto', () => {
    const shorted = PRACTICE_PROJECTS.flatMap((p) => {
      const { netOfPin } = buildNetlist(p.project.circuit, { resolve });
      return p.project.circuit.components
        .filter((c) => {
          const pins = resolve(c.typeId)?.pins ?? [];
          const [a, b] = pins.map((pin) => netOfPin.get(pinKey(c.id, pin.id)));
          return pins.length === 2 && a !== undefined && a === b;
        })
        .map((c) => `${p.id} ${c.ref}`);
    });
    expect(shorted).toEqual([]);
  });
});

describe('revisión de reglas (DRC)', () => {
  const base = double(false);
  const kinds = (l: PcbLayout, process: keyof typeof PCB_RULES = 'fab') => new Set(runDrc(l, PCB_RULES[process]).issues.map((i) => i.kind));

  it('detecta pistas finas, pistas juntas y cortocircuitos', () => {
    const first = base.traces[0]!;
    expect(kinds({ ...base, traces: base.traces.map((s) => ({ ...s, width: 0.1 })) })).toContain('width');
    const parallel = (mm: number) => ({ ...first, net: 'otra', a: { x: first.a.x, y: first.a.y + mm / PITCH_MM }, b: { x: first.a.x, y: first.a.y + mm / PITCH_MM } });
    expect(kinds({ ...base, pads: [], vias: [], traces: [first, parallel(0.6)] })).toContain('gap');
    expect(kinds({ ...base, pads: [], vias: [], traces: [first, parallel(0.2)] })).toContain('short');
    // En caras distintas no se tocan.
    const other = parallel(0.2);
    const bottom = { net: other.net, a: other.a, b: other.b };
    expect(kinds({ ...base, pads: [], vias: [], traces: [first, first.layer === 'top' ? bottom : { ...other, layer: 'top' as const }] })).toEqual(new Set());
  });

  it('detecta redes abiertas, coronas y agujeros pequeños y cobre en el borde', () => {
    expect(kinds({ ...base, traces: [], vias: [] })).toContain('open');
    expect(kinds({ ...base, pads: base.pads.map((p) => ({ ...p, diameter: p.drill + 0.1 })) })).toContain('ring');
    expect(kinds({ ...base, pads: base.pads.map((p) => ({ ...p, drill: 0.2 })) })).toContain('drill');
    expect(kinds({ ...base, board: { ...base.board, x: base.board.x + 2 } })).toContain('edge');
  });

  it('una placa para fabricante no cumple las reglas del rotulador', () => {
    expect(kinds(base, 'marker')).toContain('width');
  });

  it('la placa de una cara también se revisa', () => {
    expect(errors(pcbLayout(multivibrator(), resolve))).toEqual([]);
  });

  it('corriente admisible según IPC-2221', () => {
    expect(traceAmps(0.5)).toBeCloseTo(1.45, 1);
    expect(traceAmps(1)).toBeCloseTo(2.4, 1);
  });
});
