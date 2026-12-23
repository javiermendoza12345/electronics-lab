import { createCatalog, partDefinition } from '@elab/catalog';
import { buildNetlist, pinKey } from '@elab/netlist';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { zip } from '../pcb/zip';
import { DIVIDER, junction, label, sheet, subsheet, symbol, wire } from './fixtures';
import { importKicad, kicadErrorText, type KicadImport } from './import';
import { matchPart, parseValue } from './mapping';
import { openKicad } from './open';
import { parseSexpr, q, SexprError, writeSexpr } from './sexpr';
import { unzip, ZipError } from './unzip';

const catalog = createCatalog();
const resolve = (typeId: string) => catalog.get(typeId);
const read = (...files: readonly [string, string][]) => importKicad(new Map(files), resolve);

/** Red de cada patilla de KiCad («R1.2»). */
function netOf({ circuit, library, origins }: KicadImport): Map<string, string | undefined> {
  const own = new Map(library.map((p) => [p.typeId, partDefinition(p)]));
  const netlist = buildNetlist(circuit, { resolve: (id) => own.get(id) ?? resolve(id) });
  return new Map([...origins].map(([pin, name]) => [name, netlist.netOfPin.get(pin as ReturnType<typeof pinKey>)]));
}

describe('importar esquemas de KiCad', () => {
  it('lee piezas, valores, conexiones y etiquetas', () => {
    const result = read(['divisor.kicad_sch', DIVIDER]);
    expect(result.name).toBe('Divisor de KiCad');
    const props = Object.fromEntries(result.circuit.components.map((c) => [c.ref, [c.typeId, c.props]]));
    expect(props['R1']).toMatchObject(['passive.resistor', { resistance: 1000 }]);
    expect(props['R2']).toMatchObject(['passive.resistor', { resistance: 2000 }]);
    expect(props['BT1']).toMatchObject(['power.dc-voltage', { voltage: 9 }]);
    const net = netOf(result);
    expect(net.get('R1.2')).toBe('SALIDA');
    expect([net.get('R2.1'), net.get('J1.1')]).toEqual(['SALIDA', 'SALIDA']);
    expect(net.get('BT1.1')).toBe(net.get('R1.1'));
    expect(new Set([net.get('BT1.2'), net.get('R2.2'), net.get('J1.2')]).size).toBe(1);
  });

  it('una pieza desconocida conserva su dibujo y sus pines, y se avisa', () => {
    const { library, warnings } = read(['divisor.kicad_sch', DIVIDER]);
    expect(library).toHaveLength(1);
    expect(library[0]?.pins.map((p) => p.label)).toEqual(['Pin_1', 'Pin_2']);
    expect(library[0]?.symbol.shapes.some((s) => s.type === 'rect')).toBe(true);
    expect(warnings.join(' ')).toContain('Conn_01x02 (J1)');
  });

  it('un cruce sin punto no une y un punto sí', () => {
    const parts = [symbol('Device:R', 'R1', '1k', [50.8, 46.99]), symbol('Device:R', 'R2', '1k', [50.8, 62.23]), symbol('Device:R', 'R3', '1k', [40.64, 54.61], 90), symbol('Device:R', 'R4', '1k', [60.96, 54.61], 90)];
    const lines = [wire([50.8, 50.8], [50.8, 58.42]), wire([44.45, 54.61], [57.15, 54.61])];
    const apart = netOf(read(['a.kicad_sch', sheet('', ...parts, ...lines)]));
    expect(apart.get('R1.2')).toBe(apart.get('R2.1'));
    expect(apart.get('R3.2')).toBe(apart.get('R4.1'));
    expect(apart.get('R1.2')).not.toBe(apart.get('R3.2'));
    const joined = netOf(read(['a.kicad_sch', sheet('', ...parts, ...lines, junction([50.8, 54.61]))]));
    expect(joined.get('R1.2')).toBe(joined.get('R3.2'));
  });

  it('une las hojas por sus pines y las etiquetas globales, y separa las locales', () => {
    const root = sheet(
      'Raíz',
      symbol('Device:R', 'R1', '1k', [50.8, 50.8]),
      label('label', 'X', [50.8, 54.61]),
      wire([50.8, 46.99], [60.96, 46.99]),
      subsheet('Hija', 'hija.kicad_sch', [60.96, 40.64], [['ENTRADA', [60.96, 46.99]]]),
      symbol('Device:R', 'R2', '1k', [101.6, 50.8]),
      label('global_label', 'BUS', [101.6, 46.99]),
    );
    const child = sheet('Hija', symbol('Device:R', 'R3', '1k', [50.8, 50.8]), label('hierarchical_label', 'ENTRADA', [50.8, 46.99]), label('label', 'X', [50.8, 54.61]), symbol('Device:R', 'R4', '1k', [101.6, 50.8]), label('global_label', 'BUS', [101.6, 46.99]));
    const net = netOf(read(['hija.kicad_sch', child], ['raiz.kicad_sch', root]));
    expect(net.get('R1.1')).toBe(net.get('R3.1'));
    expect(net.get('R2.1')).toBe(net.get('R4.1'));
    expect(net.get('R1.2')).not.toBe(net.get('R3.2'));
    expect(read(['raiz.kicad_sch', root]).warnings.join(' ')).toContain('hija.kicad_sch');
  });

  it('una etiqueta local se une al símbolo de alimentación de su misma hoja', () => {
    const net = netOf(read(['a.kicad_sch', sheet('', symbol('Device:R', 'R1', '1k', [50.8, 50.8]), symbol('Device:R', 'R2', '1k', [76.2, 50.8]), symbol('power:+5V', '#PWR1', '+5V', [50.8, 46.99]), label('label', '+5V', [76.2, 46.99]))]));
    expect(net.get('R1.1')).toBe(net.get('R2.1'));
  });

  it('explica lo que no puede leer', () => {
    const why = (text: string): string => {
      try {
        read(['a.kicad_sch', text]);
        return '';
      } catch (e) {
        return kicadErrorText(e);
      }
    };
    expect(why('(kicad_pcb (version 20221018))')).toContain('contiene una placa');
    expect(why('EESchema Schematic File Version 4')).toContain('dañado');
    expect(why('(otra_cosa)')).toContain('KiCad 6 o posterior');
    expect(why(DIVIDER.slice(0, -40))).toContain('cortado');
    expect(why(sheet(''))).toContain('vacío');
  });
});

