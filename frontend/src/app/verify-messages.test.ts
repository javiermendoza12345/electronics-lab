import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VERIFY_EN } from '@elab/academy';

const source = readFileSync(join(__dirname, '../../../packages/academy/src/verify.ts'), 'utf8');

describe('textos del corrector', () => {
  it('cada texto de la corrección tiene su traducción al inglés', () => {
    const calls = [...source.matchAll(/\bsay\(([^\n]*)/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((q) => q[1] ?? ''));
    const names = [...source.matchAll(/name: '([^']+)'/g)].map((m) => m[1] ?? '');
    const verbs = [...(/ACTUATOR_VERB[^{]*\{([^}]*)\}/.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
    // Las unidades y los niveles ('s', 'A', 'high'…) no son textos: los textos llevan un espacio.
    const texts = [...calls.filter((s) => s.includes(' ')), ...names, ...verbs];
    expect(texts.length).toBeGreaterThan(50);
    expect(texts.filter((s) => !(s in VERIFY_EN))).toEqual([]);
  });

  it('las traducciones conservan los marcadores', () => {
    const marks = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
    expect(Object.entries(VERIFY_EN).filter(([es, en]) => marks(es) !== marks(en))).toEqual([]);
  });
});
