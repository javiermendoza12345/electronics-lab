import { CURRENT_FORMAT_VERSION, LibraryPart as LibraryPartSchema, Project as ProjectSchema, migrate, sha256Hex, type LibraryPart, type Project } from '@elab/schema';
import { t } from '../app/i18n';
import { APP_VERSION } from '../app/releases';
import { contentKey } from './content-key';
import type { BackupSettings, ElabDatabase, StoredPart, StoredVersion, TutorialProgress } from './db';
import type { ProjectChange } from './events';
import { storedRow } from './projects';
import { addVersions } from './versions';

/**
 * Copia de seguridad: todos los proyectos con su historial, «Mi biblioteca» y el progreso de
 * la Academia en un solo archivo. Es texto comprimido con gzip, un objeto JSON por línea: la
 * cabecera, un registro por línea y la línea final con el recuento, que delata una copia
 * cortada. Línea a línea, el tamaño no lo limita la longitud máxima de una cadena.
 */
const FORMAT = 'elab.backup';
const FORMAT_VERSION = 1;
/** Ningún registro se acerca a esto; evita llenar la memoria con un archivo que no es una copia. */
const MAX_LINE = 64 * 1024 * 1024;

export interface Backup {
  readonly createdAt: string;
  readonly projects: readonly Project[];
  readonly versions: readonly StoredVersion[];
  readonly parts: readonly StoredPart[];
  readonly progress: readonly TutorialProgress[];
  /** Registros que no se pueden leer: se saltan y se avisa. */
  readonly damaged: number;
}

export interface CreatedBackup {
  readonly blob: Blob;
  readonly projects: number;
  readonly signature: string;
}

/** `new`: no está en este equipo; `newer`/`older`: el de la copia es más reciente o más antiguo. */
export type BackupItemState = 'new' | 'same' | 'newer' | 'older';

export interface BackupItem {
  readonly id: string;
  readonly name: string;
  readonly updatedAt: string;
  readonly componentCount: number;
  readonly kind: Project['kind'];
  readonly state: BackupItemState;
}

export interface RestoreOptions {
  /** Proyectos que se recuperan. */
  readonly ids: ReadonlySet<string>;
  /** También las piezas propias y el progreso de la Academia. */
  readonly extras: boolean;
}

export interface BackupRepositoryOptions {
  readonly now?: () => Date;
  readonly newId?: () => string;
  readonly onChange?: (change: ProjectChange) => void;
}

export class BackupRepository {
  readonly #db: ElabDatabase;
  readonly #now: () => Date;
  readonly #newId: () => string;
  readonly #onChange: BackupRepositoryOptions['onChange'];

  constructor(db: ElabDatabase, options: BackupRepositoryOptions = {}) {
    this.#db = db;
    this.#now = options.now ?? (() => new Date());
    this.#newId = options.newId ?? (() => globalThis.crypto.randomUUID());
    this.#onChange = options.onChange;
  }

