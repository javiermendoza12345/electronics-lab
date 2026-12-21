/**
 * Proyectos de práctica que se verifican con ngspice (el motor por defecto del editor):
 * osciladores y convertidores que conmutan de golpe, donde el MNA integrado no siempre
 * converge. Se comprueban sus lecturas del transitorio y las de sus variaciones.
 */
import type { Check } from '@elab/academy';
import { resolveType } from '@elab/academy';
import { lowerToAnalog, probeValues, sampleAt } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { PRACTICE_PROJECTS } from '../../../../content/practice/index';
import { connectInMemory } from '../core/in-memory-worker';
import { MnaEngine } from '../engines/mna/mna-engine';
import { NgspiceEngine } from '../engines/ngspice/ngspice-engine';
import type { NgspiceFactory } from '../engines/ngspice/ngspice-module';
import { AnalogSimulator } from './simulator';

const dir = new URL('../../../public/engines/ngspice/', import.meta.url);
const wasmBinary = readFileSync(fileURLToPath(new URL('ngspice.wasm', dir)));
const factory: NgspiceFactory = async (opts) => {
  const mod = (await import(fileURLToPath(new URL('ngspice.mjs', dir)))) as { default: NgspiceFactory };
  return mod.default({ ...opts, wasmBinary });
};

const sim = new AnalogSimulator({
  factories: {
    ngspice: () => connectInMemory(new NgspiceEngine(factory) as never).worker,
    mna: () => connectInMemory(new MnaEngine() as never).worker,
  },
});
afterAll(() => sim.dispose());

/** Lecturas de los instrumentos en los instantes pedidos; devuelve los fallos en palabras. */
async function failures(project: Project, checks: readonly Check[]): Promise<string[]> {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(project.circuit, { resolve: resolveType }), resolveType);
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const tran = project.simulation.tran;
  const needsTran = checks.some((c) => c.kind === 'reading' && c.at !== undefined);
  if (needsTran && !tran) return ['El proyecto no tiene transitorio.'];
  const tranResult = needsTran && tran ? (await sim.run(circuit, { kind: 'tran', step: tran.step, stop: tran.stop }, 'ngspice')).result : null;
  const opResult = checks.some((c) => c.kind === 'reading' && c.at === undefined) ? (await sim.run(circuit, { kind: 'op' }, 'ngspice')).result : null;
  const out: string[] = [];
  for (const c of checks) {
    if (c.kind !== 'reading') {
      out.push(`${c.label}: solo se admiten lecturas de instrumentos`);
      continue;
    }
    const result = c.at === undefined ? opResult : tranResult;
    const probe = circuit.probes.find((p) => p.componentId === c.component);
    const values = probe && result ? probeValues(result, probe) : null;
    const v = !values ? Number.NaN : c.at !== undefined && result?.axis ? sampleAt(result.axis, values, c.at) : (values[0] ?? Number.NaN);
    if (!(v >= c.range.min && v <= c.range.max)) out.push(`${c.label}: ${v} (t = ${c.at ?? 'op'}), se esperaba de ${c.range.min} a ${c.range.max}`);
  }
  return out;
}

const projects = PRACTICE_PROJECTS.filter((p) => p.engine === 'ngspice');

describe.each(projects.map((p) => [p.title, p] as const))('%s', (_t, p) => {
  it('el resultado esperado se cumple con ngspice', { timeout: 120_000 }, async () => {
    expect(await failures(p.project, p.checks)).toEqual([]);
  });

  const verified = p.variations.filter((v) => v.apply && v.checks);
  if (verified.length > 0) {
    it.each(verified.map((v) => [v.text, v] as const))('variación: %s', { timeout: 120_000 }, async (_x, v) => {
      expect(await failures(v.apply?.(p.project) ?? p.project, v.checks ?? [])).toEqual([]);
    });
  }
});

it('hay proyectos de práctica verificados con ngspice', () => {
  expect(projects.length).toBeGreaterThan(0);
});
