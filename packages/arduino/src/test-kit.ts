import { lowerToAnalog, type AnalogCircuit } from '@elab/analog';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { BOARDS, type BoardSpec } from './boards.js';
import { ArduinoSimulation, type CosimOptions } from './cosim.js';
import { MicroPythonVm, type MicroPythonFactory } from './micropython/vm.js';

/** Ayudas de las pruebas de integración: circuitos escritos como listas de piezas y cables. */

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);

export type Part = readonly [id: string, typeId: string, props?: Record<string, number | string | boolean>];
export type Wire = readonly [from: string, pin: string, to: string, pin: string];

export function circuitOf(parts: readonly Part[], wires: readonly Wire[]): AnalogCircuit {
  const components: ComponentInstance[] = parts.map(([id, typeId, props], i) => ({
    id,
    typeId,
    typeVersion: 1,
    ref: `${resolve(typeId)?.refPrefix ?? 'X'}${i + 1}`,
    position: { x: 0, y: 0 },
    rotation: 0,
    flipped: false,
    props: props ?? {},
  }));
  const end = (componentId: string, pinId: string): WireEnd => ({ componentId, pinId });
  const circuit: Circuit = { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
  const lowered = lowerToAnalog(buildNetlist(circuit, { resolve }), resolve, { realtime: true });
  if (lowered.diagnostics.length > 0) throw new Error(lowered.diagnostics.map((d) => d.message).join('\n'));
  return lowered.circuit;
}

const DIST = new URL('../../../frontend/public/engines/micropython/', import.meta.url);

/** Intérprete de MicroPython de una placa: el mismo WebAssembly que usa el navegador. */
export async function micropython(board: string): Promise<MicroPythonVm> {
  const { default: factory } = (await import(new URL('micropython.mjs', DIST).href)) as { default: MicroPythonFactory };
  const wasm = await WebAssembly.compile(gunzipSync(readFileSync(new URL('micropython.wasm.gzip', DIST))));
  return MicroPythonVm.create(factory, wasm, board);
}

/** Simulación con un programa de MicroPython en la placa `u`. */
export async function python(board: 'pico' | 'esp32', source: string, parts: readonly Part[] = [], wires: readonly Wire[] = [], options: CosimOptions = {}): Promise<ArduinoSimulation> {
  const typeId = board === 'pico' ? 'board.raspberry-pi-pico' : 'board.esp32-devkit';
  return new ArduinoSimulation(circuitOf([['u', typeId], ...parts], wires), new Map([['u', new TextEncoder().encode(source)]]), {
    ...options,
    micropython: new Map([['u', await micropython(board)]]),
  });
}

export function serialText(sim: ArduinoSimulation, id = 'u'): string {
  return new TextDecoder().decode(sim.takeSerial().get(id) ?? new Uint8Array());
}

export const UNO = BOARDS['uno'] as BoardSpec;
