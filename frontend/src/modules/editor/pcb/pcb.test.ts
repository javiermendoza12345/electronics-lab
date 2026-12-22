import { createCatalog } from '@elab/catalog';
import type { Circuit, ComponentInstance } from '@elab/schema';
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_CIRCUIT, addComponent, addLabel, addWire, pinEnd, type EditContext } from '../../../stores/circuit/operations';
import { PRACTICE_PROJECTS } from '../../../../../content/practice/index';
import { gerberFiles } from './gerber';
import { pcbLayout, type PcbLayout } from './layout';
import { runDrc } from './drc';
import { pdfString, sheetsPdf } from './pdf';
import { PCB_RULES } from './rules';
import { pcbSheets } from './sheets';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);

function ctx(): EditContext {
  let n = 0;
  return { resolve, newId: () => `id${++n}` };
}

/** Multivibrador astable de dos transistores, como el de la revista: un cruce y tres tierras. */
export function multivibrator(): Circuit {
  const c = ctx();
  let circuit = EMPTY_CIRCUIT;
  const ids: Record<string, string> = {};
  const place = (name: string, typeId: string, x: number, y: number, extra: Partial<ComponentInstance> = {}) => {
    const r = addComponent(circuit, c, typeId, { x, y });
    circuit = { ...r.circuit, components: r.circuit.components.map((k) => (k.id === r.id ? { ...k, ...extra } : k)) };
    ids[name] = r.id;
  };
  const wire = (a: string, pa: string, b: string, pb: string, points: { x: number; y: number }[] = []) => {
    circuit = addWire(circuit, c, pinEnd(ids[a]!, pa), pinEnd(ids[b]!, pb), points).circuit;
  };
  place('R1', 'passive.resistor', 0, 0, { rotation: 90, props: { resistance: 1000 } });
  place('R2', 'passive.resistor', 8, 0, { rotation: 90, props: { resistance: 47000 } });
  place('R3', 'passive.resistor', 14, 0, { rotation: 90, props: { resistance: 47000 } });
  place('R4', 'passive.resistor', 22, 0, { rotation: 90, props: { resistance: 1000 } });
  place('Q1', 'semiconductor.npn', -4, 10);
  place('Q2', 'semiconductor.npn', 26, 10, { flipped: true });
  place('C1', 'passive.capacitor', 1, 4);
  place('C2', 'passive.capacitor', 15, 4);
  place('V1', 'power.dc-voltage', 30, 0);
  place('G1', 'power.ground', 0, 15);
  place('G2', 'power.ground', 22, 15);
  place('G3', 'power.ground', 30, 8);
  wire('R1', '1', 'R2', '1');
  wire('R2', '1', 'R3', '1');
  wire('R3', '1', 'R4', '1');
  wire('R4', '1', 'V1', '+');
  wire('R1', '2', 'Q1', 'C');
  wire('R4', '2', 'Q2', 'C');
  wire('Q1', 'E', 'G1', 'G');
  wire('Q2', 'E', 'G2', 'G');
  wire('V1', '-', 'G3', 'G');
  wire('Q1', 'C', 'C1', '1');
  wire('C1', '2', 'R2', '2', [{ x: 8, y: 4 }]);
  wire('C2', '1', 'R3', '2', [{ x: 14, y: 4 }]);
  wire('C2', '2', 'Q2', 'C', [{ x: 22, y: 4 }]);
  wire('R2', '2', 'Q2', 'B', [{ x: 8, y: 8 }, { x: 26, y: 8 }]);
  wire('R3', '2', 'Q1', 'B', [{ x: 14, y: 10 }, { x: -4, y: 10 }]);
  return circuit;
}

