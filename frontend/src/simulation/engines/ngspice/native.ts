import type { RawVector } from '@elab/analog';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { spiceErrors } from './messages';

/**
 * ngspice nativo de la versión de escritorio: el mismo simulador que en WebAssembly, como
 * programa aparte que lanza el lado Rust (`desktop/src-tauri/src/spice.rs`). No tiene los
 * límites de memoria y de puntos del navegador.
 */
export interface NativeSpice {
  /** ¿Lo incluye esta instalación? */
  available(): Promise<boolean>;
  /** Simula la netlist; lanza un {@link NativeSpiceError} si ngspice no la completa. */
  run(netlist: string): Promise<Readonly<Record<string, RawVector>>>;
  stop(): void;
}

export class NativeSpiceError extends Error {
  override readonly name = 'NativeSpiceError';
}

/** El ngspice nativo, o null en el navegador. */
export function desktopSpice(): NativeSpice | null {
  if (!isTauri()) return null;
  let known: Promise<boolean> | null = null;
  return {
    available: () => (known ??= invoke<boolean>('ngspice_available').catch(() => false)),
    run: async (netlist) => {
      const reply = await invoke<ArrayBuffer>('ngspice_run', { netlist }).catch((e: unknown) => {
        throw new NativeSpiceError(String(e));
      });
      return parseReply(reply);
    },
    stop: () => void invoke('ngspice_stop').catch(() => undefined),
  };
}

/** Respuesta del lado Rust: longitud del registro (uint32), registro y archivo «raw». */
export function parseReply(reply: ArrayBuffer): Readonly<Record<string, RawVector>> {
  const logLength = new DataView(reply).getUint32(0, true);
  const log = new TextDecoder().decode(new Uint8Array(reply, 4, logLength));
  const errors = spiceErrors(log.split(/\r?\n/));
  if (errors.length > 0) throw new NativeSpiceError(errors.join('\n'));
  if (reply.byteLength <= 4 + logLength) throw new NativeSpiceError(log.trim() || 'ngspice no generó resultados.');
  return parseRaw(reply, 4 + logLength);
}

const MARK = /Binary:\r?\n/;
/** De sobra para la cabecera: título, fecha y una línea por vector. */
const MAX_HEADER = 1_000_000;

/**
 * Lee un archivo de resultados binario de ngspice. Los vectores se llaman igual que en la
 * API compartida (el motor WASM): `v(out)` es `out` e `i(v1)` es `v1#branch`.
 */
export function parseRaw(buffer: ArrayBuffer, start = 0): Readonly<Record<string, RawVector>> {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buffer, start, Math.min(MAX_HEADER, buffer.byteLength - start)));
  const mark = MARK.exec(head);
  if (!mark) throw new NativeSpiceError('El archivo de resultados de ngspice no se reconoce.');
  const header = head.slice(0, mark.index);
  const field = (name: string): string => new RegExp(`^\\s*${name}:\\s*(.*)$`, 'm').exec(header)?.[1]?.trim() ?? '';
  const variables = Number(field('No\\. Variables'));
  const points = Number(field('No\\. Points'));
  const complex = field('Flags').split(/\s+/).includes('complex');
  const names = [...header.slice(header.search(/^Variables:/m)).matchAll(/^\s*\d+\s+(\S+)\s+\S+/gm)].map((m) => vectorName(m[1] ?? ''));
  const stride = complex ? 2 : 1;
  const from = start + mark.index + mark[0].length;
  const total = variables * points * stride;
  if (!(points > 0) || names.length !== variables || buffer.byteLength - from < total * 8) throw new NativeSpiceError('El archivo de resultados de ngspice está incompleto.');

  // Los números no empiezan en un múltiplo de 8 bytes: hay que copiarlos para verlos como Float64.
  const data = new Float64Array(buffer.slice(from, from + total * 8));
  const row = variables * stride;
  const column = (offset: number): Float64Array => {
    const out = new Float64Array(points);
    for (let i = 0, k = offset; i < points; i++, k += row) out[i] = data[k] ?? Number.NaN;
    return out;
  };
  return Object.fromEntries(names.map((name, i) => [name, complex ? { real: column(2 * i), imag: column(2 * i + 1) } : { real: column(i) }]));
}

function vectorName(raw: string): string {
  const name = raw.toLowerCase();
  const inner = /^([vi])\((.*)\)$/.exec(name);
  if (!inner) return name;
  return inner[1] === 'i' ? `${inner[2]}#branch` : (inner[2] ?? name);
}
