import { describe, expect, it } from 'vitest';
import { bodeMetrics, measure, resampleUniform, spectrum, triggerTimes } from './dsp.js';
import { waveValue, type Wave } from './ir.js';

const grid = (n: number, stop: number) => Float64Array.from({ length: n }, (_, i) => (i * stop) / (n - 1));

describe('dsp', () => {
  const t = grid(20_001, 0.01);
  const sine = Float64Array.from(t, (x) => 2 + 3 * Math.sin(2 * Math.PI * 1000 * x));

  it('mide media, RMS, pico a pico y frecuencia', () => {
    const m = measure(t, sine);
    expect(m.mean).toBeCloseTo(2, 3);
    expect(m.acRms).toBeCloseTo(3 / Math.SQRT2, 3);
    expect(m.peakToPeak).toBeCloseTo(6, 3);
    expect(m.frequency).toBeCloseTo(1000, 0);
  });

  it('dispara en el flanco pedido', () => {
    const up = triggerTimes(t, sine, 2, 'rising', 0.1);
    expect(up).toHaveLength(9);
    expect(up[0]).toBeCloseTo(0.001, 6);
    const down = triggerTimes(t, sine, 2, 'falling', 0.1);
    expect(down[0]).toBeCloseTo(0.0005, 6);
  });

  it('remuestrea promediando (antialiasing)', () => {
    const fine = grid(200_001, 0.001);
    const carrier = Float64Array.from(fine, (x) => Math.sin(2 * Math.PI * 1e6 * x));
    const out = resampleUniform(fine, carrier, 0, 0.001, 48);
    for (const v of out) expect(Math.abs(v)).toBeLessThan(0.01);
  });

  it('el espectro encuentra la fundamental y la distorsión de una cuadrada', () => {
    const s = spectrum(t, sine, 0, 0.01);
    expect(s.fundamental.frequency).toBeCloseTo(1000, -1);
    expect(s.fundamental.amplitude).toBeCloseTo(3, 1);
    expect(s.dc).toBeCloseTo(2, 2);
    expect(s.thd).toBeLessThan(0.01);
    const w: Wave = { shape: 'square', offset: 0, amplitude: 1, frequency: 1000, duty: 0.5, sweepTo: 0, sweepTime: 1 };
    const sq = spectrum(t, Float64Array.from(t, (x) => waveValue(w, x)), 0, 0.01);
    // Cuadrada: fundamental 4/π y THD ≈ 43 % (armónicos impares 1/n).
    expect(sq.fundamental.amplitude).toBeCloseTo(4 / Math.PI, 1);
    expect(sq.thd).toBeGreaterThan(0.38);
    expect(sq.thd).toBeLessThan(0.48);
  });

  it('lee el corte a −3 dB de un filtro RC', () => {
    const fc = 1000;
    const f = Float64Array.from({ length: 121 }, (_, i) => 10 ** (1 + i / 20));
    const db = Float64Array.from(f, (x) => -10 * Math.log10(1 + (x / fc) ** 2));
    const ph = Float64Array.from(f, (x) => (-Math.atan(x / fc) * 180) / Math.PI);
    const b = bodeMetrics(f, db, ph);
    expect(b.highCutoff).toBeGreaterThan(fc * 0.97);
    expect(b.highCutoff).toBeLessThan(fc * 1.03);
    expect(b.phaseAtCutoff).toBeCloseTo(-45, 0);
    expect(Number.isNaN(b.lowCutoff)).toBe(true);
  });
});

describe('formas de onda del generador', () => {
  const base = { offset: 1, amplitude: 2, frequency: 100, duty: 0.25, sweepTo: 1000, sweepTime: 0.1 };
  it('cuadrada con ciclo de trabajo', () => {
    const w: Wave = { ...base, shape: 'square' };
    expect(waveValue(w, 0.001)).toBeCloseTo(3);
    expect(waveValue(w, 0.004)).toBeCloseTo(-1);
  });
  it('triangular y sierra', () => {
    expect(waveValue({ ...base, shape: 'triangle' }, 0.0025)).toBeCloseTo(1);
    expect(waveValue({ ...base, shape: 'triangle' }, 0.005)).toBeCloseTo(3);
    expect(waveValue({ ...base, shape: 'sawtooth' }, 0.005)).toBeCloseTo(1, 1);
  });
  it('el barrido acaba en la frecuencia final', () => {
    const w: Wave = { ...base, shape: 'sweep' };
    const t = grid(200_001, 0.2);
    const y = Float64Array.from(t, (x) => waveValue(w, x));
    expect(measure(t, y, 0.15, 0.2).frequency).toBeCloseTo(1000, -1);
    expect(measure(t, y, 0, 0.01).frequency).toBeLessThan(250);
  });
});
