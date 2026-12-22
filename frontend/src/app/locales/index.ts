import base from './en.json';

/**
 * Diccionario español → inglés de la interfaz: `en.json` más un archivo por mejora en `en/`.
 * Los textos nuevos van siempre en un archivo propio (`en/<tema>.json`), para que dos PR no
 * cambien las mismas líneas. Si dos archivos traducen el mismo texto, vale el último por nombre.
 */
const files = import.meta.glob<Readonly<Record<string, string>>>('./en/*.json', { eager: true, import: 'default' });

export const en: Readonly<Record<string, string>> = Object.assign({}, base, ...Object.values(files));
