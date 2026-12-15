import type { z } from 'zod';
import { canonicalJson, sha256Hex } from './canonical.js';
import { MIGRATIONS, MigrationError, migrate, type Migration } from './migrations/index.js';
import { FORMAT, ProjectFileV1, type Project, type ProjectFileV1 as ProjectFile, type WireEnd } from './v1.js';

export const CURRENT_FORMAT_VERSION = 1;
export const DEFAULT_MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export type ImportIssueCode =
  | 'TOO_LARGE'
  | 'INVALID_JSON'
  | 'NOT_AN_OBJECT'
  | 'WRONG_FORMAT'
  | 'UNSUPPORTED_VERSION'
  | 'MIGRATION_FAILED'
  | 'SCHEMA'
  | 'INTEGRITY_MISMATCH'
  | 'DUPLICATE_ID'
  | 'DANGLING_REFERENCE'
  | 'UNKNOWN_PIN'
  | 'UNKNOWN_COMPONENT_TYPE';

export interface ImportIssue {
  readonly code: ImportIssueCode;
  readonly message: string;
  /** Ruta dentro del documento, por ejemplo `project.circuit.wires.3.from`. */
  readonly path?: string;
}

export type ImportResult =
  | { readonly ok: true; readonly file: ProjectFile; readonly warnings: readonly ImportIssue[]; readonly migratedFrom?: number }
  | { readonly ok: false; readonly errors: readonly ImportIssue[] };

export interface ImportOptions {
  readonly maxBytes?: number;
  /**
   * Devuelve los ids de pin de un tipo de componente, o `undefined` si el tipo no
   * existe en el catálogo. Sin este resolvedor no se comprueban los pines.
   */
  readonly resolvePins?: (typeId: string) => readonly string[] | undefined;
  /** Regenera todos los ids para importar el proyecto como copia. */
  readonly asCopy?: boolean;
  readonly migrations?: ReadonlyMap<number, Migration>;
  readonly newId?: () => string;
}

const fail = (...errors: ImportIssue[]): ImportResult => ({ ok: false, errors });

/** Importa y valida un archivo `.elab.json`. Nunca lanza: devuelve errores legibles. */
export async function importProjectFile(text: string, options: ImportOptions = {}): Promise<ImportResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_IMPORT_BYTES;
  const size = new TextEncoder().encode(text).byteLength;
  if (size > maxBytes) {
    return fail({ code: 'TOO_LARGE', message: `El archivo ocupa ${size} bytes; el máximo es ${maxBytes}.` });
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return fail({ code: 'INVALID_JSON', message: `El archivo no es JSON válido: ${(e as Error).message}` });
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail({ code: 'NOT_AN_OBJECT', message: 'El archivo debe contener un objeto JSON.' });
  }
  const doc = raw as Record<string, unknown>;
  if (doc['format'] !== FORMAT) {
    return fail({ code: 'WRONG_FORMAT', message: `No es un proyecto de Electronics Lab (se esperaba format "${FORMAT}").`, path: 'format' });
  }
  const version = doc['formatVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return fail({ code: 'UNSUPPORTED_VERSION', message: 'formatVersion debe ser un entero mayor o igual que 1.', path: 'formatVersion' });
  }
  if (version > CURRENT_FORMAT_VERSION) {
    return fail({
      code: 'UNSUPPORTED_VERSION',
      message: `El archivo usa la versión ${version} del formato y esta aplicación solo entiende hasta la ${CURRENT_FORMAT_VERSION}. Actualiza la aplicación.`,
      path: 'formatVersion',
    });
  }

  let migrated = doc;
  if (version < CURRENT_FORMAT_VERSION) {
    try {
      migrated = migrate(doc, version, CURRENT_FORMAT_VERSION, options.migrations ?? MIGRATIONS);
    } catch (e) {
      const msg = e instanceof MigrationError ? e.message : `Error inesperado al migrar: ${String(e)}`;
      return fail({ code: 'MIGRATION_FAILED', message: msg });
    }
  }

  const parsed = ProjectFileV1.safeParse(migrated);
  if (!parsed.success) return fail(...zodIssues(parsed.error));
  let file = parsed.data;

  // La integridad se comprueba sobre el documento tal como se exportó (antes de migrar).
  if (file.integrity && version === CURRENT_FORMAT_VERSION) {
    const digest = await sha256Hex(canonicalJson(file.project));
    if (digest !== file.integrity.digest) {
      return fail({
        code: 'INTEGRITY_MISMATCH',
        message: 'El contenido no coincide con su huella SHA-256: el archivo está dañado o fue editado a mano.',
        path: 'integrity',
      });
    }
  }

  const { errors, warnings } = checkReferences(file.project, options.resolvePins);
  if (errors.length > 0) return fail(...errors);

  if (options.asCopy) file = { ...file, project: cloneWithNewIds(file.project, options.newId ?? defaultId) };

  return version < CURRENT_FORMAT_VERSION
    ? { ok: true, file, warnings, migratedFrom: version }
    : { ok: true, file, warnings };
}

