/**
 * Migraciones del formato `elab.project`. Cada migración es una función pura que
 * transforma un documento de la versión N al de la versión N + 1. Se aplican en
 * cadena hasta la versión actual. Toda migración nueva debe venir con un fixture
 * de la versión anterior y su prueba.
 */

export type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

/** Clave: versión de origen. Hoy solo existe la v1, así que no hay migraciones. */
export const MIGRATIONS: ReadonlyMap<number, Migration> = new Map();

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

export function migrate(
  doc: Record<string, unknown>,
  fromVersion: number,
  toVersion: number,
  migrations: ReadonlyMap<number, Migration> = MIGRATIONS,
): Record<string, unknown> {
  let current = doc;
  for (let v = fromVersion; v < toVersion; v++) {
    const step = migrations.get(v);
    if (!step) throw new MigrationError(`Falta la migración de la versión ${v} a la ${v + 1}`);
    current = { ...step(current), formatVersion: v + 1 };
  }
  return current;
}