describe('abrir los archivos elegidos', () => {
  const enc = new TextEncoder();
  const file = (name: string, data: string | Uint8Array<ArrayBuffer>) => new File([data], name);

  it('abre un ZIP con carpeta y da un proyecto válido', async () => {
    const outcome = await openKicad([file('p.zip', zip([{ name: 'p/divisor.kicad_sch', data: enc.encode(DIVIDER) }, { name: 'p/divisor.kicad_pro', data: enc.encode('{}') }]))], resolve);
    expect(outcome).toMatchObject({ ok: true, project: { name: 'Divisor de KiCad' } });
  });

  it('dice qué falla: placa sola, KiCad 5, ZIP roto o sin esquema', async () => {
    const message = async (f: File) => {
      const r = await openKicad([f], resolve);
      return r.ok ? '' : r.message;
    };
    expect(await message(file('a.kicad_pcb', '(kicad_pcb)'))).toContain('está vacía');
    expect(await message(file('a.sch', 'EESchema'))).toContain('KiCad 5');
    expect(await message(file('a.zip', zip([{ name: 'a.txt', data: enc.encode('x') }])))).toContain('ningún esquema');
    expect(await message(file('a.zip', zip([{ name: 'a.kicad_sch', data: enc.encode(DIVIDER) }]).slice(0, 900)))).toContain('ZIP');
  });

  it('descomprime deflate y corta lo que pasa del límite', async () => {
    const text = enc.encode('hola '.repeat(5000));
    const packed = new Uint8Array(deflateRawSync(text));
    const data = zip([{ name: 'a.kicad_sch', data: packed }]);
    // Se cambia el método a «deflate» en las dos cabeceras.
    const view = new DataView(data.buffer);
    view.setUint16(8, 8, true);
    view.setUint16(30 + 'a.kicad_sch'.length + packed.length + 10, 8, true);
    expect((await unzip(data, () => true, 1e6)).get('a.kicad_sch')).toEqual(text);
    await expect(unzip(data, () => true, 1000)).rejects.toEqual(new ZipError('TOO_BIG'));
  });
});

