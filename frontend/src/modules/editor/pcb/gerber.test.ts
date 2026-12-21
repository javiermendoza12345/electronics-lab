import { describe, expect, it } from 'vitest';
import { safeName } from './gerber';
import { strokeText, strokeWidth } from './stroke-font';
import { crc32, zip } from './zip';

describe('Gerber y ZIP', () => {
  it('CRC-32 estándar', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('el ZIP lleva cabeceras locales, directorio central y fin de directorio', () => {
    const data = new TextEncoder().encode('hola');
    const z = zip([{ name: 'a.txt', data }]);
    const v = new DataView(z.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(v.getUint16(z.length - 22 + 10, true)).toBe(1);
    const cdOffset = v.getUint32(z.length - 22 + 16, true);
    expect(v.getUint32(cdOffset, true)).toBe(0x02014b50);
    expect(new TextDecoder().decode(z.slice(30 + 5, 30 + 5 + 4))).toBe('hola');
  });

  it('la letra de trazos escribe mayúsculas sin acentos y mide lo que dice', () => {
    expect(strokeText('r1', 0, 0, 6)).toEqual(strokeText('R1', 0, 0, 6));
    expect(strokeText('Á', 0, 0, 6)).toEqual(strokeText('A', 0, 0, 6));
    expect(strokeWidth('R1', 6)).toBe(10);
    const xs = strokeText('R1', 0, 0, 6, 'middle').flat().map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(-5);
    expect(Math.max(...xs)).toBeLessThanOrEqual(5);
  });

  it('nombres de archivo seguros', () => {
    expect(safeName('Radio de AM (versión 2)')).toBe('Radio_de_AM_version_2');
    expect(safeName('***')).toBe('placa');
  });
});
