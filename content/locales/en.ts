import base from './en.json';

/**
 * Diccionario español → inglés de tutoriales, prácticas y retos: `en.json` más un archivo por
 * mejora en `en/`. Los textos nuevos van siempre en un archivo propio (`en/<tema>.json`), para
 * que dos PR no cambien las mismas líneas.
 */
const files = import.meta.glob<Readonly<Record<string, string>>>('./en/*.json', { eager: true, import: 'default' });

export const en: Readonly<Record<string, string>> = Object.assign({}, base, ...Object.values(files));
