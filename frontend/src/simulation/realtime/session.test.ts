import { lowerToAnalog } from '@elab/analog';
import { createCatalog } from '@elab/catalog';
import { buildNetlist } from '@elab/netlist';
import type { Circuit, ComponentInstance, WireEnd } from '@elab/schema';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { connectInMemory } from '../core/in-memory-worker';
import { AvrEngine, type RealtimeFrame } from '../engines/avr/avr-engine';
import { RealtimeLoadError, RealtimeSession } from './session';

const catalog = createCatalog();
const resolve = (t: string) => catalog.get(t);
const hex = (name: string): string => readFileSync(new URL(`../../../../packages/arduino/examples/${name}/${name}.hex`, import.meta.url), 'utf8');

function schematic(parts: [string, string, Record<string, number | string | boolean>?][], wires: [string, string, string, string][]): Circuit {
  const components: ComponentInstance[] = parts.map(([id, typeId, props], i) => ({
    id, typeId, typeVersion: 1, ref: `${resolve(typeId)!.refPrefix}${i + 1}`, position: { x: 0, y: 0 }, rotation: 0, flipped: false, props: props ?? {},
  }));
  const end = (c: string, p: string): WireEnd => ({ componentId: c, pinId: p });
  return { components, wires: wires.map(([a, pa, b, pb], i) => ({ id: `w${i}`, from: end(a, pa), to: end(b, pb), points: [] })), junctions: [], labels: [] };
}

const ledButton = lowerToAnalog(
  buildNetlist(
    schematic(
      [['u', 'board.arduino-uno'], ['sw', 'electromechanical.pushbutton'], ['r', 'passive.resistor', { resistance: 220 }], ['led', 'semiconductor.led']],
      [['u', 'D2', 'sw', '1'], ['sw', '2', 'u', 'GND'], ['u', 'D13', 'r', '1'], ['r', '2', 'led', 'A'], ['led', 'K', 'u', 'GND']],
    ),
    { resolve },
  ),
  resolve,
  { realtime: true },
).circuit;

const session = () => new RealtimeSession(() => connectInMemory(new AvrEngine() as never).worker);
const until = async (cond: () => boolean, ms = 5000): Promise<void> => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('tiempo agotado');
    await new Promise((r) => setTimeout(r, 10));
  }
};

describe('RealtimeSession (Worker en memoria, reloj real)', () => {
  it('corre en tiempo real, responde al pulsador y entrega el puerto serie', async () => {
    const s = session();
    await s.load(ledButton, { u: hex('pulsador') });
    const frames: RealtimeFrame[] = [];
    let serial = '';
    let ended: unknown = undefined;
    s.start({ onFrame: (f) => frames.push(f), onSerial: (_id, b) => (serial += new TextDecoder().decode(b)), onEnd: (e) => (ended = e) });

    await until(() => (frames.at(-1)?.time ?? 0) > 0.2);
    expect(frames.at(-1)!.diodeCurrents['led']!).toBeLessThan(1e-9);
    s.press('sw', true);
    await until(() => (frames.at(-1)?.diodeCurrents['led'] ?? 0) > 10e-3);
    await until(() => serial.includes('pulsado'));
    s.stop();
    await until(() => ended !== undefined);
    expect(ended).toBeNull();
    // El tiempo simulado avanza a ritmo de reloj real (con margen para el equipo de CI).
    const last = frames.at(-1)!;
    expect(last.time).toBeGreaterThan(0.2);
    expect(frames.some((f) => f.speed > 0.3)).toBe(true);
    // Cada espera tiene su propio límite de 5 s; el de la prueba cubre la suma. Con el límite
    // por defecto (5 s en total) fallaba en un runner de CI cargado (5,9 s) sin que nada
    // estuviera mal.
  }, 30_000);

  it('sin programa o con un .hex dañado no arranca y explica por qué', async () => {
    await expect(session().load(ledButton, {})).rejects.toThrow(/no tiene programa/);
    const err = await session()
      .load(ledButton, { u: ':0100000000FF\n' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RealtimeLoadError);
    expect((err as RealtimeLoadError).message).toMatch(/no es válido/);
  });
});