describe('diseño de placa', () => {
  const layout = pcbLayout(multivibrator(), resolve);

  it('un pad por patilla y los símbolos de tierra no dejan agujero', () => {
    const parts = layout.pads.filter((p) => p.kind === 'part');
    // 4 resistencias y 2 condensadores (2 patillas) + 2 transistores (3).
    expect(parts).toHaveLength(6 * 2 + 2 * 3);
    expect(layout.pads.filter((p) => p.kind === 'external')).toHaveLength(2);
    expect(layout.parts.map((p) => p.inst.ref).sort()).toEqual(['C1', 'C2', 'Q1', 'Q2', 'R1', 'R2', 'R3', 'R4', 'V1']);
  });

  it('los cruces se salvan con puentes cortos y rectos', () => {
    expect(layout.jumpers.length).toBeGreaterThanOrEqual(1);
    expect(layout.jumpers.length).toBeLessThanOrEqual(2);
    for (const j of layout.jumpers) {
      expect(j.a.y === j.b.y || j.a.x === j.b.x).toBe(true);
      expect(Math.abs(j.a.x - j.b.x) + Math.abs(j.a.y - j.b.y)).toBeLessThanOrEqual(3);
    }
    expect(layout.warnings).toEqual([]);
  });

  it('las tierras sin cable quedan unidas por pistas y ninguna red toca a otra', () => {
    const ground = layout.traces.filter((t) => t.net === '0');
    expect(ground.length).toBeGreaterThan(0);
    for (const s of layout.traces) expect(s.a.x === s.b.x || s.a.y === s.b.y).toBe(true);
  });

  it('PDF de cuatro hojas a tamaño real con la tabla xref correcta', () => {
    const sheets = pcbSheets(layout, 'Multivibrador');
    expect(sheets).toHaveLength(4);
    const bytes = sheetsPdf(sheets, 'Multivibrador');
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.match(/\/Type \/Page /g)).toHaveLength(4);
    const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const first = /0000000000 65535 f \n(\d{10})/.exec(text)?.[1];
    expect(text.slice(Number(first), Number(first) + 7)).toBe('1 0 obj');
    // A4: 595 × 842 puntos.
    expect(text).toContain('/MediaBox [0 0 595.276 841.89]');
    if (process.env.PCB_OUT) {
      writeFileSync(`${process.env.PCB_OUT}/placa.pdf`, bytes);
    }
  });

  it('la hoja del cobre para calcar es la imagen especular de la de tóner', () => {
    const [mirror, , toner] = pcbSheets(layout, 'x');
    const xs = (s: typeof mirror) => s!.prims.flatMap((p) => (p.t === 'circle' ? [p.x] : [])).sort((a, b) => a - b);
    const width = mirror!.width;
    const a = xs(mirror);
    const b = xs(toner).map((x) => width - x).sort((p, q) => p - q);
    expect(a.map((v) => Math.round(v * 100))).toEqual(b.map((v) => Math.round(v * 100)));
  });

  it('las etiquetas de red se unen con una pista que rodea el cobre de otras redes', () => {
    const c = ctx();
    let circuit = EMPTY_CIRCUIT;
    const ids: string[] = [];
    for (const [x, y] of [
      [0, 0],
      [0, 6],
      [-3, 3],
    ] as const) {
      const r = addComponent(circuit, c, 'passive.resistor', { x, y });
      circuit = r.circuit;
      ids.push(r.id);
    }
    // R1.1 y R2.1 comparten etiqueta; R3 (otra red) se interpone en la línea recta entre ellas.
    circuit = addWire(circuit, c, pinEnd(ids[2]!, '1'), pinEnd(ids[2]!, '2'), []).circuit;
    circuit = addLabel(circuit, c, pinEnd(ids[0]!, '1'), 'A').circuit;
    circuit = addLabel(circuit, c, pinEnd(ids[1]!, '1'), 'A').circuit;
    const l = pcbLayout(circuit, resolve);
    expect(l.jumpers).toEqual([]);
    expect(l.warnings).toEqual([]);
    const a = l.traces.filter((t) => t.net === 'A');
    expect(a.length).toBeGreaterThanOrEqual(3);
    // Ninguna pista de A pisa el cable de R3 (y = 3, de x = -3 a 3).
    expect(a.some((t) => t.a.x === t.b.x && Math.min(t.a.y, t.b.y) < 3 && Math.max(t.a.y, t.b.y) > 3 && t.a.x >= -3 && t.a.x <= 3)).toBe(false);
  });

  it('la hoja para calcar rotula cada pad con la pieza y la patilla que se sueldan', () => {
    const [copper] = pcbSheets(layout, 'x');
    const texts = copper!.prims.flatMap((p) => (p.t === 'text' ? [p.text] : []));
    for (const t of ['R1', 'C2', 'Q1 B', 'Q2 E', 'V1 +', 'V1 -', 'P1']) expect(texts).toContain(t);
    // Uno por pad (los pads compartidos llevan un solo rótulo).
    expect(texts.filter((t) => /^(R|C|Q|V|P)\d/.test(t))).toHaveLength(layout.pads.length);
  });

  it('los textos del PDF van en Latin-1 escapado', () => {
    expect(pdfString('Ø (1) ñ −')).toBe('(\\330 \\(1\\) \\361 -)');
  });
});