/** Crea el documento exportable con su huella de integridad. */
export async function createProjectFile(
  project: Project,
  app: { name: string; version: string },
  now: Date = new Date(),
): Promise<ProjectFile> {
  const checked = ProjectFileV1.shape.project.parse(project);
  return {
    format: FORMAT,
    formatVersion: 1,
    app,
    exportedAt: now.toISOString(),
    project: checked,
    integrity: { algo: 'SHA-256', digest: await sha256Hex(canonicalJson(checked)) },
  };
}

export function serializeProjectFile(file: ProjectFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

function zodIssues(error: z.ZodError): ImportIssue[] {
  return error.issues.slice(0, 50).map((issue) => ({
    code: 'SCHEMA' as const,
    message: issue.message,
    path: issue.path.map(String).join('.'),
  }));
}

function checkReferences(
  project: Project,
  resolvePins: ImportOptions['resolvePins'],
): { errors: ImportIssue[]; warnings: ImportIssue[] } {
  const errors: ImportIssue[] = [];
  const warnings: ImportIssue[] = [];
  const { circuit } = project;

  const uniq = (kind: string, items: readonly { id: string }[], base: string): Set<string> => {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.id)) {
        errors.push({ code: 'DUPLICATE_ID', message: `Id de ${kind} repetido: "${item.id}".`, path: `${base}.${i}.id` });
      }
      seen.add(item.id);
    });
    return seen;
  };

  const componentIds = uniq('componente', circuit.components, 'project.circuit.components');
  const junctionIds = uniq('unión', circuit.junctions, 'project.circuit.junctions');
  uniq('cable', circuit.wires, 'project.circuit.wires');
  uniq('etiqueta', circuit.labels, 'project.circuit.labels');

  const pinsByComponent = new Map<string, ReadonlySet<string> | null>();
  circuit.components.forEach((c, i) => {
    if (!resolvePins) return;
    const pins = resolvePins(c.typeId);
    if (pins === undefined) {
      warnings.push({
        code: 'UNKNOWN_COMPONENT_TYPE',
        message: `El tipo "${c.typeId}" (${c.ref}) no existe en esta versión; se conserva como componente no soportado.`,
        path: `project.circuit.components.${i}.typeId`,
      });
      pinsByComponent.set(c.id, null);
    } else {
      pinsByComponent.set(c.id, new Set(pins));
    }
  });

  const checkEnd = (end: WireEnd, path: string): void => {
    if ('junctionId' in end) {
      if (!junctionIds.has(end.junctionId)) {
        errors.push({ code: 'DANGLING_REFERENCE', message: `Referencia a una unión inexistente "${end.junctionId}".`, path });
      }
      return;
    }
    if (!componentIds.has(end.componentId)) {
      errors.push({ code: 'DANGLING_REFERENCE', message: `Referencia a un componente inexistente "${end.componentId}".`, path });
      return;
    }
    const pins = pinsByComponent.get(end.componentId);
    if (pins && !pins.has(end.pinId)) {
      errors.push({ code: 'UNKNOWN_PIN', message: `El componente "${end.componentId}" no tiene el pin "${end.pinId}".`, path });
    }
  };

  circuit.wires.forEach((w, i) => {
    checkEnd(w.from, `project.circuit.wires.${i}.from`);
    checkEnd(w.to, `project.circuit.wires.${i}.to`);
  });
  circuit.labels.forEach((l, i) => checkEnd(l.attachedTo, `project.circuit.labels.${i}.attachedTo`));

  project.code?.forEach((unit, i) => {
    if (!componentIds.has(unit.boardComponentId)) {
      errors.push({
        code: 'DANGLING_REFERENCE',
        message: `El código "${unit.id}" apunta a una placa inexistente "${unit.boardComponentId}".`,
        path: `project.code.${i}.boardComponentId`,
      });
    }
  });

  return { errors, warnings };
}

const defaultId = (): string => globalThis.crypto.randomUUID();

/** Copia el proyecto con ids nuevos y referencias reescritas de forma coherente. */
export function cloneWithNewIds(project: Project, newId: () => string = defaultId): Project {
  const map = new Map<string, string>();
  const remap = (id: string): string => {
    let next = map.get(id);
    if (next === undefined) {
      next = newId();
      map.set(id, next);
    }
    return next;
  };
  const end = (e: WireEnd): WireEnd =>
    'junctionId' in e ? { junctionId: remap(`j:${e.junctionId}`) } : { componentId: remap(`c:${e.componentId}`), pinId: e.pinId };

  const { circuit } = project;
  const copy: Project = {
    ...project,
    id: newId(),
    circuit: {
      components: circuit.components.map((c) => ({ ...c, id: remap(`c:${c.id}`) })),
      junctions: circuit.junctions.map((j) => ({ ...j, id: remap(`j:${j.id}`) })),
      wires: circuit.wires.map((w) => ({ ...w, id: remap(`w:${w.id}`), from: end(w.from), to: end(w.to) })),
      labels: circuit.labels.map((l) => ({ ...l, id: remap(`l:${l.id}`), attachedTo: end(l.attachedTo) })),
    },
  };
  if (project.code) {
    copy.code = project.code.map((u) => ({ ...u, id: remap(`k:${u.id}`), boardComponentId: remap(`c:${u.boardComponentId}`) }));
  }
  return copy;
}