describe('equivalencias de KiCad', () => {
  it('entiende los valores que se escriben en los esquemas', () => {
    const values = { '4k7': 4700, '4R7': 4.7, '0R': 0, '100nF': 1e-7, '10uF/25V': 1e-5, '1M': 1e6, '2,2k': 2200, '330 Ω': 330, DNP: null };
    for (const [text, value] of Object.entries(values)) {
      const got = parseValue(text);
      if (value === null) expect(got, text).toBeNull();
      else expect(got, text).toBeCloseTo(value, 12);
    }
  });

  it('un transistor va por el nombre de sus pines, no por su número', () => {
    const pins = ['E', 'B', 'C'].map((name, i) => ({ number: `${i + 1}`, name, type: 'passive' }));
    const match = matchPart({ symbol: '2N3904', library: 'Transistor_BJT', value: '2N3904', description: '0.2A Ic, 40V Vce, Small Signal NPN Transistor, TO-92', pins, fields: {} }, resolve);
    expect(match?.typeId).toBe('semiconductor.npn');
    expect([...(match?.pins ?? [])]).toEqual([['1', 'E'], ['2', 'B'], ['3', 'C']]);
  });

  it('tiristores, triacs y optoacopladores se reconocen por sus pines', () => {
    const part = (library: string, symbol: string, names: readonly string[]) =>
      matchPart({ symbol, library, value: symbol, description: '', pins: names.map((name, i) => ({ number: `${i + 1}`, name, type: 'passive' })), fields: {} }, resolve);
    const triac = part('Triac_Thyristor', 'BTA16-600B', ['A1', 'A2', 'G']);
    expect(triac?.typeId).toBe('semiconductor.triac');
    expect(triac?.props['model']).toBe('BTA16');
    expect([...(triac?.pins ?? [])]).toEqual([['1', 'MT1'], ['2', 'MT2'], ['3', 'G']]);
    expect(part('Device', 'Q_SCR_KAG', ['K', 'A', 'G'])?.typeId).toBe('semiconductor.thyristor');
    expect([...(part('Isolator', 'PC817', ['~', '~', '~', '~'])?.pins ?? [])]).toEqual([['1', 'A'], ['2', 'K'], ['3', 'E'], ['4', 'C']]);
    const opto = part('Relay_SolidState', 'MOC3041M', ['~', '~', 'NC', '~', 'NC', '~']);
    expect(opto?.props['model']).toBe('MOC3041 (cruce por cero)');
    expect([...(opto?.pins ?? [])]).toEqual([['1', 'A'], ['2', 'K'], ['4', 'T1'], ['6', 'T2']]);
  });

  it('lo que no conoce no se fuerza a otra pieza', () => {
    expect(matchPart({ symbol: 'STM32F103C8Tx', library: 'MCU_ST_STM32F1', value: 'STM32F103C8Tx', description: '', pins: [], fields: {} }, resolve)).toBeNull();
  });
});

describe('expresiones S', () => {
  it('lo escrito se lee igual, con comillas, saltos y tildes', () => {
    const text = 'Ω "uno"\\dos\ntres';
    expect(parseSexpr(writeSexpr(['a', ['b', q(text)], '1.5']))).toEqual(['a', ['b', text], '1.5']);
  });

  it('un archivo roto da un error claro y no se cuelga', () => {
    expect(() => parseSexpr('(a (b)')).toThrow(SexprError);
    expect(() => parseSexpr('(a "b')).toThrow(SexprError);
    expect(() => parseSexpr('('.repeat(100_000))).toThrow(SexprError);
  });
});
