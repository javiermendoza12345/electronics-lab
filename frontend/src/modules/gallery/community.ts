import { ProjectFileV1, type Project } from '@elab/schema';
import { LIMITS, textField } from './collection';

/**
 * Circuitos de la comunidad: un archivo JSON por circuito en `community/`, revisado y
 * fusionado como cualquier otro cambio del repositorio (ver docs/galeria.md). Viajan con la
 * aplicación, así que la galería también funciona sin conexión.
 */
export interface CommunityCircuit {
  readonly id: string;
  readonly title: string;
  readonly author: string;
  readonly description: string;
  readonly tags: readonly string[];
  /** Fecha de alta (AAAA-MM-DD). */
  readonly addedAt: string;
  readonly project: Project;
}

const files = import.meta.glob<unknown>('./community/*.json', { eager: true, import: 'default' });

/** Lee una entrada; devuelve null si no cumple el formato (las pruebas avisan en CI). */
export function parseEntry(path: string, raw: unknown): CommunityCircuit | null {
  const id = /^([a-z0-9-]+)\.json$/.exec(path.slice(path.lastIndexOf('/') + 1))?.[1];
  if (!id || typeof raw !== 'object' || raw === null) return null;
  const d = raw as Record<string, unknown>;
  const file = ProjectFileV1.safeParse(d['project']);
  const title = textField(d['title'], LIMITS.title);
  const addedAt = textField(d['addedAt'], 10);
  if (!file.success || !title || !/^\d{4}-\d{2}-\d{2}$/.test(addedAt)) return null;
  const tags = Array.isArray(d['tags']) ? d['tags'].filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  return { id, title, author: textField(d['author'], LIMITS.author), description: textField(d['description'], LIMITS.description), tags, addedAt, project: file.data.project };
}

export const communityFiles = files;

/** De los más nuevos a los más antiguos. */
export const COMMUNITY: readonly CommunityCircuit[] = Object.entries(files)
  .flatMap(([path, raw]) => parseEntry(path, raw) ?? [])
  .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.title.localeCompare(b.title));

const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Todas las palabras de la búsqueda deben aparecer en el título, el autor, la descripción o las etiquetas. */
export function searchCircuits(list: readonly CommunityCircuit[], query: string, tag: string | null): CommunityCircuit[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return list.filter((c) => {
    if (tag !== null && !c.tags.includes(tag)) return false;
    const text = plain([c.title, c.author, c.description, ...c.tags].join(' '));
    return words.every((w) => text.includes(w));
  });
}
