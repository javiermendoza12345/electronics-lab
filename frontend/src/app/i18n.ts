import en from './locales/en.json';

/**
 * Idioma de la interfaz. El español es el idioma de origen: los textos del código son la
 * clave y su traducción vive en `locales/<idioma>.json`. Un texto sin traducir se muestra en
 * español, así que añadir una pantalla nueva nunca la deja en blanco.
 *
 * Igual que el tema, es una preferencia de este navegador. Cambiarlo recarga la página: así
 * también se traducen los textos que se calculan una sola vez al cargar (menús, catálogo).
 */
export type Lang = 'es' | 'en';

export const LANGS: readonly Lang[] = ['es', 'en'];
const STORAGE_KEY = 'elab.lang';
const DICTIONARIES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = { es: {}, en };

/** Idioma guardado; si no hay ninguno (o no es válido), español. */
export const parseLang = (stored: string | null | undefined): Lang => (stored === 'en' ? 'en' : 'es');

function read(): Lang {
  try {
    return parseLang(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'es';
  }
}

export const lang: Lang = typeof window === 'undefined' ? 'es' : read();
let dictionary = DICTIONARIES[lang];

/** Solo para pruebas: cambia el diccionario sin recargar. */
export function useDictionaryForTests(next: Lang): void {
  dictionary = DICTIONARIES[next];
}

/**
 * Traduce un texto escrito en español. `{0}`, `{nombre}`… se sustituyen por `vars`, en el
 * orden que pida la traducción (el inglés puede colocarlos en otro sitio).
 */
export function t(es: string, vars?: Readonly<Record<string | number, string | number>>): string {
  const text = dictionary[es] ?? es;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Guarda el idioma y recarga para aplicarlo en toda la aplicación. */
export function setLang(next: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Sin almacenamiento no se puede recordar: se queda en el actual.
    return;
  }
  location.reload();
}

/** Marca el documento con el idioma (lectores de pantalla, corrector ortográfico). */
export function initLang(): void {
  document.documentElement.lang = lang;
}
