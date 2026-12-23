import type { ReportAuthor } from './report';

const STORAGE_KEY = 'elab.report.author';
const EMPTY: ReportAuthor = { name: '', course: '', teacher: '' };

/** Datos de quien firma, para no escribirlos en cada informe. Solo están en este navegador. */
export function loadAuthor(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): ReportAuthor {
  try {
    const data: unknown = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '{}');
    if (typeof data !== 'object' || data === null) return EMPTY;
    const text = (key: keyof ReportAuthor): string => {
      const v = (data as Partial<Record<keyof ReportAuthor, unknown>>)[key];
      return typeof v === 'string' ? v.slice(0, 200) : '';
    };
    return { name: text('name'), course: text('course'), teacher: text('teacher') };
  } catch {
    return EMPTY;
  }
}

export function saveAuthor(author: ReportAuthor, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(author));
  } catch {
    // Sin almacenamiento, los datos duran lo que la ventana.
  }
}
