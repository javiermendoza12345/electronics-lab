import type { Circuit, PracticeReport } from '@elab/schema';
import { lang, t } from '../../app/i18n';
import type { Advice } from '../../stores/advice';
import type { Resolver } from '../../stores/circuit/geometry';
import { displayValue } from '../editor/export-image';
import { buildBom } from '../editor/pcb/bom';
import type { Sheet } from '../editor/pcb/sheets';
import type { Measurements, ReportTable } from './data';
import { chartFigure, circuitFigure, circuitScale, timingFigure } from './draw';
import { CONTENT_HEIGHT, CONTENT_WIDTH, LANDSCAPE_FIGURE, ReportFlow } from './flow';

/** Quién hace la práctica. Se recuerda en este navegador y no viaja con el proyecto. */
export interface ReportAuthor {
  readonly name: string;
  readonly course: string;
  readonly teacher: string;
}

export interface ReportProgram {
  readonly ref: string;
  readonly source: string;
  /** Lo último que escribió por el puerto serie. */
  readonly serial: string;
}

export interface ReportInput {
  readonly title: string;
  readonly author: ReportAuthor;
  readonly date: Date;
  readonly texts: PracticeReport;
  readonly circuit: Circuit;
  readonly resolve: Resolver;
  /** null si no hay resultados del circuito tal como está. */
  readonly measurements: Measurements | null;
  readonly advice: readonly Advice[];
  readonly programs: readonly ReportProgram[];
  readonly include: { readonly materials: boolean; readonly program: boolean };
}

/** Por debajo de esta escala los valores no se leen en papel: el esquema pasa a una hoja apaisada. */
const READABLE_MM = 1.5;
const SCHEMATIC_HEIGHT = 130;
const MAX_CODE_LINES = 400;
const SERIAL_LINES = 25;
const ROWS_PER_TIMING = Math.floor((CONTENT_HEIGHT - 30) / 7.5);

/** Informe de práctica completo, en hojas A4 listas para convertir en PDF. */
export function practiceReport(input: ReportInput): Sheet[] {
  const { author, texts, measurements } = input;
  const flow = new ReportFlow();
  const facts: [string, string][] = [[t('Autor'), author.name.trim() || '______________________________']];
  if (author.course.trim()) facts.push([t('Asignatura o grupo'), author.course.trim()]);
  if (author.teacher.trim()) facts.push([t('Profesor'), author.teacher.trim()]);
  facts.push([t('Fecha'), input.date.toLocaleDateString(lang, { dateStyle: 'long' })]);
  flow.title(t('Informe de práctica'), input.title, facts);

  if (texts.objective?.trim()) {
    flow.section(t('Objetivo'), 10);
    flow.paragraph(texts.objective);
  }
  schematic(flow, input);
  if (texts.procedure?.trim()) {
    flow.section(t('Procedimiento'), 10);
    flow.paragraph(texts.procedure);
  }
  if (input.include.program && input.programs.length > 0) programs(flow, input.programs);

  results(flow, measurements);
  if (input.advice.length > 0) {
    flow.section(t('Avisos de la simulación'), 12);
    for (const a of input.advice) flow.bullet(a.title, a.detail);
  }

  flow.section(t('Conclusiones'), 30);
  if (texts.conclusions?.trim()) flow.paragraph(texts.conclusions);
  else flow.blankLines(7);
  return flow.finish(input.title);
}

function results(flow: ReportFlow, measurements: Measurements | null): void {
  flow.section(t('Mediciones'));
  if (!measurements) {
    flow.paragraph(t('Sin mediciones: el circuito no se ha simulado.'), { muted: true });
    return;
  }
  const { conditions, tables, charts, timing } = measurements;
  flow.paragraph(conditions);
  for (const table of tables) flow.table(table);
  if (charts.length === 0 && !timing) return;
  flow.section(t('Gráficas'), 72);
  for (const chart of charts) flow.figure(chartFigure(chart, CONTENT_WIDTH), chart.title);
  if (!timing) return;
  for (let i = 0; i < timing.signals.length; i += ROWS_PER_TIMING) flow.figure(timingFigure({ ...timing, signals: timing.signals.slice(i) }, CONTENT_WIDTH, ROWS_PER_TIMING), timing.title);
}

