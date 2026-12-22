import Dexie, { type EntityTable } from 'dexie';
import type { LibraryPart, Project, ProjectKind } from '@elab/schema';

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

/** Progreso del alumno en un tutorial de la Academia. */
export interface TutorialProgress {
  readonly tutorialId: string;
  /** Copia del proyecto del tutorial que el alumno abrió en el simulador. */
  readonly projectId?: string;
  /** Ejercicios superados (por id). */
  readonly exercises: readonly string[];
  /** Mejor resultado de la evaluación. */
  readonly quiz?: { readonly correct: number; readonly total: number; readonly passed: boolean };
  /** Cuándo se completó (prácticas y retos: comprobación superada o marcada a mano). */
  readonly completedAt?: string;
  /** Examen: el proyecto tal como quedó al entregar o al acabarse el tiempo. */
  readonly frozen?: Project;
  readonly updatedAt: string;
}

/** Pieza de «Mi biblioteca»: piezas propias y bloques guardados en este navegador. */
export interface StoredPart {
  readonly typeId: string;
  readonly updatedAt: string;
  readonly part: LibraryPart;
}

/**
 * Versión anterior de un proyecto. `auto`: la guarda la aplicación sola; `named`: la guarda
 * la persona con un nombre y no caduca; `restore`: lo que había justo antes de volver a otra.
 */
export interface StoredVersion {
  readonly id: string;
  readonly projectId: string;
  /** Cuándo quedó el proyecto así. */
  readonly at: string;
  readonly kind: 'auto' | 'named' | 'restore';
  readonly label?: string;
  readonly project: Project;
}

/** Lo que esta instalación recuerda de sus copias de seguridad. No viaja en ellas. */
export interface BackupSettings {
  readonly id: 'settings';
  /** Distingue las copias de este equipo de las de otro que use la misma carpeta. */
  readonly device: string;
  /** Carpeta elegida en el navegador (en el escritorio la recuerda el lado Rust). */
  readonly folder?: FileSystemDirectoryHandle;
  /** Última copia en la carpeta y huella de lo que contenía. */
  readonly lastFolder?: { readonly at: string; readonly signature: string };
  /** Última copia guardada en un archivo suelto. */
  readonly lastFile?: string;
}

export type ElabDatabase = Dexie & {
  projects: EntityTable<StoredProject, 'id'>;
  academy: EntityTable<TutorialProgress, 'tutorialId'>;
  parts: EntityTable<StoredPart, 'typeId'>;
  versions: EntityTable<StoredVersion, 'id'>;
  backup: EntityTable<BackupSettings, 'id'>;
};

export const DATABASE_NAME = 'electronics-lab';

/** Abre (o crea) la base de datos local. El esquema versionado de Dexie admite migraciones. */
export function openDatabase(name: string = DATABASE_NAME): ElabDatabase {
  const db = new Dexie(name) as ElabDatabase;
  db.version(1).stores({ projects: 'id, updatedAt, name' });
  // Versión 2 (Fase 7): progreso de la Academia. Los proyectos no cambian.
  db.version(2).stores({ projects: 'id, updatedAt, name', academy: 'tutorialId' });
  // Versión 3: «Mi biblioteca» de piezas propias y bloques.
  db.version(3).stores({ projects: 'id, updatedAt, name', academy: 'tutorialId', parts: 'typeId' });
  // Versión 4: historial de versiones de cada proyecto. Solo se declara la tabla nueva.
  db.version(4).stores({ versions: 'id, projectId' });
  // Versión 5: carpeta y fecha de las copias de seguridad.
  db.version(5).stores({ backup: 'id' });
  return db;
}
