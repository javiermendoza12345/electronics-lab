import { t } from '../app/i18n';

/**
 * Subida de un programa a un Arduino real por el puerto serie, con el protocolo STK500 v1
 * que entienden los cargadores de arranque del Uno (optiboot) y del Nano. Es lo mismo que
 * hace avrdude desde el IDE de Arduino: reiniciar la placa con DTR/RTS, sincronizar,
 * comprobar la firma del microcontrolador, escribir la flash página a página y verificarla.
 *
 * No sabe nada del navegador ni de Tauri: habla con un `SerialLink` (ver serial-link.ts).
 */
export interface SerialLink {
  /** Abre el puerto a la velocidad pedida (cierra antes si ya estaba abierto). */
  open(baudRate: number): Promise<void>;
  close(): Promise<void>;
  write(data: Uint8Array): Promise<void>;
  /** Exactamente `n` bytes; falla con `SerialTimeout` si no llegan a tiempo. */
  read(n: number, timeoutMs: number): Promise<Uint8Array>;
  /** Descarta lo que haya llegado y no se haya leído. */
  discard(): Promise<void>;
  /** Activa (true) o suelta las líneas DTR y RTS; al activarlas se reinicia la placa. */
  setResetLines(active: boolean): Promise<void>;
}

export class SerialTimeout extends Error {
  override readonly name = 'SerialTimeout';
}

export class UploadError extends Error {
  override readonly name = 'UploadError';
}

const STK = {
  OK: 0x10,
  INSYNC: 0x14,
  EOP: 0x20,
  GET_SYNC: 0x30,
  ENTER_PROGMODE: 0x50,
  LEAVE_PROGMODE: 0x51,
  LOAD_ADDRESS: 0x55,
  PROG_PAGE: 0x64,
  READ_PAGE: 0x74,
  READ_SIGN: 0x75,
} as const;

/** ATmega328P: el micro del Uno y del Nano. */
export const ATMEGA328P = { signature: [0x1e, 0x95, 0x0f], pageSize: 128, flashBytes: 32 * 1024, bootloaderBytes: 512 } as const;

/** Velocidades a probar: optiboot (Uno, Nano nuevo) y el cargador antiguo del Nano. */
export const BOOTLOADER_BAUDS = [115200, 57600] as const;

export type UploadStage = 'connecting' | 'writing' | 'verifying' | 'done';

export interface UploadProgress {
  readonly stage: UploadStage;
  /** Bytes escritos o verificados hasta ahora. */
  readonly done: number;
  readonly total: number;
  readonly baudRate?: number;
}

export interface UploadOptions {
  readonly onProgress?: (p: UploadProgress) => void;
  readonly bauds?: readonly number[];
  /** Espera entre pasos; en las pruebas no hace falta esperar de verdad. */
  readonly sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const hex2 = (b: number) => `0x${b.toString(16).padStart(2, '0').toUpperCase()}`;

/**
 * Imagen que se escribe: del byte 0 al último que usa el programa, redondeado a páginas.
 * Solo cuenta los registros de datos del Intel HEX, así no se escribe la flash vacía.
 */
export function flashImage(hex: string, page = ATMEGA328P.pageSize, flashBytes = ATMEGA328P.flashBytes): Uint8Array {
  const image = new Uint8Array(flashBytes).fill(0xff);
  let base = 0;
  let end = 0;
  for (const line of hex.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw.startsWith(':') || raw.length < 11) continue;
    const bytes = Uint8Array.from(raw.slice(1).match(/../g) ?? [], (h) => Number.parseInt(h, 16));
    const count = bytes[0] ?? 0;
    const address = ((bytes[1] ?? 0) << 8) | (bytes[2] ?? 0);
    const type = bytes[3];
    const data = bytes.subarray(4, 4 + count);
    if (type === 0x00) {
      const at = base + address;
      if (at + count > flashBytes) throw new UploadError(t('El programa no cabe en la flash ({0} bytes).', { 0: flashBytes }));
      image.set(data, at);
      end = Math.max(end, at + count);
    } else if (type === 0x02) base = (((data[0] ?? 0) << 8) | (data[1] ?? 0)) * 16;
    else if (type === 0x04) base = (((data[0] ?? 0) << 8) | (data[1] ?? 0)) << 16;
  }
  if (end === 0) throw new UploadError(t('El archivo .hex no tiene datos que escribir.'));
  return image.slice(0, Math.ceil(end / page) * page);
}

