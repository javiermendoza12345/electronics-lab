import { describe, expect, it } from 'vitest';
import { NOISE_TONES, noiseTones, type AnalogCircuit, type RadioNoise } from './ir.js';
import { noiseValue } from './mna/solver.js';
import { tuningReport } from './tuning.js';

const antenna = (audios: readonly number[]): AnalogCircuit => ({
  nodes: ['a'],
  probes: [],
  elements: [{ kind: 'V', name: 'v', componentId: 'ant1', p: 'a', n: '0', dc: 0, am: audios.map((audio, i) => ({ amplitude: 1, carrier: 1e6 + i * 3e5, audio, depth: 0.5 })) }],
});
const axis = Float64Array.from({ length: 60_001 }, (_, i) => i * 5e-8);
const signal = (f: (t: number) => number) => Float64Array.from(axis, f);
const tone = (a: number, f: number, t: number) => a * Math.sin(2 * Math.PI * f * t + 0.7);

describe('emisora que se oye', () => {
  it('mide el tono de cada una aunque haya continua, deriva y restos de portadora', () => {
    const y = signal((t) => 4 + 20 * t + tone(0.5, 1000, t) + tone(0.05, 3000, t) + tone(0.3, 1e6, t));
    const r = tuningReport(antenna([1000, 3000]), axis, y);
    if (typeof r === 'string') throw new Error(r);
    expect(r.stations.map((s) => s.audio)).toEqual([1000, 3000]);
    expect(r.stations[0]?.level).toBeCloseTo(0.5, 2);
    expect(r.stations[1]?.level).toBeCloseTo(0.05, 2);
    expect(r.separationDb).toBeCloseTo(20, 0);
    expect(r.signalToNoiseDb).toBeGreaterThan(30);
  });

  it('lo que no es ningún tono cuenta como ruido', () => {
    const r = tuningReport(antenna([1000]), axis, signal((t) => tone(0.5, 1000, t) + tone(0.5, 2700, t)));
    if (typeof r === 'string') throw new Error(r);
    expect(r.separationDb).toBeNull();
    expect(Math.abs(r.signalToNoiseDb)).toBeLessThan(1);
  });

  it('explica cuándo no se puede medir', () => {
    const y = signal(() => 0);
    expect(tuningReport({ nodes: [], probes: [], elements: [] }, axis, y)).toBe('no-stations');
    expect(tuningReport(antenna([1000, 1000]), axis, y)).toBe('same-tone');
    expect(tuningReport(antenna([1000, 1100]), axis, y)).toBe('too-short');
  });
});

describe('ruido de una antena', () => {
  const noise: RadioNoise = { rms: 0.4, fLow: 0.9e6, fHigh: 1.7e6, audio: 4000 };

  it('tiene el valor eficaz pedido y media nula', () => {
    const tones = noiseTones(noise);
    let [sum, squares] = [0, 0];
    const n = 400_000;
    for (let i = 0; i < n; i++) {
      const v = noiseValue(tones, i * 2.5e-8);
      sum += v;
      squares += v * v;
    }
    expect(sum / n).toBeCloseTo(0, 2);
    expect(Math.sqrt(squares / n)).toBeCloseTo(0.4, 1);
  });

  it('reparte las portadoras por toda la banda y siempre son las mismas', () => {
    const tones = noiseTones(noise);
    expect(tones).toHaveLength(NOISE_TONES);
    expect(Math.min(...tones.map((s) => s.frequency))).toBeGreaterThan(noise.fLow);
    expect(Math.max(...tones.map((s) => s.frequency))).toBeLessThan(noise.fHigh);
    expect(noiseTones(noise)).toEqual(tones);
  });
});
