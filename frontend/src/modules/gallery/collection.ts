import { createProjectFile, importProjectFile, type ImportOptions, type Project } from '@elab/schema';
import { t } from '../../app/i18n';
import { decodeShare, encodeShare, withoutBoard } from '../../app/share';
import { APP_INFO, withoutOrphanCode } from '../../storage/projects';

/**
 * Galería sin servidor. Una colección (varios circuitos con título, autor y descripción)
 * viaja comprimida en el fragmento de un enlace, igual que un proyecto compartido. La
 * galería de la comunidad son archivos con el mismo formato incluidos en la aplicación.
 */

const FORMAT = 'electronics-lab/coleccion';
export const MAX_ITEMS = 30;
export const LIMITS = { title: 120, author: 80, description: 1000 } as const;

export interface Collection {
  readonly title: string;
  readonly author: string;
  readonly description: string;
  readonly projects: readonly Project[];
}

export type DecodedCollection = { readonly ok: true; readonly value: Collection } | { readonly ok: false; readonly message: string };

export async function encodeCollection(c: Collection, now: Date = new Date()): Promise<string> {
  return encodeShare(
    JSON.stringify({
      format: FORMAT,
      version: 1,
      title: c.title.trim().slice(0, LIMITS.title),
      author: c.author.trim().slice(0, LIMITS.author),
      description: c.description.trim().slice(0, LIMITS.description),
      projects: await Promise.all(c.projects.slice(0, MAX_ITEMS).map((p) => createProjectFile(withoutOrphanCode(withoutBoard(p)), APP_INFO, now))),
    }),
  );
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const textField = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Datos de terceros: cada proyecto se valida como cualquier archivo importado. */
export async function decodeCollection(payload: string, options: ImportOptions = {}): Promise<DecodedCollection> {
  const fail = (message: string): DecodedCollection => ({ ok: false, message });
  let doc: unknown;
  try {
    doc = JSON.parse(await decodeShare(payload));
  } catch {
    return fail(t('El enlace está incompleto o dañado. Pide que te lo vuelvan a enviar entero.'));
  }
  if (!isObject(doc) || doc['format'] !== FORMAT) return fail(t('El enlace no es una colección de Electronics Lab.'));
  if (doc['version'] !== 1) return fail(t('El enlace es de una versión más nueva de la aplicación. Actualízala e inténtalo de nuevo.'));
  const raw = doc['projects'];
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return fail(t('La colección no trae circuitos.'));
  const projects: Project[] = [];
  for (const [i, item] of raw.entries()) {
    const result = await importProjectFile(JSON.stringify(item), options);
    if (!result.ok) return fail(t('El circuito {0} de la colección no es válido: {1}', { 0: i + 1, 1: result.errors[0]?.message ?? '' }));
    projects.push(result.file.project);
  }
  return {
    ok: true,
    value: {
      title: textField(doc['title'], LIMITS.title) || t('Colección sin título'),
      author: textField(doc['author'], LIMITS.author),
      description: textField(doc['description'], LIMITS.description),
      projects,
    },
  };
}

const NEW_ISSUE = 'https://github.com/javiermendoza12345/electronics-lab/issues/new';
/** GitHub rechaza direcciones más largas; por encima, el circuito se adjunta como archivo. */
const MAX_ISSUE_URL = 7500;

export interface Proposal {
  readonly url: string;
  /** El enlace no cabía: hay que adjuntar el archivo a mano. */
  readonly attach: boolean;
}

/**
 * Propuesta para la galería de la comunidad: abre en GitHub una incidencia ya escrita. La
 * envía la persona (con su cuenta de GitHub), y quien mantiene el proyecto decide.
 */
export function proposalUrl(c: Omit<Collection, 'projects'>, link: string): Proposal {
  const build = (circuit: string): string => {
    const body = [`**Título:** ${c.title}`, `**Autor:** ${c.author || 'Anónimo'}`, `**Descripción:** ${c.description}`, '', '**Circuito:**', circuit].join('\n');
    return `${NEW_ISSUE}?${new URLSearchParams({ title: `Galería: ${c.title}`, body }).toString()}`;
  };
  const url = build(link);
  if (url.length <= MAX_ISSUE_URL) return { url, attach: false };
  return { url: build('(arrastra aquí el archivo .elab.json que se acaba de descargar)'), attach: true };
}
