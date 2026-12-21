import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AVR_GCC_PATH, AVR_GCC_TOOLS, AVR_GCC_VERSION } from './protocol';

const dir = new URL(`../../../../public/${AVR_GCC_PATH}`, import.meta.url);

describe('archivos del compilador de Arduino', () => {
  it('AVR_GCC_VERSION corresponde a los archivos publicados', () => {
    const sums = readFileSync(new URL('SHA256SUMS', dir));
    expect(createHash('sha256').update(sums).digest('hex').slice(0, 12)).toBe(AVR_GCC_VERSION);
    const listed = sums.toString('utf8');
    for (const t of AVR_GCC_TOOLS) for (const f of [`${t}.mjs`, `${t}.wasm.gzip`]) expect(listed).toContain(`  ${f}\n`);
    for (const f of ['sysroot.tar.gzip', 'sysroot-attiny85.tar.gzip']) expect(listed).toContain(`  ${f}\n`);
  });
});
