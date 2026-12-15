/** Error de formato en un archivo Intel HEX, con la línea donde está. */
export class HexError extends Error {
  override readonly name = 'HexError';
  constructor(
    message: string,
    readonly line: number,
  ) {
    super(line > 0 ? `Línea ${line}: ${message}` : message);
  }
}

/** Bytes de un registro (sin los dos puntos) tras comprobar formato, longitud y suma. */
function recordBytes(raw: string, n: number): Uint8Array {
  if (!/^:[0-9A-Fa-f]+$/.test(raw) || raw.length % 2 === 0 || raw.length < 11) {
    throw new HexError('no es un registro Intel HEX válido.', n);
  }
  const bytes = new Uint8Array((raw.length - 1) / 2);
  for (let b = 0; b < bytes.length; b++) bytes[b] = Number.parseInt(raw.slice(1 + 2 * b, 3 + 2 * b), 16);
  if (bytes.length !== (bytes[0] ?? 0) + 5) throw new HexError('la longitud del registro no coincide.', n);
  if (bytes.reduce((acc, v) => (acc + v) & 0xff, 0) !== 0) throw new HexError('suma de comprobación incorrecta.', n);
  return bytes;
}

const word = (data: Uint8Array): number => ((data[0] ?? 0) << 8) | (data[1] ?? 0);

/**
 * Lee un programa en formato Intel HEX (el que genera el IDE de Arduino) y devuelve la
 * imagen de la memoria flash. Comprueba la suma de cada registro y que el programa quepa.
 */
export function parseIntelHex(text: string, flashBytes: number): Uint8Array {
  const flash = new Uint8Array(flashBytes);
  let base = 0;
  let ended = false;
  let wrote = false;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = (lines[i] ?? '').trim();
    const n = i + 1;
    if (raw === '') continue;
    if (ended) throw new HexError('hay datos después del registro de fin.', n);
    const bytes = recordBytes(raw, n);
    const count = bytes[0] ?? 0;
    const address = word(bytes.subarray(1, 3));
    const type = bytes[3];
    const data = bytes.subarray(4, 4 + count);
    switch (type) {
      case 0x00: {
        const at = base + address;
        if (at + count > flashBytes) throw new HexError(`el programa no cabe en la flash (${flashBytes} bytes).`, n);
        flash.set(data, at);
        wrote = true;
        break;
      }
      case 0x01:
        ended = true;
        break;
      case 0x02:
        base = word(data) * 16;
        break;
      case 0x04:
        base = word(data) << 16;
        break;
      case 0x03:
      case 0x05:
        break; // Dirección de inicio: el AVR siempre arranca en 0.
      default:
        throw new HexError(`tipo de registro desconocido (${String(type)}).`, n);
    }
  }
  if (!ended) throw new HexError('falta el registro de fin (:00000001FF); el archivo está incompleto.', 0);
  if (!wrote) throw new HexError('el archivo no contiene ningún dato de programa.', 0);
  return flash;
}
