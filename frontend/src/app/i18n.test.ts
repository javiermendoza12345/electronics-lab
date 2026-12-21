import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CATEGORY_LABELS, createCatalog } from '@elab/catalog';
import { translateDefinition } from './catalog';
import { parseLang, t, useDictionaryForTests } from './i18n';
import en from './locales/en.json';

const SRC = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !name.includes('.test.') ? [path] : [];
  });
}

/** Primer argumento literal de cada llamada t('…') del código. */
function usedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const file of sources(SRC)) {
    for (const m of readFileSync(file, 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.add((m[1] ?? '').replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c)));
  }
  return keys;
}

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('idioma de la interfaz', () => {
  afterEach(() => useDictionaryForTests('es'));

  it('el español es el idioma por defecto y solo se acepta un valor conocido', () => {
    expect(parseLang(null)).toBe('es');
    expect(parseLang('fr')).toBe('es');
    expect(parseLang('en')).toBe('en');
  });

  it('traduce y sustituye los marcadores en el orden de cada idioma', () => {
    expect(t('Hay {0} errores', { 0: 3 })).toBe('Hay 3 errores');
    useDictionaryForTests('en');
    expect(t('Hay {0} errores', { 0: 3 })).toBe('There are 3 errors');
    expect(t('Texto que nadie tradujo')).toBe('Texto que nadie tradujo');
  });

  it('todos los textos marcados en el código tienen su traducción al inglés', () => {
    const dict: Record<string, string> = en;
    const missing = [...usedKeys()].filter((k) => !(k in dict));
    expect(missing).toEqual([]);
  });

  it('las piezas del catálogo están traducidas y conservan sus valores', () => {
    const dict: Record<string, string> = en;
    const missing = new Set<string>();
    const need = (s: string | undefined) => {
      // Valores sin palabras (0x27, 1…) se muestran igual en todos los idiomas.
      if (s !== undefined && /[A-Za-zÁ-úñ]{2,}/.test(s) && !(s in dict)) missing.add(s);
    };
    Object.values(CATEGORY_LABELS).forEach(need);
    for (const d of createCatalog().list()) {
      need(d.name);
      need(d.docs.description);
      for (const p of d.properties) {
        need(p.label);
        need(p.description);
        if (p.type === 'enum') p.options.forEach(need);
      }
    }
    expect([...missing]).toEqual([]);

    useDictionaryForTests('en');
    const resistor = createCatalog().get('passive.resistor');
    expect(resistor).toBeDefined();
    const tr = translateDefinition(resistor!);
    expect(tr.name).toBe('Resistor');
    expect(tr.typeId).toBe(resistor!.typeId);
    expect(tr.properties.map((p) => p.key)).toEqual(resistor!.properties.map((p) => p.key));
  });

  it('cada traducción conserva los mismos marcadores {n} que el original', () => {
    const wrong = Object.entries(en as Record<string, string>).filter(([es, tr]) => placeholders(es).join() !== placeholders(tr).join());
    expect(wrong).toEqual([]);
  });
});
