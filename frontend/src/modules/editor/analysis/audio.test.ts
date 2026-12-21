import { describe, expect, it } from 'vitest';
import { SilentSignalError, audioClip } from './audio';

const grid = (n: number, stop: number) => Float64Array.from({ length: n }, (_, i) => (i * stop) / (n - 1));

describe('audio de una señal', () => {
  it('toma periodos completos, quita la continua y normaliza', () => {
    const t = grid(40_001, 0.01);
    const y = Float64Array.from(t, (x) => 5 + 0.2 * Math.sin(2 * Math.PI * 1000 * x));
    const clip = audioClip(t, y, 48_000);
    expect(clip.frequency).toBeCloseTo(1000, 0);
    expect(clip.peak).toBeCloseTo(0.2, 2);
    // Cuatro periodos de 1 ms entre el primer y el último cruce de la segunda mitad.
    expect(clip.loopEnd).toBeCloseTo(0.004, 4);
    const max = Math.max(...clip.samples);
    expect(max).toBeCloseTo(0.8, 2);
    const mean = clip.samples.reduce((a, b) => a + b, 0) / clip.samples.length;
    expect(Math.abs(mean)).toBeLessThan(0.01);
    // El bucle empieza y acaba cerca de cero: sin chasquido.
    expect(Math.abs(clip.samples[0]!)).toBeLessThan(0.1);
  });

  it('una señal continua no se puede escuchar', () => {
    const t = grid(100, 0.01);
    expect(() => audioClip(t, new Float64Array(100).fill(3), 48_000)).toThrow(SilentSignalError);
  });
});
