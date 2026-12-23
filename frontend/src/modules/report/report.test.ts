import { mkdirSync, writeFileSync } from 'node:fs';
import { lowerToAnalog, mnaOperatingPoint, mnaTransient, type AnalogCircuit, type AnalogResult } from '@elab/analog';
import { DigitalSimulator, digitalSignals, lowerToDigital, truthTable } from '@elab/digital';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit } from '@elab/schema';
import { describe, expect, it } from 'vitest';
import { resolveType } from '../../app/catalog';
import { PRACTICE_PROJECTS } from '../../app/content';
import type { SimulationOutput } from '../../stores/editor-store';
import { defaultSignals } from '../../stores/simulation';
import { textRuns, textWidth, wrapText } from '../editor/pcb/pdf-text';
import { sheetsPdf } from '../editor/pcb/pdf';
import type { Sheet } from '../editor/pcb/sheets';
import { loadAuthor, saveAuthor } from './author';
import { analogMeasurements, digitalMeasurements, type Measurements } from './data';
import { chartFigure } from './draw';
import { materialsTable, practiceReport, type ReportInput } from './report';

const lower = (c: Circuit): AnalogCircuit => lowerToAnalog(buildNetlist(c, { resolve: resolveType }), resolveType).circuit;
const outputOf = (circuit: AnalogCircuit, result: AnalogResult): SimulationOutput => ({ engine: 'mna', circuit, result, elapsedMs: 1, spice: null, native: false, heat: null, circuitRevision: 0 });

const input = (circuit: Circuit, measurements: Measurements | null, extra: Partial<ReportInput> = {}): ReportInput => ({
  title: 'Práctica de prueba',
  author: { name: 'Ana Núñez', course: '2.º B', teacher: '' },
  date: new Date(2026, 11, 22),
  texts: {},
  circuit,
  resolve: resolveType,
  measurements,
  advice: [],
  programs: [],
  include: { materials: true, program: true },
  ...extra,
});

const texts = (sheets: readonly Sheet[]) => sheets.flatMap((s) => s.prims.flatMap((p) => (p.t === 'text' ? [p.text] : [])));

/** Nada se sale de la hoja: ni textos, ni cables, ni gráficas. */
function expectInside(sheets: readonly Sheet[]): void {
  for (const s of sheets) {
    for (const p of s.prims) {
      if (p.t === 'poly') for (const q of p.pts) expect(q.x >= 5 && q.x <= s.width - 5 && q.y >= 5 && q.y <= s.height - 5, JSON.stringify(p).slice(0, 200)).toBe(true);
      if (p.t !== 'text') continue;
      const w = textWidth(p.text, p.size, p.mono ? 'mono' : p.bold ? 'bold' : 'regular');
      const left = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'end' ? p.x - w : p.x;
      expect(left >= 5 && left + w <= s.width - 5 && p.y >= 5 && p.y <= s.height - 5, `${s.title}: ${p.text}`).toBe(true);
    }
  }
}