  settings(): Promise<BackupSettings> {
    return this.#db.transaction('rw', this.#db.backup, async () => {
      const known = await this.#db.backup.get('settings');
      if (known) return known;
      const created: BackupSettings = { id: 'settings', device: this.#newId().replace(/[^a-z0-9]/g, '').slice(0, 6).padEnd(6, '0') };
      await this.#db.backup.add(created);
      return created;
    });
  }

  /** Cambia los ajustes; `undefined` borra el campo. */
  async updateSettings(patch: { readonly [K in 'folder' | 'lastFolder' | 'lastFile']?: BackupSettings[K] | undefined }): Promise<void> {
    await this.settings();
    await this.#db.backup
      .where('id')
      .equals('settings')
      .modify((row) => {
        Object.assign(row, patch);
      });
  }

  /** Huella de lo guardado: cambia cuando hay algo nuevo que copiar. Null si no hay proyectos. */
  signature(): Promise<string | null> {
    const { projects, parts, academy, versions } = this.#db;
    return this.#db.transaction('r', [projects, parts, academy, versions], async () => {
      const byDate = projects.orderBy('updatedAt');
      const ids = await byDate.primaryKeys();
      if (ids.length === 0) return null;
      const dates = await byDate.keys();
      const dated = async (rows: Promise<readonly { readonly updatedAt: string }[]>) => (await rows).map((r) => r.updatedAt);
      return JSON.stringify([ids, dates, await dated(parts.toArray()), await dated(academy.toArray()), await versions.count()]);
    }).then((text) => (text === null ? null : sha256Hex(text)));
  }

  async create(): Promise<CreatedBackup> {
    const signature = (await this.signature()) ?? '';
    const { projects, versions, parts, academy } = this.#db;
    // Todo en una transacción: la copia es de un mismo instante.
    const rows = await this.#db.transaction('r', [projects, versions, parts, academy], async () => ({
      projects: await projects.toArray(),
      versions: await versions.toArray(),
      parts: await parts.toArray(),
      progress: await academy.toArray(),
    }));
    const header = { format: FORMAT, formatVersion: FORMAT_VERSION, projectFormat: CURRENT_FORMAT_VERSION, app: APP_VERSION, createdAt: this.#now().toISOString() };
    function* lines(): Generator<unknown> {
      yield header;
      for (const r of rows.projects) yield { project: r.project };
      for (const version of rows.versions) yield { version };
      for (const part of rows.parts) yield { part };
      for (const p of rows.progress) {
        // Lo entregado en un examen no se copia: pertenece al reloj del examen de este equipo.
        const progress = { ...p };
        delete (progress as { frozen?: unknown }).frozen;
        yield { progress };
      }
      yield { end: rows.projects.length + rows.versions.length + rows.parts.length + rows.progress.length };
    }
    return { blob: await compress(lines()), projects: rows.projects.length, signature };
  }

  /** Compara la copia con lo que hay en este equipo. */
  async compare(backup: Backup): Promise<BackupItem[]> {
    const rows = await this.#db.projects.bulkGet(backup.projects.map((p) => p.id));
    return backup.projects
      .map((p, i): BackupItem => {
        const row = rows[i];
        return { id: p.id, name: p.name, updatedAt: p.updatedAt, componentCount: p.circuit.components.length, kind: p.kind, state: row ? stateOf(p, row.project) : 'new' };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Recupera los proyectos elegidos. No borra nada: lo que un proyecto tenía en este equipo
   * queda en su historial de versiones, y piezas y progreso se suman a los que haya.
   * Va todo en una transacción: si algo falla, no queda a medias.
   */
  async restore(backup: Backup, options: RestoreOptions): Promise<void> {
    const { projects, versions, parts, academy } = this.#db;
    const saved = await this.#db.transaction('rw', [projects, versions, parts, academy], async () => {
      const changed: Project[] = [];
      for (const project of backup.projects) {
        if (!options.ids.has(project.id)) continue;
        const restored = await this.#restoreProject(project, backup.versions.filter((v) => v.projectId === project.id));
        if (restored) changed.push(restored);
      }
      if (options.extras) {
        await this.#restoreParts(backup.parts);
        for (const p of backup.progress) await this.#restoreProgress(p);
      }
      return changed;
    });
    for (const p of saved) this.#onChange?.({ type: 'saved', id: p.id, name: p.name, kind: p.kind, updatedAt: p.updatedAt });
  }

  /** Devuelve el proyecto guardado, o null si ya estaba igual. */
  async #restoreProject(project: Project, history: readonly StoredVersion[]): Promise<Project | null> {
    const row = await this.#db.projects.get(project.id);
    const same = row !== undefined && sameProject(row.project, project);
    const existing = await this.#db.versions.where('projectId').equals(project.id).toArray();
    const taken = await this.#db.versions.bulkGet(history.map((v) => v.id));
    const added = history.filter((_, i) => taken[i] === undefined);
    let restored = project;
    if (row && !same) {
      // Posterior a lo guardado: un editor que lo tenga abierto se entera del cambio.
      const now = Math.max(this.#now().getTime(), Date.parse(row.updatedAt) + 1);
      restored = { ...project, updatedAt: new Date(now).toISOString() };
      added.push({ id: this.#newId(), projectId: project.id, at: restored.updatedAt, kind: 'restore', project: row.project });
    }
    if (added.length > 0) await addVersions(this.#db, added, existing);
    if (same) return null;
    await this.#db.projects.put(storedRow(restored));
    return restored;
  }

  async #restoreParts(list: readonly StoredPart[]): Promise<void> {
    for (const row of list) {
      const known = await this.#db.parts.get(row.typeId);
      if (!known || known.part.version < row.part.version) await this.#db.parts.put(row);
    }
  }

  /** Suma lo conseguido en los dos lados. */
  async #restoreProgress(p: TutorialProgress): Promise<void> {
    const known = await this.#db.academy.get(p.tutorialId);
    const merged: { -readonly [K in keyof TutorialProgress]: TutorialProgress[K] } = {
      ...p,
      ...known,
      exercises: [...new Set([...(known?.exercises ?? []), ...p.exercises])],
      updatedAt: this.#now().toISOString(),
    };
    const quiz = [known?.quiz, p.quiz].filter((q) => q !== undefined).sort((a, b) => b.correct / b.total - a.correct / a.total)[0];
    if (quiz) merged.quiz = quiz;
    const completedAt = [known?.completedAt, p.completedAt].filter((d) => d !== undefined).sort((a, b) => a.localeCompare(b))[0];
    if (completedAt) merged.completedAt = completedAt;
    // La copia de trabajo que siga existiendo; primero la de este equipo.
    delete merged.projectId;
    for (const id of [known?.projectId, p.projectId]) {
      if (merged.projectId === undefined && id !== undefined && (await this.#db.projects.get(id))) merged.projectId = id;
    }
    await this.#db.academy.put(merged);
  }
}

const sameProject = (a: Project, b: Project): boolean => a.name === b.name && contentKey(a) === contentKey(b);

function stateOf(backup: Project, current: Project): BackupItemState {
  if (sameProject(current, backup)) return 'same';
  // Un proyecto dañado en este equipo siempre pierde frente a la copia.
  return backup.updatedAt > current.updatedAt || !ProjectSchema.safeParse(current).success ? 'newer' : 'older';
}

async function compress(lines: Generator<unknown>): Promise<Blob> {
  const encoder = new TextEncoder();
  const text = new ReadableStream<BufferSource>({
    pull(controller) {
      const next = lines.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
    },
  });
  const blob = await new Response(text.pipeThrough(new CompressionStream('gzip'))).blob();
  return new Blob([blob], { type: 'application/gzip' });
}

async function* readLines(blob: Blob): AsyncGenerator<string> {
  const reader = blob.stream().pipeThrough(new DecompressionStream('gzip')).pipeThrough(new TextDecoderStream()).getReader();
  try {
    let pending: string[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const pieces = value.split('\n');
      for (const piece of pieces.slice(0, -1)) {
        yield pending.join('') + piece;
        pending = [];
        length = 0;
      }
      const rest = pieces.at(-1) ?? '';
      pending.push(rest);
      length += rest.length;
      if (length > MAX_LINE) throw new Error('línea demasiado larga');
    }
    const last = pending.join('');
    if (last !== '') yield last;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

type Fields = Readonly<Record<string, unknown>>;
const fields = (v: unknown): Fields => (typeof v === 'object' && v !== null ? (v as Fields) : {});
const isText = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 300;
const isDate = (v: unknown): v is string => isText(v) && Number.isFinite(Date.parse(v));

const notBackup = () => new Error(t('El archivo no es una copia de seguridad de Electronics Lab.'));
const cut = () => new Error(t('La copia de seguridad está dañada o incompleta. Prueba con otra copia.'));

/** Lee y comprueba una copia. Lanza un error legible si no lo es o está cortada. */
export async function readBackup(blob: Blob): Promise<Backup> {
  const lines = readLines(blob);
  try {
    const { createdAt, projectFormat } = await readHeader(lines);
    const records = new Records(projectFormat);
    try {
      for await (const line of lines) records.take(fields(JSON.parse(line)));
    } catch {
      throw cut();
    }
    if (!records.complete) throw cut();
    const { projects, versions, parts, progress, damaged } = records;
    return { createdAt, projects, versions, parts, progress, damaged };
  } finally {
    await lines.return(undefined);
  }
}

async function readHeader(lines: AsyncGenerator<string>): Promise<{ readonly createdAt: string; readonly projectFormat: number }> {
  let header: Fields;
  try {
    const first = await lines.next();
    header = fields(JSON.parse(first.done ? '' : first.value));
  } catch {
    // Ni gzip ni JSON.
    throw notBackup();
  }
  const { format, formatVersion, projectFormat, createdAt } = header;
  if (format !== FORMAT || typeof formatVersion !== 'number' || typeof projectFormat !== 'number' || !isDate(createdAt)) throw notBackup();
  if (formatVersion > FORMAT_VERSION || projectFormat > CURRENT_FORMAT_VERSION) {
    throw new Error(t('La copia se hizo con una versión más nueva de Electronics Lab. Actualiza la aplicación para restaurarla.'));
  }
  return { createdAt, projectFormat };
}

/** Los registros de una copia según se leen; los ilegibles solo se cuentan. */
class Records {
  readonly projects: Project[] = [];
  readonly versions: StoredVersion[] = [];
  readonly parts: StoredPart[] = [];
  readonly progress: TutorialProgress[] = [];
  damaged = 0;
  #read = 0;
  #end: unknown;

  constructor(private readonly projectFormat: number) {}

  /** Llegó la línea final y su recuento cuadra. */
  get complete(): boolean {
    return this.#end === this.#read;
  }

  take(row: Fields): void {
    if ('end' in row) {
      this.#end = row['end'];
      return;
    }
    this.#read++;
    try {
      this.#add(row);
    } catch {
      this.damaged++;
    }
  }

  #add(row: Fields): void {
    const project = (value: unknown): Project => ProjectSchema.parse(migrate({ project: value }, this.projectFormat, CURRENT_FORMAT_VERSION)['project']);
    if ('project' in row) this.projects.push(project(row['project']));
    else if ('version' in row) this.versions.push(asVersion(fields(row['version']), project));
    else if ('part' in row) this.parts.push(asPart(fields(row['part'])));
    else if ('progress' in row) this.progress.push(asProgress(fields(row['progress'])));
    else throw new Error('registro desconocido');
  }
}

function asVersion(v: Fields, project: (value: unknown) => Project): StoredVersion {
  const { id, projectId, at, kind, label } = v;
  if (!isText(id) || !isText(projectId) || !isDate(at) || (kind !== 'auto' && kind !== 'named' && kind !== 'restore')) throw new Error('versión');
  return { id, projectId, at, kind, ...(isText(label) ? { label } : {}), project: project(v['project']) };
}

function asPart(v: Fields): StoredPart {
  const part: LibraryPart = LibraryPartSchema.parse(v['part']);
  if (!isDate(v['updatedAt'])) throw new Error('pieza');
  return { typeId: part.typeId, updatedAt: v['updatedAt'], part };
}

function asProgress(v: Fields): TutorialProgress {
  const { tutorialId, projectId, exercises, completedAt, updatedAt } = v;
  if (!isText(tutorialId) || !Array.isArray(exercises) || !exercises.every(isText) || !isDate(updatedAt)) throw new Error('progreso');
  const { correct, total, passed } = fields(v['quiz']);
  const quiz = typeof correct === 'number' && typeof total === 'number' && total > 0 && typeof passed === 'boolean' ? { correct, total, passed } : null;
  return { tutorialId, exercises, updatedAt, ...(isText(projectId) ? { projectId } : {}), ...(quiz ? { quiz } : {}), ...(isDate(completedAt) ? { completedAt } : {}) };
}
