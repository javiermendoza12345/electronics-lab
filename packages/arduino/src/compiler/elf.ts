/** Tamaños de un ELF de AVR, como los muestra el IDE de Arduino (avr-size). */
export interface ProgramSize {
  /** Bytes de flash: .text + .data. */
  readonly flash: number;
  /** Bytes de RAM para variables globales: .data + .bss + .noinit. */
  readonly ram: number;
}

const NOBITS = 8;

/** Secciones de un ELF de 32 bits: nombre, tamaño y contenido (vacío en .bss). */
function readSections(elf: Uint8Array): { readonly name: string; readonly size: number; readonly data: Uint8Array }[] {
  const v = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
  if (v.getUint32(0) !== 0x7f454c46) throw new Error('No es un archivo ELF');
  const shoff = v.getUint32(0x20, true);
  const shentsize = v.getUint16(0x2e, true);
  const shnum = v.getUint16(0x30, true);
  const shstrndx = v.getUint16(0x32, true);
  const section = (i: number) => {
    const o = shoff + i * shentsize;
    return { name: v.getUint32(o, true), type: v.getUint32(o + 4, true), offset: v.getUint32(o + 16, true), size: v.getUint32(o + 20, true) };
  };
  const strtab = section(shstrndx);
  const nameOf = (off: number) => {
    let end = strtab.offset + off;
    while (elf[end] !== 0 && end < elf.length) end++;
    return new TextDecoder().decode(elf.subarray(strtab.offset + off, end));
  };
  return Array.from({ length: shnum }, (_, i) => {
    const s = section(i);
    return { name: nameOf(s.name), size: s.size, data: s.type === NOBITS ? new Uint8Array(0) : elf.subarray(s.offset, s.offset + s.size) };
  });
}

/** Contenido de cada sección, por nombre. */
export function elfSections(elf: Uint8Array): Map<string, Uint8Array> {
  return new Map(readSections(elf).map((s) => [s.name, s.data]));
}

export function elfSize(elf: Uint8Array): ProgramSize {
  const sizes = new Map(readSections(elf).map((s) => [s.name, s.size]));
  const get = (n: string) => sizes.get(n) ?? 0;
  return { flash: get('.text') + get('.data'), ram: get('.data') + get('.bss') + get('.noinit') };
}