/** Con REPORT_OUT se guardan los PDF para mirarlos. */
function save(name: string, sheets: readonly Sheet[]): Uint8Array {
  const bytes = sheetsPdf(sheets, name);
  const dir = process.env['REPORT_OUT'];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/${name}.pdf`, bytes);
  }
  return bytes;
}

describe('texto del PDF', () => {
  it('mide con las métricas de Helvetica y pasa a Symbol los signos que no están en WinAnsi', () => {
    // A = 667, B = 667 milésimas de em.
    expect(textWidth('AB', 10)).toBeCloseTo(13.34);
    const runs = textRuns('10 kΩ ≤ µ', 'regular');
    expect(runs.map((r) => r.symbol)).toEqual([false, true, false, true, false]);
    expect(runs[1]?.codes).toEqual([87]);
    // El ohmio de Unicode, la mu griega y una letra que no existe en Latin-1.
    expect(textRuns('\u2126', 'regular')[0]?.codes).toEqual([87]);
    expect(textRuns('\u03bcő', 'regular')[0]?.codes).toEqual([181, 111]);
  });

  it('todos los signos de los símbolos y de los nombres de las piezas tienen dibujo en el PDF', () => {
    const missing = new Set<string>();
    for (const def of createCatalog().list()) {
      const words = [def.name, ...def.symbol.shapes.flatMap((s) => (s.type === 'text' ? [s.text] : []))];
      for (const w of words) if (!w.includes('?') && textRuns(w, 'regular').some((r) => r.codes.includes(63))) missing.add(w);
    }
    expect([...missing]).toEqual([]);
  });

  it('parte las líneas sin pasarse del ancho ni perder texto', () => {
    const text = 'La tensión medida coincide con la calculada.\nSuperpalabralarguísimaquenocabeenlalínea fin';
    const lines = wrapText(text, 3.6, 30);
    for (const l of lines) expect(textWidth(l, 3.6)).toBeLessThanOrEqual(30);
    expect(lines.join('').replaceAll(' ', '')).toBe(text.replaceAll(/[ \n]/g, ''));
  });
});

describe('informe de práctica', () => {
  const divider = PRACTICE_PROJECTS.find((p) => p.project.circuit.components.some((c) => c.typeId === 'instrument.voltmeter') && p.project.simulation.analysis === 'op');

  it('un punto de operación da esquema, materiales, tablas y conclusiones en PDF', () => {
    const { circuit } = divider!.project;
    const analog = lower(circuit);
    const measurements = analogMeasurements({ output: outputOf(analog, mnaOperatingPoint(analog)), variation: null, components: circuit.components, ambient: undefined, signals: [] });
    expect(measurements.tables.map((x) => x.title)).toEqual(expect.arrayContaining(['Instrumentos', 'Tensiones de red']));
    const sheets = practiceReport(input(circuit, measurements, { title: divider!.title, texts: { objective: 'Comprobar la ley de Ohm con R = 10 kΩ.', conclusions: 'Coincide.' } }));
    const all = texts(sheets);
    for (const s of ['1. Objetivo', '2. Esquema y materiales', '3. Mediciones', '4. Conclusiones', 'Coincide.', 'Ana Núñez', `Página 1 de ${sheets.length}`]) expect(all).toContain(s);
    for (const c of circuit.components) if (c.typeId !== 'power.ground') expect(all).toContain(c.ref);
    // En el banco también hacen falta la fuente y el instrumento, que la lista de la placa no lleva.
    expect(materialsTable(circuit, resolveType).rows.map((r) => r[0])).toEqual(['RV1', 'V1', 'VM1']);
    expectInside(sheets);
    const pdf = new TextDecoder('latin1').decode(save('operacion', sheets));
    expect(pdf.match(/\/Type \/Page /g)).toHaveLength(sheets.length);
    expect(pdf).toContain('/BaseFont /Symbol');
  });

  it('un transitorio da medidas de cada señal y gráficas', () => {
    const { circuit } = divider!.project;
    const analog = lower(circuit);
    const result = mnaTransient(analog, 1e-5, 1e-3);
    const signals = defaultSignals(analog);
    const m = analogMeasurements({ output: outputOf(analog, result), variation: null, components: circuit.components, ambient: undefined, signals });
    expect(m.tables[0]?.rows).toHaveLength(signals.length);
    expect(m.charts.length).toBeGreaterThan(0);
    const sheets = practiceReport(input(circuit, m));
    expect(texts(sheets)).toContain('3. Gráficas');
    expectInside(sheets);
    save('transitorio', sheets);
  });

  it('lo que marca un multímetro va en el informe aunque no se elija su señal', () => {
    const circuit: Circuit = { ...divider!.project.circuit, components: divider!.project.circuit.components.map((c) => (c.typeId === 'instrument.voltmeter' ? { ...c, typeId: 'instrument.multimeter', props: {} } : c)) };
    const analog = lower(circuit);
    const m = analogMeasurements({ output: outputOf(analog, mnaTransient(analog, 1e-5, 1e-3)), variation: null, components: circuit.components, ambient: undefined, signals: [] });
    expect(m.charts).toEqual([]);
    expect(m.tables.map((x) => [x.title, x.rows])).toEqual([['Instrumentos', [['VM1', '4.5 V']]]]);
  });

  it('un circuito digital lleva su tabla de verdad completa y el cronograma', () => {
    const p = PRACTICE_PROJECTS.find((x) => x.project.simulation.analysis === 'digital' && x.project.circuit.components.filter((c) => c.typeId === 'logic.input').length >= 2)!;
    const { circuit } = lowerToDigital(buildNetlist(p.project.circuit, { resolve: resolveType }), resolveType);
    const result = new DigitalSimulator(circuit).run({ stop: 1e7 });
    const table = truthTable(circuit);
    const m = digitalMeasurements({ circuit, result, table: table, tableNote: null, elapsedMs: 1, circuitRevision: 0 });
    expect(m.timing?.signals).toEqual(digitalSignals(circuit));
    const sheets = practiceReport(input(p.project.circuit, m, { title: p.title }));
    expectInside(sheets);
    save('digital', sheets);
  });

  it('ninguna práctica se sale de la hoja', () => {
    for (const p of PRACTICE_PROJECTS) {
      if (p.project.circuit.components.length === 0) continue;
      const programs = p.code ? [{ ref: 'A1', source: p.code.text, serial: 'Hola\nmundo' }] : [];
      const sheets = practiceReport(input(p.project.circuit, null, { title: p.title, programs }));
      expectInside(sheets);
      if (p.code && p.project.circuit.components.length > 5) save('programa', sheets);
    }
  });

  it('un esquema muy ancho va solo en una hoja apaisada', () => {
    const { circuit } = divider!.project;
    // La misma práctica repetida ocho veces de izquierda a derecha.
    const wide: Circuit = { ...circuit, wires: [], junctions: [], labels: [], components: Array.from({ length: 8 }, (_, i) => circuit.components.map((c) => ({ ...c, id: `${c.id}_${i}`, ref: `${c.ref}${i}`, position: { x: c.position.x + 30 * i, y: c.position.y } }))).flat() };
    const sheets = practiceReport(input(wide, null));
    expect(sheets.map((s) => s.width > s.height)).toContain(true);
    expect(sheets[0]!.width).toBe(210);
    expectInside(sheets);
    save('apaisado', sheets);
  });

  it('sin conclusiones deja renglones, y un texto muy largo sigue en otra hoja', () => {
    const { circuit } = divider!.project;
    const rules = (s: readonly Sheet[]) => s.flatMap((x) => x.prims).filter((p) => p.t === 'poly' && p.w === 0.2 && p.pts.length === 2 && p.pts[0]!.y === p.pts[1]!.y).length;
    const blank = practiceReport(input(circuit, null));
    expect(rules(blank)).toBeGreaterThanOrEqual(7);
    const long = practiceReport(input(circuit, null, { texts: { conclusions: 'Una frase que se repite muchas veces. '.repeat(400) } }));
    expect(long.length).toBeGreaterThan(blank.length);
    expectInside(long);
  });

  it('una gráfica con cientos de miles de puntos no pierde los picos ni infla el PDF', () => {
    const x = Float64Array.from({ length: 200_000 }, (_, i) => i * 1e-6);
    const y = x.map((_, i) => (i === 123_456 ? 10 : Math.sin(i / 500)));
    const f = chartFigure({ title: 'V', xUnit: 's', yUnit: 'V', logX: false, series: [{ name: 'a', x, y }] }, 174);
    const curve = f.prims.filter((p) => p.t === 'poly' && p.w === 0.4).flatMap((p) => (p.t === 'poly' ? p.pts : []));
    expect(curve.length).toBeLessThan(2600);
    const top = Math.min(...curve.map((p) => p.y));
    expect(top).toBeLessThan(8);
  });
});

describe('datos de quien firma', () => {
  it('se recuerdan en el navegador y un dato dañado no rompe nada', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    saveAuthor({ name: 'Ana', course: 'B', teacher: '' }, storage);
    expect(loadAuthor(storage)).toEqual({ name: 'Ana', course: 'B', teacher: '' });
    expect(loadAuthor({ getItem: () => '{"name":3' })).toEqual({ name: '', course: '', teacher: '' });
    expect(loadAuthor({ getItem: () => '{"name":3}' }).name).toBe('');
  });
});
