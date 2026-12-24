import { describe, expect, it } from 'vitest';
import { pinchViewport, wheelAction, type TouchPair } from './touch-gestures';

const free = (s: number) => s;
const v0 = { x: 10, y: 20, scale: 1 };

describe('pinchViewport', () => {
  it('separar los dedos amplía alrededor del punto entre ellos', () => {
    const from: TouchPair = [{ x: 90, y: 100 }, { x: 110, y: 100 }];
    const to: TouchPair = [{ x: 80, y: 100 }, { x: 120, y: 100 }];
    const v = pinchViewport(v0, from, to, free);
    expect(v.scale).toBeCloseTo(2);
    // El punto del circuito bajo (100, 100) sigue bajo (100, 100).
    expect((100 - v.x) / v.scale).toBeCloseTo((100 - v0.x) / v0.scale);
    expect((100 - v.y) / v.scale).toBeCloseTo((100 - v0.y) / v0.scale);
  });

  it('mover los dos dedos juntos desplaza sin cambiar la escala', () => {
    const from: TouchPair = [{ x: 0, y: 0 }, { x: 40, y: 0 }];
    const to: TouchPair = [{ x: 15, y: -5 }, { x: 55, y: -5 }];
    expect(pinchViewport(v0, from, to, free)).toEqual({ scale: 1, x: 25, y: 15 });
  });

  it('respeta los límites de zoom y no divide entre cero', () => {
    const clamp = (s: number) => Math.min(4, Math.max(0.25, s));
    const v = pinchViewport(v0, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 1000, y: 0 }], clamp);
    expect(v.scale).toBe(4);
    const same: TouchPair = [{ x: 5, y: 5 }, { x: 5, y: 5 }];
    expect(pinchViewport(v0, same, same, clamp).scale).toBe(1);
  });
});

describe('wheelAction', () => {
  const wheel = { deltaX: 0, deltaY: 0, ctrlKey: false, metaKey: false, shiftKey: false };

  it('la rueda amplía sin Ctrl, igual que con Ctrl', () => {
    const action = wheelAction({ ...wheel, deltaY: -100 });
    expect(action).toEqual({ type: 'zoom', factor: Math.exp(0.15) });
    expect(wheelAction({ ...wheel, deltaY: -100, ctrlKey: true })).toEqual(action);
  });

  it('el pellizco del panel táctil amplía lo que se separan los dedos', () => {
    // Chromium reparte −100·ln(2) entre muchos pasos pequeños al separar los dedos al doble.
    const step = wheelAction({ ...wheel, deltaY: (-100 * Math.LN2) / 20, ctrlKey: true });
    expect(step.type === 'zoom' ? step.factor ** 20 : 0).toBeCloseTo(2);
  });

  it('con Mayús o con un gesto lateral desplaza', () => {
    expect(wheelAction({ ...wheel, deltaY: 100, shiftKey: true })).toEqual({ type: 'pan', dx: -100, dy: 0 });
    expect(wheelAction({ ...wheel, deltaX: 30, deltaY: 5 })).toEqual({ type: 'pan', dx: -30, dy: -5 });
  });
});
