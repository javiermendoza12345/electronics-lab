import { createCatalog } from '@elab/catalog';
import { describe, expect, it } from 'vitest';
import { bomCsv, bomTotal, buildBom } from './bom';
import { multivibrator } from './pcb.test';
import { SUPPLIERS } from './prices';

const catalog = createCatalog();
const lines = buildBom(multivibrator(), (t) => catalog.get(t));
const line = (ref: string) => lines.find((l) => l.refs.includes(ref));

describe('lista de materiales', () => {
  it('agrupa las piezas iguales y deja fuera la pila y las tierras', () => {
    expect(line('R1')?.refs).toEqual(['R1', 'R4']);
    expect(line('R2')?.refs).toEqual(['R2', 'R3']);
    expect(line('Q1')).toMatchObject({ refs: ['Q1', 'Q2'], value: '2N2222', price: { supplier: 'lcsc', usd: 0.0309 } });
    expect(line('V1')).toBeUndefined();
    expect(line('R1')?.query).toBe('1kohm resistor 1/4W through hole');
  });

  it('suma por cantidad y número de placas, y el precio del usuario manda', () => {
    const priced = lines.filter((l) => l.refs[0]?.startsWith('R'));
    expect(bomTotal(priced, {}, 1)).toEqual({ usd: 4 * 0.015, missing: 0 });
    const own = { [priced[0]!.key]: 1 };
    expect(bomTotal(priced, own, 10).usd).toBeCloseTo(20 + 2 * 0.015 * 10);
    expect(bomTotal([{ ...priced[0]!, price: undefined } as never], {}, 1)).toEqual({ usd: 0, missing: 1 });
  });

  it('el CSV cita las comas y no deja pasar fórmulas', () => {
    const csv = bomCsv([{ key: 'k', refs: ['R1'], name: '=HYPERLINK("x")', value: '1,5', footprint: 'f', query: 'q' }], {}, 2);
    expect(csv.split('\r\n')[1]).toBe(`R1,2,"'=HYPERLINK(""x"")","1,5",f,,,,,q`);
  });

  it('los enlaces a las tiendas escapan la búsqueda', () => {
    for (const s of Object.values(SUPPLIERS)) expect(new URL(s.search('LED 5mm & rojo')).search).toContain('LED%205mm%20%26%20rojo');
  });
});
