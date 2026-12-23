import { describe, expect, it } from 'vitest';
import {
  astable555,
  astable555Design,
  bandsForResistance,
  branchCircuit,
  dividerR1,
  E_SERIES,
  monostable555,
  nearestStandard,
  rcCutoff,
  rcResistorFor,
  rcResponse,
  resistorFromBands,
  voltageDivider,
} from './calculators';

describe('código de colores', () => {
  it('lee resistencias de 4, 5 y 6 bandas', () => {
    expect(resistorFromBands(['amarillo', 'violeta', 'rojo', 'oro'])).toEqual({ ohms: 4700, tolerance: 5 });
    expect(resistorFromBands(['marron', 'negro', 'negro', 'rojo', 'marron'])).toEqual({ ohms: 10_000, tolerance: 1 });
    expect(resistorFromBands(['rojo', 'rojo', 'negro', 'oro', 'oro'])).toEqual({ ohms: 22, tolerance: 5 });
    expect(resistorFromBands(['naranja', 'naranja', 'oro', 'plata'])?.ohms).toBe(3.3);
    expect(resistorFromBands(['marron', 'negro', 'negro', 'marron', 'marron', 'rojo'])).toEqual({ ohms: 1000, tolerance: 1, tempco: 50 });
  });

  it('rechaza colores imposibles en cada posición', () => {
    expect(resistorFromBands(['oro', 'violeta', 'rojo', 'oro'])).toBeNull();
    expect(resistorFromBands(['negro', 'violeta', 'rojo', 'oro'])).toBeNull();
    expect(resistorFromBands(['amarillo', 'violeta', 'rojo', 'naranja'])).toBeNull();
  });

  it('obtiene las bandas de un valor y vuelve al mismo valor', () => {
    expect(bandsForResistance(220, 4, 5)).toEqual(['rojo', 'rojo', 'marron', 'oro']);
    expect(bandsForResistance(4.7, 4, 10)).toEqual(['amarillo', 'violeta', 'oro', 'plata']);
    expect(bandsForResistance(4750, 5, 1)).toEqual(['amarillo', 'violeta', 'verde', 'marron', 'marron']);
    expect(bandsForResistance(4750, 4, 5)).toBeNull();
    for (const ohms of [1, 10, 47, 100, 1500, 68_000, 1e6, 8.2e6]) {
      const bands = bandsForResistance(ohms, 4, 5);
      expect(bands, String(ohms)).not.toBeNull();
      expect(resistorFromBands(bands ?? [])?.ohms).toBe(ohms);
    }
  });
});

describe('series normalizadas', () => {
  it('tienen 12, 24 y 96 valores crecientes', () => {
    expect(E_SERIES.E12).toHaveLength(12);
    expect(E_SERIES.E24).toHaveLength(24);
    expect(E_SERIES.E96).toHaveLength(96);
    for (const s of Object.values(E_SERIES)) expect([...s].sort((a, b) => a - b)).toEqual([...s]);
  });

  it('busca el valor comercial más cercano', () => {
    expect(nearestStandard(1234, 'E12')).toBe(1200);
    expect(nearestStandard(9600, 'E12')).toBe(10_000);
    expect(nearestStandard(4990, 'E96')).toBe(4990);
    expect(nearestStandard(5100, 'E24')).toBe(5100);
    expect(nearestStandard(0.0475, 'E24')).toBe(0.047);
  });
});

describe('divisor de tensión', () => {
  it('calcula la salida sin carga y con carga', () => {
    const d = voltageDivider(12, 10_000, 10_000);
    expect(d.vout).toBeCloseTo(6);
    expect(d.current).toBeCloseTo(0.6e-3);
    expect(d.rth).toBeCloseTo(5000);
    expect(voltageDivider(12, 10_000, 10_000, 10_000).vout).toBeCloseTo(4);
  });

  it('despeja R1 para una salida dada', () => {
    expect(dividerR1(5, 3.3, 20_000)).toBeCloseTo(10_303, 0);
    expect(dividerR1(5, 6, 1000)).toBeNaN();
  });
});

describe('555', () => {
  it('astable: frecuencia y ciclo de trabajo', () => {
    const a = astable555(1000, 10_000, 10e-6);
    expect(a.frequency).toBeCloseTo(1.44 / (21_000 * 10e-6), 0);
    expect(a.duty).toBeCloseTo(11 / 21, 3);
  });

  it('el diseño vuelve a la frecuencia y el ciclo pedidos', () => {
    const r = astable555Design(1000, 0.6, 100e-9);
    expect(r).not.toBeNull();
    const a = astable555(r?.r1 ?? 0, r?.r2 ?? 0, 100e-9);
    expect(a.frequency).toBeCloseTo(1000, 6);
    expect(a.duty).toBeCloseTo(0.6, 6);
    expect(astable555Design(1000, 0.4, 100e-9)).toBeNull();
  });

  it('monoestable: t ≈ 1,1 R C', () => {
    expect(monostable555(100_000, 10e-6)).toBeCloseTo(1.0986, 3);
  });
});

describe('filtros RC', () => {
  it('frecuencia de corte y -3 dB en ella', () => {
    const fc = rcCutoff(1000, 1e-6);
    expect(fc).toBeCloseTo(159.15, 1);
    expect(rcResistorFor(fc, 1e-6)).toBeCloseTo(1000);
    expect(rcResponse('low-pass', fc, fc).db).toBeCloseTo(-3.01, 2);
    expect(rcResponse('low-pass', fc, fc).phase).toBeCloseTo(-45);
    expect(rcResponse('high-pass', fc, fc).phase).toBeCloseTo(45);
    expect(rcResponse('low-pass', fc, fc * 10).db).toBeCloseTo(-20.04, 1);
    expect(rcResponse('high-pass', fc, fc / 10).db).toBeCloseTo(-20.04, 1);
  });
});

describe('circuito de una instalación', () => {
  const base = { watts: 1500, volts: 127, pf: 1, phases: '1', meters: 15, continuous: false } as const;

  it('elige protección y calibre con la caída de tensión', () => {
    const r = branchCircuit(base);
    expect(r).toMatchObject({ breaker: 15, gauge: { awg: '14' }, longRun: false });
    expect(r?.amps).toBeCloseTo(11.81, 2);
    expect(r?.drop).toBeCloseTo(3.61, 2);
  });

  it('la carga continua cuenta un 25 % más y la distancia pide un cable mayor', () => {
    expect(branchCircuit({ ...base, watts: 1800, continuous: true })).toMatchObject({ breaker: 20, gauge: { awg: '12' } });
    expect(branchCircuit({ ...base, meters: 40 })).toMatchObject({ breaker: 15, gauge: { awg: '10' }, longRun: true });
  });

  it('en trifásico la corriente se divide entre √3', () => {
    expect(branchCircuit({ ...base, watts: 10_000, volts: 220, pf: 0.8, phases: '3' })?.amps).toBeCloseTo(32.8, 1);
  });

  it('avisa si un dato no vale o la carga no cabe en las tablas', () => {
    for (const bad of [{ watts: 0 }, { volts: Number.NaN }, { pf: 1.2 }, { meters: -1 }, { watts: 1e6 }, { meters: 1e5 }]) expect(branchCircuit({ ...base, ...bad })).toBeNull();
  });
});
