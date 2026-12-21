import { describe, expect, it } from 'vitest';
import { UA741_LIB } from './fixtures/ua741.js';
import { cleanModelLine, convertPoly, parseSpiceLibrary, parseSpiceNumber } from './spice-import.js';

const lib = UA741_LIB;

describe('importar bibliotecas SPICE de fabricante', () => {
  const { models, warnings } = parseSpiceLibrary(lib);
  const byName = (n: string) => models.find((m) => m.name === n);

  it('encuentra los subcircuitos y los modelos de diodo y transistor', () => {
    expect(models.map((m) => `${m.name}:${m.kind}`)).toEqual(['uA741:subckt', 'RPARAM:subckt', '1N4148:D', '2N3904:NPN']);
    expect(byName('uA741')?.ports).toEqual(['1', '2', '3', '4', '5']);
    expect(byName('uA741')?.description).toMatch(/uA741 operational amplifier/);
    expect(byName('2N3904')?.ports).toEqual(['C', 'B', 'E']);
  });

  it('lee los parámetros del subcircuito', () => {
    expect(byName('RPARAM')?.params).toEqual([{ key: 'R', default: 1000 }]);
  });

  it('quita los parámetros informativos de PSpice y lo avisa', () => {
    const diode = byName('1N4148');
    expect(diode?.text).toContain('.model 1N4148 D(Is=2.52n Rs=.568 N=1.752 Cjo=4p M=.4 tt=20n)');
    expect(diode?.warnings.join(' ')).toMatch(/Iave, Vpk, mfg, type/);
    expect(byName('2N3904')?.text).not.toMatch(/Vceo|mfg/);
    expect(byName('2N3904')?.text).toContain('Rb=10');
  });

  it('avisa de las directivas que no pueden ir en una pieza', () => {
    expect(warnings.join(' ')).toMatch(/\.lib/);
  });

  it('los modelos internos del subcircuito van dentro de él', () => {
    const text = byName('uA741')?.text ?? '';
    expect(text.startsWith('.subckt uA741 1 2 3 4 5')).toBe(true);
    expect(text).toContain('.model qx NPN(Is=800.0E-18 Bf=93.75)');
    expect(text.trim().endsWith('.ends uA741')).toBe(true);
  });

  it('incluye las dependencias de nivel superior que usa un subcircuito', () => {
    const { models: ms } = parseSpiceLibrary(['.subckt AMP a b', 'X1 a b INNER', 'D1 a b DFAST', '.ends', '.subckt INNER x y', 'R1 x y 1k', '.ends', '.model DFAST D(Is=1n)'].join('\n'));
    const amp = ms.find((m) => m.name === 'AMP');
    expect(amp?.text).toContain('.subckt INNER x y');
    expect(amp?.text).toContain('.model DFAST D(Is=1n)');
  });

  it('convierte las fuentes POLY en fuentes B con el polinomio de SPICE2', () => {
    expect(convertPoly('E1 a b POLY(2) (1,0) (2,0) 0 1 1 0.5')).toBe('BE1 a b V=1*v(1)+1*v(2)+0.5*v(1)*v(1)');
    expect(convertPoly('G2 a 0 poly(1) 3 4 1m -2')).toBe('BG2 a 0 I=0.001-2*v(3,4)');
    expect(convertPoly('F1 a b POLY(2) VA VB 0 2 3')).toBe('BF1 a b I=2*i(VA)+3*i(VB)');
    expect(convertPoly('E3 a b c d 10')).toBeNull();
    const ua741 = byName('uA741')?.text ?? '';
    expect(ua741).not.toMatch(/poly/i);
    expect(byName('uA741')?.warnings.join(' ')).toMatch(/POLY/);
  });

  it('números SPICE y limpieza de modelos', () => {
    expect(parseSpiceNumber('4.7k')).toBe(4700);
    expect(parseSpiceNumber('1meg')).toBe(1e6);
    expect(parseSpiceNumber('10uF')).toBeCloseTo(1e-5);
    expect(cleanModelLine('.model X D Is=1n Rs = 2 mfg=ACME').text).toBe('.model X D(Is=1n Rs=2)');
  });
});