/** Envía una orden y comprueba la respuesta INSYNC … OK; devuelve los bytes de en medio. */
async function command(link: SerialLink, bytes: readonly number[], answer = 0, timeoutMs = 500): Promise<Uint8Array> {
  await link.write(Uint8Array.from([...bytes, STK.EOP]));
  const head = await link.read(1, timeoutMs);
  if (head[0] !== STK.INSYNC) throw new UploadError(t('La placa respondió {0} en vez de estar sincronizada.', { 0: hex2(head[0] ?? 0) }));
  const body = answer > 0 ? await link.read(answer, timeoutMs) : new Uint8Array();
  const tail = await link.read(1, timeoutMs);
  if (tail[0] !== STK.OK) throw new UploadError(t('La placa no confirmó la orden {0}.', { 0: hex2(bytes[0] ?? 0) }));
  return body;
}

/** Reinicia la placa y espera a su cargador de arranque. true si responde a esta velocidad. */
async function connect(link: SerialLink, baudRate: number, sleep: (ms: number) => Promise<void>): Promise<boolean> {
  await link.open(baudRate);
  // Como avrdude: soltar DTR/RTS, esperar, activarlas (el condensador de la placa da el
  // pulso de reset) y dar tiempo a que arranque el cargador.
  await link.setResetLines(false);
  await sleep(250);
  await link.setResetLines(true);
  await sleep(50);
  await link.discard();
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await link.write(Uint8Array.of(STK.GET_SYNC, STK.EOP));
      const r = await link.read(2, 200);
      if (r[0] === STK.INSYNC && r[1] === STK.OK) return true;
    } catch (e) {
      if (!(e instanceof SerialTimeout)) throw e;
    }
    await link.discard();
  }
  return false;
}

/** Sube `image` (ver `flashImage`) a un ATmega328P y la verifica leyéndola de vuelta. */
export async function uploadStk500(link: SerialLink, image: Uint8Array, options: UploadOptions = {}): Promise<void> {
  const { onProgress, bauds = BOOTLOADER_BAUDS, sleep = realSleep } = options;
  const { pageSize, signature, flashBytes, bootloaderBytes } = ATMEGA328P;
  if (image.length % pageSize !== 0) throw new UploadError(t('La imagen debe ocupar páginas completas de {0} bytes.', { 0: pageSize }));
  if (image.length > flashBytes - bootloaderBytes) throw new UploadError(t('El programa ocupa {0} bytes y en la placa caben {1} (el resto es el cargador de arranque).', { 0: image.length, 1: flashBytes - bootloaderBytes }));
  const total = image.length;
  onProgress?.({ stage: 'connecting', done: 0, total });

  let baudRate: number | undefined;
  try {
    for (const b of bauds) {
      if (await connect(link, b, sleep)) {
        baudRate = b;
        break;
      }
    }
    if (baudRate === undefined) {
      throw new UploadError(t('La placa no responde. Comprueba que es un Arduino Uno o Nano, que el puerto es el correcto y que ningún otro programa (el monitor serie del IDE, por ejemplo) lo está usando.'));
    }

    const sig = await command(link, [STK.READ_SIGN], 3);
    if (!signature.every((v, i) => sig[i] === v)) {
      throw new UploadError(t('La placa tiene otro microcontrolador (firma {0}); solo se admite el ATmega328P del Uno y el Nano.', { 0: [...sig].map(hex2).join(' ') }));
    }
    await command(link, [STK.ENTER_PROGMODE]);

    const loadAddress = (byteAddress: number) => command(link, [STK.LOAD_ADDRESS, (byteAddress >> 1) & 0xff, (byteAddress >> 9) & 0xff]);
    for (let at = 0; at < total; at += pageSize) {
      await loadAddress(at);
      await command(link, [STK.PROG_PAGE, pageSize >> 8, pageSize & 0xff, 0x46, ...image.subarray(at, at + pageSize)], 0, 1000);
      onProgress?.({ stage: 'writing', done: at + pageSize, total, baudRate });
    }
    for (let at = 0; at < total; at += pageSize) {
      await loadAddress(at);
      const read = await command(link, [STK.READ_PAGE, pageSize >> 8, pageSize & 0xff, 0x46], pageSize, 1000);
      const bad = read.findIndex((v, i) => v !== image[at + i]);
      if (bad >= 0) throw new UploadError(t('La verificación falló en la dirección {0}: la flash no guardó lo escrito.', { 0: `0x${(at + bad).toString(16)}` }));
      onProgress?.({ stage: 'verifying', done: at + pageSize, total, baudRate });
    }
    await command(link, [STK.LEAVE_PROGMODE]);
    onProgress?.({ stage: 'done', done: total, total, baudRate });
  } catch (e) {
    if (e instanceof SerialTimeout) throw new UploadError(t('La placa dejó de responder a mitad de la subida. Vuelve a intentarlo; si se repite, desconecta y conecta el cable USB.'));
    throw e;
  } finally {
    await link.close().catch(() => undefined);
  }
}
