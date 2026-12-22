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
import { APP_VERSION } from '../app/releases';
import type { ElabDatabase, StoredProject } from './db';
import type { ProjectChange } from './events';
import { keepBeforeOverwrite } from './versions';

export const APP_INFO = { name: 'Electronics Lab', version: APP_VERSION } as const;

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

/**
 * Resultado de un guardado con control de versiones: `changed` si alguien (otra pestaña u
 * otra ventana) guardó el proyecto después de abrirlo aquí, `missing` si lo eliminó.
 */
export type SaveOutcome = { readonly ok: true; readonly project: Project } | { readonly ok: false; readonly reason: 'changed' | 'missing' };

export interface SaveOptions {
  /** `updatedAt` de la versión sobre la que se editó; si en el almacén hay otra, no se guarda. */
  readonly base: string;
  /** Quién guarda (se repite en el aviso de cambio para que no reaccione a lo suyo). */
  readonly origin?: string;
  /** Guarda aunque haya otra versión o el proyecto se haya eliminado. */
  readonly force?: boolean;
}

export interface RepositoryOptions {
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Ids de pin de un tipo, o undefined si el tipo no existe en el catálogo. */
  readonly resolvePins?: (typeId: string) => readonly string[] | undefined;
  /** Se llama tras cada escritura o borrado (ver storage/events.ts). */
  readonly onChange?: (change: ProjectChange) => void;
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
  readonly #onChange: RepositoryOptions['onChange'];

  constructor(db: ElabDatabase, options: RepositoryOptions = {}) {
    this.#db = db;
    this.#now = options.now ?? (() => new Date());
    this.#newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.#resolvePins = options.resolvePins;
    this.#onChange = options.onChange;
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

  /**
   * Guarda solo si nadie más lo cambió desde `base` (bloqueo optimista dentro de una
   * transacción de IndexedDB). Así dos pestañas con el mismo proyecto no se pisan.
   */
  async saveChecked(project: Project, options: SaveOptions): Promise<SaveOutcome> {
    const outcome = await this.#db.transaction('rw', this.#db.projects, this.#db.versions, async (): Promise<SaveOutcome> => {
      const row = await this.#db.projects.get(project.id);
      if (!options.force) {
        if (!row) return { ok: false, reason: 'missing' };
        if (row.updatedAt !== options.base) return { ok: false, reason: 'changed' };
      }
      // La fecha nueva siempre es posterior a la guardada, aunque el reloj vaya justo.
      let updatedAt = this.#now().toISOString();
      if (row && updatedAt <= row.updatedAt) updatedAt = new Date(Date.parse(row.updatedAt) + 1).toISOString();
      const saved: Project = { ...project, updatedAt };
      const checked = ProjectSchema.parse(saved);
      if (row) {
        // Al forzar se pisa la versión de otra pestaña: esa siempre queda en el historial.
        const always = options.force === true && row.updatedAt !== options.base;
        await keepBeforeOverwrite(this.#db, row.project, checked, { id: this.#newId(), now: updatedAt, always });
      }
      await this.#db.projects.put(storedRow(checked));
      return { ok: true, project: saved };
    });
    if (outcome.ok) this.#notify(outcome.project, options.origin);
    return outcome;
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
    await this.#db.transaction('rw', this.#db.projects, this.#db.versions, async () => {
      await this.#db.projects.delete(id);
      await this.#db.versions.where('projectId').equals(id).delete();
    });
    this.#onChange?.({ type: 'removed', id });
  }

  /** Texto `.elab.json` con huella SHA-256. */
  async exportText(project: Project): Promise<string> {
    return serializeProjectFile(await createProjectFile(withoutOrphanCode(project), APP_INFO, this.#now()));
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
    await this.#db.projects.put(storedRow(ProjectSchema.parse(project)));
    this.#notify(project);
  }

  #notify(project: Project, origin?: string): void {
    this.#onChange?.({ type: 'saved', id: project.id, name: project.name, kind: project.kind, updatedAt: project.updatedAt, ...(origin ? { origin } : {}) });
  }
}

export function storedRow(checked: Project): StoredProject {
  return {
    id: checked.id,
    name: checked.name,
    kind: checked.kind,
    updatedAt: checked.updatedAt,
    componentCount: checked.circuit.components.length,
    project: checked,
  };
}

/**
 * El código de una placa borrada se conserva en el editor (para poder deshacer), pero no
 * viaja en el archivo: quien lo importa lo rechazaría por apuntar a una placa inexistente.
 */
export function withoutOrphanCode(project: Project): Project {
  if (!project.code) return project;
  const ids = new Set(project.circuit.components.map((c) => c.id));
  const code = project.code.filter((u) => ids.has(u.boardComponentId));
  return code.length === project.code.length ? project : { ...project, code };
}

function cleanName(name: string): string {
  const trimmed = name.trim().slice(0, 200);
  return trimmed === '' ? 'Proyecto sin nombre' : trimmed;
}

/** Quita `ch` repetido al principio y al final (sin expresión regular: lineal en cualquier texto). */
function trimChar(text: string, ch: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === ch) start++;
  while (end > start && text[end - 1] === ch) end--;
  return text.slice(start, end);
}

/** Nombre de archivo seguro para la descarga. */
export function exportFileName(name: string): string {
  const slug = trimChar(
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-'),
    '-',
  )
    .toLowerCase()
    .slice(0, 60);
  return `${slug || 'proyecto'}.elab.json`;
}
