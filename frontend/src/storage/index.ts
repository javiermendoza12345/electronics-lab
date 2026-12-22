import { LibraryPart as LibraryPartSchema, type LibraryPart } from '@elab/schema';
import { resolvePins } from '../app/catalog';
import { AcademyRepository } from './academy';
import { BackupRepository } from './backup';
import { openDatabase, type ElabDatabase } from './db';
import { ProjectEvents } from './events';
import { ProjectRepository } from './projects';
import { VersionRepository } from './versions';

export type { TutorialProgress } from './academy';

export { exportFileName, type ProjectSummary, type SaveOutcome } from './projects';
export type { ProjectChange } from './events';
export type { ProjectRepository } from './projects';
export type { ProjectVersion } from './versions';
export { readBackup, type Backup, type BackupItem, type BackupRepository } from './backup';

let db: ElabDatabase | null = null;
let instance: ProjectRepository | null = null;
let versionsInstance: VersionRepository | null = null;
let academyInstance: AcademyRepository | null = null;
let backupsInstance: BackupRepository | null = null;
let events: ProjectEvents | null = null;

const database = (): ElabDatabase => (db ??= openDatabase());

/** Avisos de cambios en los proyectos (esta pestaña y las demás del navegador). */
export function projectEvents(): ProjectEvents {
  events ??= new ProjectEvents();
  return events;
}

/** Repositorio de la aplicación sobre la base de datos IndexedDB del navegador. */
export function projects(): ProjectRepository {
  instance ??= new ProjectRepository(database(), { resolvePins, onChange: (change) => projectEvents().emit(change) });
  return instance;
}

/** Historial de versiones de los proyectos de este navegador. */
export function versions(): VersionRepository {
  versionsInstance ??= new VersionRepository(database());
  return versionsInstance;
}

/** «Mi biblioteca»: piezas propias guardadas en este navegador. */
export const myParts = {
  async list(): Promise<LibraryPart[]> {
    const rows = await database().parts.toArray();
    const valid: LibraryPart[] = [];
    for (const row of rows) {
      const parsed = LibraryPartSchema.safeParse(row.part);
      if (parsed.success) valid.push(parsed.data);
    }
    return valid;
  },
  async save(part: LibraryPart): Promise<void> {
    await database().parts.put({ typeId: part.typeId, updatedAt: new Date().toISOString(), part: LibraryPartSchema.parse(part) });
  },
  async remove(typeId: string): Promise<void> {
    await database().parts.delete(typeId);
  },
  async has(typeId: string): Promise<boolean> {
    return (await database().parts.get(typeId)) !== undefined;
  },
};

/** Progreso de la Academia en el mismo almacenamiento local. */
export function academy(): AcademyRepository {
  academyInstance ??= new AcademyRepository(database(), projects());
  return academyInstance;
}

/** Copias de seguridad de todo lo guardado en este navegador. */
export function backups(): BackupRepository {
  backupsInstance ??= new BackupRepository(database(), { onChange: (change) => projectEvents().emit(change) });
  return backupsInstance;
}

/** Pide al navegador que no borre los datos locales por falta de espacio. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

/** Descarga un texto como archivo sin pasar por ningún servidor. */
export function downloadText(fileName: string, text: string, type = 'application/json'): void {
  downloadBlob(fileName, new Blob([text], { type }));
}

export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
