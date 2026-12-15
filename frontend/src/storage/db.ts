import Dexie, { type EntityTable } from 'dexie';
import type { Project, ProjectKind } from '@elab/schema';

/**
 * Registro persistido de un proyecto. Se guarda el `Project` completo (el mismo objeto
 * que se exporta) más unas columnas indexadas para listar sin abrirlo.
 */
export interface StoredProject {
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly updatedAt: string;
  readonly componentCount: number;
  readonly project: Project;
}

export type ElabDatabase = Dexie & { projects: EntityTable<StoredProject, 'id'> };

export const DATABASE_NAME = 'electronics-lab';

/** Abre (o crea) la base de datos local. El esquema versionado de Dexie admite migraciones. */
export function openDatabase(name: string = DATABASE_NAME): ElabDatabase {
  const db = new Dexie(name) as ElabDatabase;
  db.version(1).stores({ projects: 'id, updatedAt, name' });
  return db;
}
