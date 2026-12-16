/** Lector mínimo de archivos tar (ustar) sin comprimir: solo archivos normales y carpetas. */
export interface TarEntry {
  readonly path: string;
  readonly data: Uint8Array;
}

function field(block: Uint8Array, offset: number, length: number): string {
  const bytes = block.subarray(offset, offset + length);
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end === -1 ? bytes : bytes.subarray(0, end));
}

export function untar(archive: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let pos = 0;
  while (pos + 512 <= archive.length) {
    const header = archive.subarray(pos, pos + 512);
    if (header.every((b) => b === 0)) break;
    const name = field(header, 0, 100);
    const prefix = field(header, 345, 155);
    const size = Number.parseInt(field(header, 124, 12).trim() || '0', 8);
    const type = String.fromCodePoint(header[156] ?? 0);
    pos += 512;
    if (type === '0' || type === '\0') {
      const path = (prefix ? `${prefix}/${name}` : name).replace(/^\.\//, '');
      entries.push({ path, data: archive.slice(pos, pos + size) });
    }
    pos += Math.ceil(size / 512) * 512;
  }
  return entries;
}
