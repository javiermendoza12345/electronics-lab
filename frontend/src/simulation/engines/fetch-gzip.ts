/**
 * Descarga un recurso publicado ya comprimido con gzip (los .wasm y el sysroot). Según el
 * servidor llega tal cual o ya descomprimido por el navegador (Content-Encoding): se mira la
 * firma de gzip para saber si falta descomprimirlo.
 */
export async function fetchGzip(url: URL): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar ${url.pathname} (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