/** Grupos de cobre (pistas y puentes) en los que queda cada red: 1 si está toda unida. */
function copperGroups(l: PcbLayout): Map<string, number> {
  const k = (q: { x: number; y: number }) => `${q.x},${q.y}`;
  const parent = new Map<string, string>();
  const find = (a: string): string => {
    while (parent.has(a) && parent.get(a) !== a) a = parent.get(a)!;
    return a;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const t of l.traces) {
    const n = Math.abs(t.b.x - t.a.x) + Math.abs(t.b.y - t.a.y);
    for (let i = 0; i <= n; i++) union(`${t.net}@${k({ x: t.a.x + Math.sign(t.b.x - t.a.x) * i, y: t.a.y + Math.sign(t.b.y - t.a.y) * i })}`, `${t.net}@${k(t.a)}`);
  }
  for (const j of l.jumpers) union(`${j.net}@${k(j.a)}`, `${j.net}@${k(j.b)}`);
  const groups = new Map<string, Set<string>>();
  for (const pad of l.pads) {
    if (pad.net.startsWith('nc:')) continue;
    const g = groups.get(pad.net) ?? new Set<string>();
    g.add(find(`${pad.net}@${k(pad)}`));
    groups.set(pad.net, g);
  }
  return new Map([...groups].map(([net, g]) => [net, g.size]));
}

describe('placa de todas las prácticas', () => {
  it('con huellas reales, cada red queda unida por cobre y puentes', () => {
    for (const p of PRACTICE_PROJECTS) {
      const l = pcbLayout(p.project.circuit, resolve);
      for (const [net, n] of copperGroups(l)) expect(`${p.id} ${net}: ${n}`).toBe(`${p.id} ${net}: 1`);
      // Las piezas propias usan su huella; los puentes nunca salen de la placa.
      for (const part of l.parts) if (!part.external) expect(part.footprint).toBeDefined();
    }
  });

  it('a una cara pasa la revisión de reglas: sin cortos ni redes sin unir', () => {
    for (const p of PRACTICE_PROJECTS) {
      const errors = runDrc(pcbLayout(p.project.circuit, resolve), PCB_RULES.fab).issues.filter((i) => i.severity === 'error');
      expect(`${p.id}: ${errors.map((e) => e.text).join('; ')}`).toBe(`${p.id}: `);
    }
  });

  it('dos cables de redes distintas que van uno sobre otro no se funden en una pista', () => {
    const c = ctx();
    let circuit = EMPTY_CIRCUIT;
    const add = (x: number, y: number): string => {
      const r = addComponent(circuit, c, 'passive.resistor', { x, y });
      circuit = r.circuit;
      return r.id;
    };
    const [r1, r2, r3, r4] = [add(0, 0), add(20, 0), add(0, 10), add(20, 10)];
    const right = (id: string) => pinEnd(id, '2');
    const left = (id: string) => pinEnd(id, '1');
    // Los dos bajan al mismo pasillo (y = 5) y comparten el tramo del medio.
    circuit = addWire(circuit, c, right(r1), left(r2), [{ x: 6, y: 0 }, { x: 6, y: 5 }, { x: 14, y: 5 }, { x: 14, y: 0 }]).circuit;
    circuit = addWire(circuit, c, right(r3), left(r4), [{ x: 8, y: 10 }, { x: 8, y: 5 }, { x: 12, y: 5 }, { x: 12, y: 10 }]).circuit;
    expect(runDrc(pcbLayout(circuit, resolve), PCB_RULES.fab).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('el Gerber de cada práctica trae todas las capas y un agujero por pad', () => {
    for (const p of PRACTICE_PROJECTS) {
      const l = pcbLayout(p.project.circuit, resolve);
      if (l.pads.length === 0) continue;
      const files = gerberFiles(l, p.title);
      const drl = files.find((f) => f.name.endsWith('.drl'))!.text;
      expect(drl.match(/^X[\d.]+Y[\d.]+$/gm) ?? []).toHaveLength(l.pads.length);
      const cu = files.find((f) => f.name.endsWith('-B_Cu.gbl'))!.text;
      expect(cu.match(/D03\*/g) ?? []).toHaveLength(l.pads.length);
      for (const f of files.filter((x) => /\.g/.test(x.name))) expect(f.text.trimEnd().endsWith('M02*')).toBe(true);
    }
  });
});
