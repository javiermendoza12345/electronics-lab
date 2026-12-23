import type { Project } from '@elab/schema';
import { t } from './i18n';

/**
 * Compartir un proyecto por enlace, sin servidor: el archivo `.elab.json` se comprime
 * (deflate) y viaja en el fragmento de la URL (`#/compartir/…`), que el navegador nunca
 * envía al hosting. Quien abre el enlace importa una copia en su propio navegador.
 */

/** Por encima de esta longitud algunos programas (correo, chats) cortan los enlaces. */
export const LONG_LINK = 8000;

const PREFIX = '#/compartir/';

export const sharedHref = (payload: string): string => `${PREFIX}${payload}`;

/** Texto → deflate → base64url (sin relleno). */
export async function encodeShare(text: string): Promise<string> {
  const bytes = await pipe(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  return toBase64Url(bytes);
}

/** Inversa de `encodeShare`. Lanza un error si el enlace está dañado o incompleto, o si al abrirlo pasa de `limit` bytes. */
export async function decodeShare(payload: string, limit = Infinity): Promise<string> {
  const bytes = fromBase64Url(payload);
  return new TextDecoder('utf-8', { fatal: true }).decode(await pipe(bytes, new DecompressionStream('deflate-raw'), limit));
}

/** Enlace absoluto que abre el proyecto en esta misma instalación de la aplicación. */
export function shareUrl(payload: string, location: Pick<Location, 'origin' | 'pathname' | 'search'> = window.location): string {
  return appUrl(sharedHref(payload), location);
}

/** Enlace absoluto a una ruta (`#/…`) de esta misma instalación de la aplicación. */
export function appUrl(hash: string, location: Pick<Location, 'origin' | 'pathname' | 'search'> = window.location): string {
  return `${location.origin}${location.pathname}${location.search}${hash}`;
}

async function pipe(input: Uint8Array, transform: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  let left = limit;
  const guard = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      left -= chunk.length;
      if (left < 0) controller.error(new Error(t('Los archivos son demasiado grandes.')));
      else controller.enqueue(chunk);
    },
  });
  const stream = new Blob([input as BlobPart]).stream().pipeThrough(transform).pipeThrough(guard);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCodePoint(...bytes.subarray(i, i + CHUNK));
  const b64 = btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
  let end = b64.length;
  while (end > 0 && b64[end - 1] === '=') end--;
  return b64.slice(0, end);
}

function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error(t('El enlace contiene caracteres no válidos.'));
  const b64 = text.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.codePointAt(0) ?? 0);
}

/** Sin la placa importada: ocupa cientos de kB y no cabe en un enlace. El archivo .elab sí la lleva. */
export function withoutBoard(project: Project): Project {
  const copy = { ...project };
  delete copy.board;
  return copy;
}
