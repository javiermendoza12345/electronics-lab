import { invoke, isTauri } from '@tauri-apps/api/core';
import { SerialTimeout, type SerialLink } from './stk500';

/**
 * Dos formas de llegar al puerto USB de un Arduino:
 * - En Chrome y Edge, la Web Serial API (el navegador pide elegir el puerto).
 * - En la versión de escritorio (Tauri), los comandos `serial_*` del lado Rust.
 * Firefox y Safari no tienen ninguna de las dos: allí solo se puede descargar el .hex.
 */
export type SerialSupport = 'desktop' | 'web-serial' | 'none';

/** Lo mínimo de la Web Serial API que se usa (aún no está en lib.dom de TypeScript). */
interface WebSerialPort {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
}
interface WebSerial {
  requestPort(options?: { filters?: { usbVendorId: number }[] }): Promise<WebSerialPort>;
}
const webSerial = (): WebSerial | undefined => (globalThis.navigator as (Navigator & { serial?: WebSerial }) | undefined)?.serial;

export function serialSupport(): SerialSupport {
  if (isTauri()) return 'desktop';
  return webSerial() ? 'web-serial' : 'none';
}

/** Bytes recibidos a la espera de que alguien los lea. */
class ByteQueue {
  private bytes: number[] = [];
  private waiter: (() => void) | null = null;

  push(chunk: Uint8Array): void {
    for (const b of chunk) this.bytes.push(b);
    this.waiter?.();
  }

  clear(): void {
    this.bytes = [];
  }

  async take(n: number, timeoutMs: number): Promise<Uint8Array> {
    const deadline = Date.now() + timeoutMs;
    while (this.bytes.length < n) {
      const left = deadline - Date.now();
      if (left <= 0) throw new SerialTimeout(`Esperaba ${n} bytes y llegaron ${this.bytes.length}.`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        this.waiter = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.waiter = null;
    }
    return Uint8Array.from(this.bytes.splice(0, n));
  }
}

/** Placas USB habituales de Arduino y sus clones (CH340, FTDI, CP210x) para el selector. */
const USB_VENDORS = [0x2341, 0x2a03, 0x1a86, 0x0403, 0x10c4];

/** Puerto elegido en el selector del navegador. Hay que llamarlo desde un clic. */
export async function requestWebSerialLink(): Promise<SerialLink> {
  const serial = webSerial();
  if (!serial) throw new Error('Web Serial no disponible');
  const port = await serial.requestPort({ filters: USB_VENDORS.map((usbVendorId) => ({ usbVendorId })) });
  return new WebSerialLink(port);
}

class WebSerialLink implements SerialLink {
  private readonly queue = new ByteQueue();
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private pump: Promise<void> | null = null;
  private opened = false;

  constructor(private readonly port: WebSerialPort) {}

  async open(baudRate: number): Promise<void> {
    await this.close();
    await this.port.open({ baudRate });
    this.opened = true;
    this.queue.clear();
    const reader = this.port.readable?.getReader();
    if (!reader) throw new Error('El puerto no se puede leer.');
    this.reader = reader;
    this.pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          if (value) this.queue.push(value);
        }
      } catch {
        // Al cerrar, read() falla: es lo esperado.
      } finally {
        reader.releaseLock();
      }
    })();
  }

  async close(): Promise<void> {
    if (!this.opened) return;
    this.opened = false;
    await this.reader?.cancel().catch(() => undefined);
    await this.pump;
    this.reader = null;
    this.pump = null;
    await this.port.close().catch(() => undefined);
  }

  async write(data: Uint8Array): Promise<void> {
    const writer = this.port.writable?.getWriter();
    if (!writer) throw new Error('El puerto no se puede escribir.');
    try {
      await writer.write(data);
    } finally {
      writer.releaseLock();
    }
  }

  read(n: number, timeoutMs: number): Promise<Uint8Array> {
    return this.queue.take(n, timeoutMs);
  }

  async discard(): Promise<void> {
    await new Promise((r) => setTimeout(r, 20));
    this.queue.clear();
  }

  async setResetLines(active: boolean): Promise<void> {
    await this.port.setSignals({ dataTerminalReady: active, requestToSend: active });
  }
}

/** Puerto serie que ve el sistema operativo (solo en la versión de escritorio). */
export interface SystemPort {
  readonly path: string;
  /** Descripción para el usuario: «Arduino Uno (COM3)», «USB Serial (CH340)»… */
  readonly label: string;
  /** Parece un Arduino o un adaptador USB-serie conocido. */
  readonly likelyArduino: boolean;
}

export const listSystemPorts = (): Promise<SystemPort[]> => invoke<SystemPort[]>('serial_ports');

export class DesktopSerialLink implements SerialLink {
  constructor(private readonly path: string) {}

  open(baudRate: number): Promise<void> {
    return invoke('serial_open', { path: this.path, baudRate });
  }

  close(): Promise<void> {
    return invoke('serial_close');
  }

  write(data: Uint8Array): Promise<void> {
    return invoke('serial_write', { data: [...data] });
  }

  async read(n: number, timeoutMs: number): Promise<Uint8Array> {
    const out: number[] = [];
    const deadline = Date.now() + timeoutMs;
    while (out.length < n) {
      const left = deadline - Date.now();
      if (left <= 0) throw new SerialTimeout(`Esperaba ${n} bytes y llegaron ${out.length}.`);
      out.push(...(await invoke<number[]>('serial_read', { max: n - out.length, timeoutMs: left })));
    }
    return Uint8Array.from(out);
  }

  discard(): Promise<void> {
    return invoke('serial_clear');
  }

  setResetLines(active: boolean): Promise<void> {
    return invoke('serial_signals', { dtr: active, rts: active });
  }
}
