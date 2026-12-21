import { EmscriptenToolHost, Sysroot, type CompileTarget, type EmscriptenFactory, type ToolName } from '@elab/arduino/compiler';
import { fetchGzip } from '../fetch-gzip';
import { AVR_GCC_VERSION } from './protocol';

/** Programas y sysroot del compilador servidos en `base`. */
export function createToolchain(root: URL): { readonly host: EmscriptenToolHost; readonly sysroot: (target: CompileTarget) => Promise<Sysroot> } {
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
    return { factory: mod.default, wasm: await WebAssembly.compile(bytes) };
  });
  /** Descarga única: si falla, el siguiente uso lo intenta de nuevo. */
  const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
    let value: Promise<T> | null = null;
    return () => {
      if (value) return value;
      const loading = load();
      value = loading;
      loading.catch(() => (value = null));
      return loading;
    };
  };
  const uno = once(async () => Sysroot.fromTar(await fetchGzip(at('sysroot.tar.gzip'))));
  const attiny = once(async () => {
    const [base, overlay] = await Promise.all([uno(), fetchGzip(at('sysroot-attiny85.tar.gzip'))]);
    return base.extend(overlay);
  });
  return { host, sysroot: (target) => (target === 'attiny85' ? attiny() : uno()) };
}
