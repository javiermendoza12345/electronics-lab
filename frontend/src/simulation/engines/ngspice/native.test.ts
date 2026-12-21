import { fromSpice, toSpice, type AnalogCircuit, type Analysis } from '@elab/analog';
import { describe, expect, it } from 'vitest';
import { connectInMemory } from '../../core/in-memory-worker';
import { AnalogSimulator, SimulationFailure } from '../../analog/simulator';
import { MnaEngine } from '../mna/mna-engine';
import { NativeSpiceError, parseRaw, parseReply, type NativeSpice } from './native';
import { nodeSpice } from './native-harness.test-util';

const RC: AnalogCircuit = {
  nodes: ['in', 'out'],
  probes: [],
  elements: [
    { kind: 'V', name: 'V_V1', componentId: 'v1', p: 'in', n: '0', dc: 5, ac: { magnitude: 1, phaseDeg: 0 } },
    { kind: 'R', name: 'R_R1', componentId: 'r1', a: 'in', b: 'out', value: 1000 },
    { kind: 'C', name: 'C_C1', componentId: 'c1', a: 'out', b: '0', value: 1e-6, ic: 0 },
  ],
};

/** Archivo de resultados como los que escribe ngspice. */
function raw(names: readonly string[], rows: readonly (readonly number[])[], options: { flags?: string; eol?: string } = {}): Uint8Array {
  const { flags = 'real', eol = '\n' } = options;
  const lines = ['Title: * t', 'Plotname: Transient Analysis', `Flags: ${flags}`, `No. Variables: ${names.length}`, `No. Points: ${rows.length} `, 'Variables:', ...names.map((n, i) => `\t${i}\t${n}\tvoltage`), 'Binary:'];
  const head = new TextEncoder().encode(lines.join(eol) + eol);
  const data = new Uint8Array(Float64Array.from(rows.flat()).buffer);
  const out = new Uint8Array(head.length + data.length);
  out.set(head);
  out.set(data, head.length);
  return out;
}

function reply(log: string, body: Uint8Array): ArrayBuffer {
  const text = new TextEncoder().encode(log);
  const out = new Uint8Array(4 + text.length + body.length);
  new DataView(out.buffer).setUint32(0, text.length, true);
  out.set(text, 4);
  out.set(body, 4 + text.length);
  return out.buffer;
}

describe('resultados del ngspice nativo', () => {
  it.each(['\n', '\r\n'])('lee los vectores con los nombres del motor WASM', (eol) => {
    const vectors = parseRaw(raw(['time', 'v(n_out)', 'i(v_v1)'], [[0, 1, -2], [1e-3, 3, -4]], { eol }).buffer as ArrayBuffer);
    expect(vectors['time']?.real).toEqual(Float64Array.of(0, 1e-3));
    expect(vectors['n_out']?.real).toEqual(Float64Array.of(1, 3));
    expect(vectors['v_v1#branch']?.real).toEqual(Float64Array.of(-2, -4));
  });

  it('separa la parte real y la imaginaria en AC', () => {
    const v = parseRaw(raw(['frequency', 'v(a)'], [[10, 0, 1, 2], [20, 0, 3, 4]], { flags: 'complex' }).buffer as ArrayBuffer);
    expect(v['a']).toEqual({ real: Float64Array.of(1, 3), imag: Float64Array.of(2, 4) });
  });

  it('un archivo cortado o un error de ngspice no se dan por buenos', () => {
    const whole = raw(['time', 'v(a)'], [[0, 1], [1, 2]]);
    expect(() => parseRaw(whole.slice(0, -8).buffer)).toThrow(/incompleto/);
    expect(() => parseReply(reply('Warning: singular matrix:  check node a\n', whole))).toThrow(NativeSpiceError);
    expect(() => parseReply(reply('', new Uint8Array()))).toThrow(NativeSpiceError);
    expect(Object.keys(parseReply(reply("Warning: can't find the initialization file spinit.\n", whole)))).toEqual(['time', 'a']);
  });
});

describe('simulador con ngspice nativo', () => {
  const factories = {
    mna: () => connectInMemory(new MnaEngine() as never).worker,
    ngspice: () => {
      throw new Error('no debía usar WASM');
    },
  };
  const fake = (over: Partial<NativeSpice>): NativeSpice => ({ available: () => Promise.resolve(true), run: () => Promise.reject(new NativeSpiceError('x')), stop: () => undefined, ...over });

  it('traduce su fallo y no pide más de lo que cabe en memoria', async () => {
    const sim = new AnalogSimulator({ factories, native: fake({ run: () => Promise.reject(new NativeSpiceError('Timestep too small')) }) });
    await expect(sim.run(RC, { kind: 'op' }, 'ngspice')).rejects.toMatchObject({ name: 'SimulationFailure', detail: 'Timestep too small' });
    await expect(sim.run(RC, { kind: 'tran', step: 1e-9, stop: 1 }, 'ngspice')).rejects.toThrow(SimulationFailure);
  });

  it('detener la simulación detiene el programa', async () => {
    let fail: (e: Error) => void = () => undefined;
    const sim = new AnalogSimulator({
      factories,
      native: fake({
        run: () => new Promise((_, reject) => (fail = reject)),
        stop: () => fail(new NativeSpiceError('Simulación detenida por el usuario.')),
      }),
    });
    const running = sim.run(RC, { kind: 'op' }, 'ngspice');
    setTimeout(() => sim.stop(), 5);
    await expect(running).rejects.toMatchObject({ detail: 'Simulación detenida por el usuario.' });
  });

  it.skipIf(nodeSpice === null).each<Analysis>([{ kind: 'op' }, { kind: 'tran', step: 1e-5, stop: 5e-3 }, { kind: 'ac', sweep: 'dec', points: 10, fStart: 10, fStop: 1e4 }])('el ejecutable real resuelve $kind', async (analysis) => {
    const deck = toSpice(RC, analysis, undefined, true);
    const r = fromSpice(deck, analysis, (await nodeSpice?.run(deck.text)) ?? {});
    expect(Object.keys(r.voltages).sort()).toEqual(['0', 'in', 'out']);
    expect(Object.keys(r.currents)).toEqual(['V_V1']);
    const out = r.voltages['out'] ?? new Float64Array();
    if (analysis.kind === 'op') expect(out[0]).toBeCloseTo(5, 6);
    if (analysis.kind === 'tran') expect(out[out.length - 1]).toBeCloseTo(5 * (1 - Math.exp(-5)), 2);
    if (analysis.kind === 'ac') expect(Math.hypot(out[20] ?? 0, r.imag?.voltages['out']?.[20] ?? 0)).toBeCloseTo(1 / Math.hypot(1, 2 * Math.PI), 4);
  });
});
