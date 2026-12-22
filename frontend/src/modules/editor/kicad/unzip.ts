/**
 * Lectura de un ZIP con lo que trae el navegador (`DecompressionStream`), sin dependencias.
 * Solo se descomprimen los archivos pedidos y hasta un límite: el tamaño que declara el ZIP
 * puede ser mentira, así que se cuenta lo que sale de verdad.
 */

export class ZipError extends Error {
  override readonly name = 'ZipError';
  constructor(readonly code: 'BROKEN' | 'TOO_BIG' | 'UNSUPPORTED') {
    super(code);
  }
}

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 20_000;

export const isZip = (data: Uint8Array): boolean => data.length > 3 && data[0] === 0x50 && data[1] === 0x4b && (data[2] === 3 || data[2] === 5);

/** Descomprime sin pasar nunca de `limit` bytes. */
async function inflate(data: Uint8Array<ArrayBuffer>, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      size += r.value.length;
      if (size > limit) throw new ZipError('TOO_BIG');
      chunks.push(r.value);
    }
  } catch (e) {
    void reader.cancel().catch(() => undefined);
    throw e instanceof ZipError ? e : new ZipError('BROKEN');
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Contenido de los archivos del ZIP cuyo nombre acepta `wanted`; `limit` es el total de bytes. */
export async function unzip(data: Uint8Array<ArrayBuffer>, wanted: (name: string) => boolean, limit: number): Promise<Map<string, Uint8Array>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // El final del ZIP va detrás de un comentario de hasta 64 KB.
  let end = data.length - 22;
  const last = Math.max(0, end - 0xffff);
  while (end >= last && view.getUint32(end, true) !== END) end--;
  if (end < last) throw new ZipError('BROKEN');
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ENTRIES) throw new ZipError('TOO_BIG');

  const out = new Map<string, Uint8Array>();
  let left = limit;
  let at = view.getUint32(end + 16, true);
  try {
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== CENTRAL) throw new ZipError('BROKEN');
      const flags = view.getUint16(at + 8, true);
      const method = view.getUint16(at + 10, true);
      const packed = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const local = view.getUint32(at + 42, true);
      const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (!wanted(name)) continue;
      // Cifrado o ZIP64: ningún proyecto de KiCad lo necesita.
      if ((flags & 1) !== 0 || packed === 0xffffffff || (method !== 0 && method !== 8)) throw new ZipError('UNSUPPORTED');
      if (view.getUint32(local, true) !== LOCAL) throw new ZipError('BROKEN');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + packed > data.length) throw new ZipError('BROKEN');
      if (method === 0 && packed > left) throw new ZipError('TOO_BIG');
      const body = data.subarray(start, start + packed);
      const text = method === 0 ? body : await inflate(body, left);
      left -= text.length;
      out.set(name, text);
    }
  } catch (e) {
    // Leer fuera del archivo da RangeError: el ZIP está cortado.
    throw e instanceof RangeError ? new ZipError('BROKEN') : e;
  }
  return out;
}
