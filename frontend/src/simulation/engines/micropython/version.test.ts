import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MICROPYTHON_PATH, MICROPYTHON_VERSION } from './protocol';

const dir = new URL(`../../../../public/${MICROPYTHON_PATH}`, import.meta.url);
const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

describe('archivos de MicroPython', () => {
  it('MICROPYTHON_VERSION y SHA256SUMS corresponden a los archivos publicados', () => {
    const sums = readFileSync(new URL('SHA256SUMS', dir));
    expect(sha256(sums).slice(0, 12)).toBe(MICROPYTHON_VERSION);
    for (const file of ['micropython.mjs', 'micropython.wasm.gzip']) {
      expect(sums.toString('utf8')).toContain(`${sha256(readFileSync(new URL(file, dir)))}  ${file}\n`);
    }
  });
});