function schematic(flow: ReportFlow, { circuit, resolve, include }: ReportInput): void {
  const caption = t('Esquema del circuito');
  const upright = circuitScale(circuit, resolve, CONTENT_WIDTH, SCHEMATIC_HEIGHT);
  const wide = circuitScale(circuit, resolve, LANDSCAPE_FIGURE.width, LANDSCAPE_FIGURE.height);
  const landscape = upright < READABLE_MM && wide > upright * 1.2;
  const figure = landscape ? circuitFigure(circuit, resolve, LANDSCAPE_FIGURE.width, LANDSCAPE_FIGURE.height) : circuitFigure(circuit, resolve, CONTENT_WIDTH, SCHEMATIC_HEIGHT);
  const materials = materialsTable(circuit, resolve);
  const listed = include.materials && materials.rows.length > 0;
  flow.section(t('Esquema y materiales'), landscape ? 24 : (figure?.height ?? 0) + 12);
  // Con el esquema en su propia hoja, los materiales aprovechan el sitio que queda en esta.
  if (landscape && listed) flow.table(materials);
  if (landscape) flow.paragraph(t('El esquema está en la hoja siguiente.'), { muted: true });
  if (figure) flow.figure(figure, caption, landscape);
  else flow.paragraph(t('El circuito está vacío.'), { muted: true });
  if (!landscape && listed) flow.table(materials);
}

/** Alimentación, instrumentos y protoboard: no van en la lista de la placa, pero sí en el banco. */
const ON_BENCH = /^(power|instrument)\.|^board\.breadboard$/;

/** Todo lo que hace falta para montar la práctica, con las piezas iguales en una sola línea. */
export function materialsTable(circuit: Circuit, resolve: Resolver): ReportTable {
  const lines = buildBom(circuit, resolve).map((l) => ({ refs: [...l.refs], name: l.name, value: l.value }));
  const bought = new Set(lines.flatMap((l) => l.refs));
  const bench = new Map<string, (typeof lines)[number]>();
  for (const c of circuit.components) {
    const def = resolve(c.typeId);
    if (!def || !ON_BENCH.test(c.typeId) || c.typeId === 'power.ground' || bought.has(c.ref)) continue;
    const value = displayValue(def, c) ?? '';
    const key = `${c.typeId}|${value}`;
    const line = bench.get(key) ?? { refs: [], name: def.name, value };
    line.refs.push(c.ref);
    bench.set(key, line);
  }
  const all = [...lines, ...bench.values()];
  const valued = all.some((l) => l.value !== '');
  return {
    title: t('Lista de materiales'),
    head: [t('Referencias'), t('Cantidad'), t('Pieza'), ...(valued ? [t('Valor')] : [])],
    rows: all.map((l) => [l.refs.join(', '), String(l.refs.length), l.name, ...(valued ? [l.value || '—'] : [])]),
  };
}

function programs(flow: ReportFlow, list: readonly ReportProgram[]): void {
  flow.section(t('Programa'));
  for (const p of list) {
    flow.paragraph(t('Programa de {0}:', { 0: p.ref }));
    const lines = p.source.trimEnd().split(/\r?\n/);
    flow.code(lines.slice(0, MAX_CODE_LINES).join('\n'));
    if (lines.length > MAX_CODE_LINES) flow.paragraph(t('El programa sigue: tiene {0} líneas y aquí van las primeras {1}.', { 0: lines.length, 1: MAX_CODE_LINES }), { muted: true });
    if (p.serial.trim() === '') continue;
    flow.paragraph(t('Últimas líneas del monitor serie:'));
    flow.code(p.serial.trimEnd().split(/\r?\n/).slice(-SERIAL_LINES).join('\n'));
  }
}
