import { emptyPlcProgram } from '@elab/plc';
import {
  Project as ProjectSchema,
  cloneWithNewIds,
  createProjectFile,
  importProjectFile,
  serializeProjectFile,
  type ImportIssue,
  type Project,
} from '@elab/schema';
import type { ElabDatabase, StoredProject } from './db';

export const APP_INFO = { name: 'Electronics Lab', version: '0.2.0' } as const;

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly kind: Project['kind'];
  readonly updatedAt: string;
  readonly componentCount: number;
}

export type LoadResult = { readonly ok: true; readonly project: Project } | { readonly ok: false; readonly message: string };

export type ImportOutcome =
  | { readonly ok: true; readonly project: Project; readonly warnings: readonly ImportIssue[]; readonly renamed: boolean }
  | { readonly ok: false; readonly errors: readonly ImportIssue[] };

export interface RepositoryOptions {
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Ids de pin de un tipo, o undefined si el tipo no existe en el catálogo. */
  readonly resolvePins?: (typeId: string) => readonly string[] | undefined;
}

/**
 * Repositorio de proyectos sobre IndexedDB. Todo lo que entra se valida con el esquema
 * Zod; un registro dañado se informa, nunca se abre a medias.
 */
export class ProjectRepository {
  readonly #db: ElabDatabase;
  readonly #now: () => Date;
  readonly #newId: () => string;
  readonly #resolvePins: RepositoryOptions['resolvePins'];

  constructor(db: ElabDatabase, options: RepositoryOptions = {}) {
    this.#db = db;
    this.#now = options.now ?? (() => new Date());
    this.#newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.#resolvePins = options.resolvePins;
  }

  async list(): Promise<ProjectSummary[]> {
    const rows = await this.#db.projects.orderBy('updatedAt').reverse().toArray();
    return rows.map(({ id, name, kind, updatedAt, componentCount }) => ({ id, name, kind, updatedAt, componentCount }));
  }

  /** Proyecto nuevo: un circuito, o un programa de PLC (Ladder vacío con el proceso de arranque-paro). */
  async create(name: string, kind: 'analog' | 'plc' = 'analog'): Promise<Project> {
    const now = this.#now().toISOString();
    const project: Project = {
      id: this.#newId(),
      name: cleanName(name),
      kind,
      circuit: { components: [], wires: [], junctions: [], labels: [] },
      ...(kind === 'plc' ? { plc: emptyPlcProgram() } : {}),
      simulation: { analysis: 'op' },
      createdAt: now,
      updatedAt: now,
    };
    await this.#put(project);
    return project;
  }

  async load(id: string): Promise<LoadResult> {
    const row = await this.#db.projects.get(id);
    if (!row) return { ok: false, message: 'El proyecto no existe o fue eliminado.' };
    const parsed = ProjectSchema.safeParse(row.project);
    if (!parsed.success) {
      return { ok: false, message: `El proyecto guardado está dañado: ${parsed.error.issues[0]?.message ?? 'formato inválido'}.` };
    }
    return { ok: true, project: parsed.data };
  }

  /** Guarda el proyecto actualizando `updatedAt`. Devuelve el proyecto guardado. */
  async save(project: Project): Promise<Project> {
    const saved: Project = { ...project, updatedAt: this.#now().toISOString() };
    await this.#put(saved);
    return saved;
  }

  async rename(id: string, name: string): Promise<void> {
    const loaded = await this.load(id);
    if (!loaded.ok) throw new Error(loaded.message);
    await this.save({ ...loaded.project, name: cleanName(name) });
  }

  /**
   * Proyecto nuevo a partir de una plantilla (los tutoriales): conserva los ids de los
   * componentes, que las comprobaciones de los ejercicios usan, y estrena id y fechas.
   */
  async createFrom(template: Project, name: string = template.name): Promise<Project> {
    const now = this.#now().toISOString();
    const project: Project = { ...structuredClone(template), id: this.#newId(), name: cleanName(name), createdAt: now, updatedAt: now };
    await this.#put(project);
    return project;
  }

  async duplicate(id: string): Promise<Project> {
    const loaded = await this.load(id);
    if (!loaded.ok) throw new Error(loaded.message);
    const now = this.#now().toISOString();
    const copy: Project = {
      ...cloneWithNewIds(loaded.project, this.#newId),
      name: cleanName(`${loaded.project.name} (copia)`),
      createdAt: now,
      updatedAt: now,
    };
    await this.#put(copy);
    return copy;
  }

  async remove(id: string): Promise<void> {
    await this.#db.projects.delete(id);
  }

  /** Texto `.elab.json` con huella SHA-256. */
  async exportText(project: Project): Promise<string> {
    return serializeProjectFile(await createProjectFile(project, APP_INFO, this.#now()));
  }

  /**
   * Importa un archivo. Si ya existe un proyecto con el mismo id, se importa como copia
   * con ids nuevos para no sobrescribir nada sin preguntar.
   */
  async importText(text: string): Promise<ImportOutcome> {
    const first = await importProjectFile(text, this.#importOptions(false));
    if (!first.ok) return first;
    const exists = (await this.#db.projects.get(first.file.project.id)) !== undefined;
    let project = first.file.project;
    if (exists) {
      const copy = await importProjectFile(text, this.#importOptions(true));
      if (!copy.ok) return copy;
      project = copy.file.project;
    }
    await this.#put(project);
    return { ok: true, project, warnings: first.warnings, renamed: exists };
  }

  #importOptions(asCopy: boolean) {
    return {
      asCopy,
      newId: this.#newId,
      ...(this.#resolvePins ? { resolvePins: this.#resolvePins } : {}),
    };
  }

  async #put(project: Project): Promise<void> {
    const checked = ProjectSchema.parse(project);
    const row: StoredProject = {
      id: checked.id,
      name: checked.name,
      kind: checked.kind,
      updatedAt: checked.updatedAt,
      componentCount: checked.circuit.components.length,
      project: checked,
    };
    await this.#db.projects.put(row);
  }
}

function cleanName(name: string): string {
  const trimmed = name.trim().slice(0, 200);
  return trimmed === '' ? 'Proyecto sin nombre' : trimmed;
}

/** Nombre de archivo seguro para la descarga. */
export function exportFileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60);
  return `${slug || 'proyecto'}.elab.json`;
}
