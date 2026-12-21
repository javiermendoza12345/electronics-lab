import { describe, expect, it } from 'vitest';
import { autoSettings, ceilStep, columns, findSweep, TIME_STEPS, VOLT_STEPS } from './scope';

const t = Float64Array.from({ length: 10_001 }, (_, i) => i * 1e-6);
const sine = Float64Array.from(t, (x) => 1 + Math.sin(2 * Math.PI * 1000 * x));

describe('osciloscopio', () => {
  it('escalas 1-2-5', () => {
    expect(ceilStep(TIME_STEPS, 3e-4)).toBe(5e-4);
    expect(ceilStep(VOLT_STEPS, 0.7)).toBe(1);
  });

  it('el autoajuste deja unos periodos en pantalla y dispara en el valor medio', () => {
    const s = autoSettings(t, [sine, undefined], ['a', null]);
    expect(s.timePerDiv).toBe(5e-4);
    expect(s.trigger.level).toBeCloseTo(1);
    expect(s.channels[0].voltsPerDiv).toBe(1);
  });

  it('el disparo cae en un flanco de subida a una división del borde', () => {
    const s = autoSettings(t, [sine, undefined], ['a', null]);
    const sweep = findSweep(t, sine, s);
    expect(sweep.triggerAt).not.toBeNull();
    // Cruce ascendente del valor medio: múltiplos de 1 ms.
    expect((sweep.triggerAt! * 1000) % 1).toBeCloseTo(0, 3);
    expect(sweep.start).toBeCloseTo(sweep.triggerAt! - s.timePerDiv);
  });

  it('en modo normal sin flanco espera', () => {
    const s = autoSettings(t, [sine, undefined], ['a', null]);
    const sweep = findSweep(t, sine, { ...s, trigger: { ...s.trigger, level: 5, mode: 'normal' } });
    expect(sweep.waiting).toBe(true);
  });

  it('la envolvente por columnas conserva los picos de una señal rápida', () => {
    const fast = Float64Array.from(t, (x) => Math.sin(2 * Math.PI * 1e5 * x));
    const { min, max } = columns(t, fast, 0, 0.01, 100);
    expect(Math.max(...max)).toBeGreaterThan(0.9);
    expect(Math.min(...min)).toBeLessThan(-0.9);
  });
});
