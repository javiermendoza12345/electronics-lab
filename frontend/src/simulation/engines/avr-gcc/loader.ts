import { EmscriptenToolHost, Sysroot, type EmscriptenFactory, type ToolName } from '@elab/arduino/compiler';
import { AVR_GCC_VERSION } from './protocol';

/**
 * Descarga un recurso publicado ya comprimido con gzip (los .wasm y el sysroot). Según el
 * servidor llega tal cual o ya descomprimido por el navegador (Content-Encoding): se mira la
 * firma de gzip para saber si falta descomprimirlo.
 */
async function fetchGzip(url: URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar ${url.pathname} (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Programas y sysroot del compilador servidos en `base`. */
export function createToolchain(root: URL): { readonly host: EmscriptenToolHost; readonly sysroot: () => Promise<Sysroot> } {
  const at = (file: string) => {
    const u = new URL(file, root);
    u.searchParams.set('v', AVR_GCC_VERSION);
    return u;
  };
  const host = new EmscriptenToolHost(async (tool: ToolName) => {
    const [mod, bytes] = await Promise.all([
      import(/* @vite-ignore */ at(`${tool}.mjs`).href) as Promise<{ default: EmscriptenFactory }>,
      fetchGzip(at(`${tool}.wasm.gzip`)),
    ]);
    return { factory: mod.default, wasm: await WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>) };
  });
  let sysroot: Promise<Sysroot> | null = null;
  return {
    host,
    sysroot: () => {
      sysroot ??= fetchGzip(at('sysroot.tar.gzip')).then((tar) => Sysroot.fromTar(tar));
      sysroot.catch(() => {
        sysroot = null;
      });
      return sysroot;
    },
  };
}
