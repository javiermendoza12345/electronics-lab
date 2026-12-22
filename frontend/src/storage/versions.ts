import { Project as ProjectSchema, type Project } from '@elab/schema';
import { contentKey } from './content-key';
import type { ElabDatabase, StoredVersion } from './db';

export type ProjectVersion = StoredVersion;

/** Tiempo mínimo entre dos versiones automáticas seguidas mientras se edita. */
export const AUTO_INTERVAL_MS = 5 * 60_000;
/** Versiones que no son «con nombre» que se conservan por proyecto; las más antiguas se borran. */
export const MAX_AUTO = 40;

const isEmpty = (p: Project): boolean => p.kind !== 'plc' && p.circuit.components.length === 0;

const byAge = (a: StoredVersion, b: StoredVersion): number => Date.parse(a.at) - Date.parse(b.at);

/** Añade versiones de un proyecto a las que ya tiene y borra las automáticas que sobran. */
export async function addVersions(db: ElabDatabase, added: readonly StoredVersion[], existing: readonly StoredVersion[]): Promise<void> {
  await db.versions.bulkPut(added);
  const expiring = [...existing, ...added].filter((v) => v.kind !== 'named').sort(byAge);
  const excess = expiring.slice(0, Math.max(0, expiring.length - MAX_AUTO)).map((v) => v.id);
  if (excess.length > 0) await db.versions.bulkDelete(excess);
}

/**
 * Se llama dentro de la transacción que guarda un proyecto, con lo que había guardado
 * (`previous`) y lo que lo va a sustituir. Conserva lo anterior si llevaba un rato sin
 * tocarse (el final de otra sesión de trabajo) o si la última versión ya queda lejos.
 */
export async function keepBeforeOverwrite(db: ElabDatabase, previous: Project, next: Project, options: { readonly id: string; readonly now: string; readonly always: boolean }): Promise<void> {
  if (isEmpty(previous)) return;
  const existing = (await db.versions.where('projectId').equals(previous.id).toArray()).sort(byAge);
  const last = existing.at(-1);
  const at = Date.parse(previous.updatedAt);
  const rested = Date.parse(options.now) - at >= AUTO_INTERVAL_MS;
  const spaced = last === undefined || at - Date.parse(last.at) >= AUTO_INTERVAL_MS;
  if (!options.always && !rested && !spaced) return;
  const key = contentKey(previous);
  if (key === contentKey(next) || (last && contentKey(last.project) === key)) return;
  await addVersions(db, [{ id: options.id, projectId: previous.id, at: previous.updatedAt, kind: 'auto', project: previous }], existing);
}

/** Historial de versiones: listar, guardar una con nombre, renombrar y borrar. */
export class VersionRepository {
  readonly #db: ElabDatabase;
  readonly #now: () => Date;
  readonly #newId: () => string;

  constructor(db: ElabDatabase, options: { readonly now?: () => Date; readonly newId?: () => string } = {}) {
    this.#db = db;
    this.#now = options.now ?? (() => new Date());
    this.#newId = options.newId ?? (() => globalThis.crypto.randomUUID());
  }

  /** De la más reciente a la más antigua. Una versión dañada no se muestra. */
  async list(projectId: string): Promise<ProjectVersion[]> {
    const rows = await this.#db.versions.where('projectId').equals(projectId).toArray();
    return rows
      .flatMap((row) => {
        const parsed = ProjectSchema.safeParse(row.project);
        return parsed.success ? [{ ...row, project: parsed.data }] : [];
      })
      .sort((a, b) => byAge(b, a));
  }

  /** Guarda el estado actual del proyecto como una versión. */
  async capture(project: Project, kind: 'named' | 'restore', label?: string): Promise<ProjectVersion> {
    const text = label?.trim().slice(0, 100);
    const version: StoredVersion = {
      id: this.#newId(),
      projectId: project.id,
      at: this.#now().toISOString(),
      kind,
      ...(text ? { label: text } : {}),
      project: ProjectSchema.parse(project),
    };
    await this.#db.transaction('rw', this.#db.versions, async () => {
      await addVersions(this.#db, [version], await this.#db.versions.where('projectId').equals(project.id).toArray());
    });
    return version;
  }

  async remove(id: string): Promise<void> {
    await this.#db.versions.delete(id);
  }
}
