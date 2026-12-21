import type { Project } from '@elab/schema';

const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

/** JSON con las claves ordenadas: el mismo contenido da siempre el mismo texto. */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(byKey));
  });
}

/**
 * Huella del contenido de un proyecto sin el nombre ni la fecha: dos versiones con la misma
 * huella solo se diferencian en el nombre.
 */
export function contentKey(project: Project): string {
  const rest: Partial<Project> = { ...project };
  delete rest.name;
  delete rest.updatedAt;
  return stableJson(rest);
}
