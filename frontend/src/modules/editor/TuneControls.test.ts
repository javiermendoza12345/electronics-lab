import { describe, expect, it } from 'vitest';
import { clampPosition, formatPosition, knobAngle, knobStep, tunableSpec } from './TuneControls';

describe('mandos del lienzo', () => {
  it('la sintonía, el volumen y los interruptores tienen mando', () => {
    expect(tunableSpec('passive.capacitor-variable')).toEqual({ kind: 'knob', prop: 'position' });
    expect(tunableSpec('passive.potentiometer')).toEqual({ kind: 'knob', prop: 'position' });
    expect(tunableSpec('electromechanical.switch-spst')).toEqual({ kind: 'switch', prop: 'closed' });
    expect(tunableSpec('passive.resistor')).toBeUndefined();
  });

  it('la posición queda entre 0 y 100 % con un decimal', () => {
    expect(clampPosition(-3)).toBe(0);
    expect(clampPosition(104)).toBe(100);
    expect(clampPosition(68.54)).toBe(68.5);
    expect(formatPosition(68.5)).toBe('68,5 %');
    expect(knobStep(false)).toBe(1);
    expect(knobStep(true)).toBe(0.1);
  });

  it('el indicador gira de −135° a +135°', () => {
    expect(knobAngle(0)).toBe(-135);
    expect(knobAngle(50)).toBe(0);
    expect(knobAngle(100)).toBe(135);
  });
});
