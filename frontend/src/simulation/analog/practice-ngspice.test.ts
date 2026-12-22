/**
 * Todas las prácticas, retos y tutoriales con circuito analógico se verifican con ngspice, el
 * motor por defecto del editor: es lo que ve quien los abre y pulsa «Simular». Las pruebas de
 * content/ los comprueban con el MNA integrado, el que usa la corrección automática.
 */
import type { Check } from '@elab/academy';
import { checkAnalogResults, resolveType } from '@elab/academy';
import { lowerToAnalog } from '@elab/analog';
import { buildNetlist } from '@elab/netlist';
import type { Project } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CHALLENGES, PRACTICE_PROJECTS, practiceDomain } from '../../../../content/practice/index';
import { TUTORIALS } from '../../../../content/tutorials/index';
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

const isAnalog = (c: Check): boolean => c.kind === 'reading' || c.kind === 'led' || c.kind === 'actuator';

/** Simula con ngspice lo que piden las comprobaciones y devuelve las que no se cumplen. */
async function failures(project: Project, checks: readonly Check[]): Promise<string[]> {
  const { circuit, diagnostics } = lowerToAnalog(buildNetlist(project.circuit, { resolve: resolveType }), resolveType);
  expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  const timed = checks.some((c) => c.kind === 'reading' && c.at !== undefined);
  const still = checks.some((c) => c.kind !== 'reading' || c.at === undefined);
  const t = project.simulation.tran;
  if (timed && !t) return ['El proyecto no tiene transitorio.'];
  const tran = timed && t ? (await sim.run(circuit, { kind: 'tran', step: t.step, stop: t.stop }, 'ngspice')).result : null;
  const op = still ? (await sim.run(circuit, { kind: 'op' }, 'ngspice')).result : null;
  return checkAnalogResults(project, circuit, { op, tran }, checks)
    .filter((r) => !r.ok)
    .map((r) => `${r.label}: ${r.detail}`);
}

interface Case {
  readonly name: string;
  readonly project: Project;
  readonly checks: readonly Check[];
}

const practice: Case[] = PRACTICE_PROJECTS.flatMap((p) => [
  { name: p.id, project: p.project, checks: p.checks },
  ...p.variations.flatMap((v) => (v.apply && v.checks ? [{ name: `${p.id}, variación: ${v.text}`, project: v.apply(p.project), checks: v.checks }] : [])),
]);
const challenges: Case[] = CHALLENGES.map((c) => ({ name: c.id, project: c.solve(c.start), checks: c.checks }));
const tutorials: Case[] = TUTORIALS.flatMap((t) => [
  { name: t.id, project: t.project, checks: t.checks },
  ...t.exercises.map((e) => ({ name: `${t.id}, ejercicio ${e.id}`, project: e.solve(t.project), checks: e.checks })),
]);

describe.each([
  ['prácticas', practice],
  ['retos', challenges],
  ['tutoriales', tutorials],
] as const)('%s con ngspice', (_kind, all) => {
  const analog = all.map((c) => ({ ...c, checks: c.checks.filter(isAnalog) })).filter((c) => c.checks.length > 0);

  it.each(analog.map((c) => [c.name, c] as const))('%s', { timeout: 60_000 }, async (_name, c) => {
    expect(await failures(c.project, c.checks)).toEqual([]);
  });
});

it('ninguna práctica analógica se queda sin comprobar con ngspice', () => {
  const missing = PRACTICE_PROJECTS.filter((p) => practiceDomain(p) === 'analog' && !p.checks.some(isAnalog));
  expect(missing.map((p) => p.id)).toEqual([]);
});
