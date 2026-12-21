import { MicroPythonVm, type MicroPythonFactory } from '@elab/arduino';
import { fetchGzip } from '../fetch-gzip';
import { MICROPYTHON_VERSION } from './protocol';

/** Crea un intérprete nuevo para una placa. */
export type MicroPythonLoader = (board: string) => Promise<MicroPythonVm>;

/** Intérpretes de MicroPython con el WebAssembly servido en `root`, que se descarga una sola vez. */
export function createMicroPythonLoader(root: URL): MicroPythonLoader {
  const at = (file: string) => {
    const u = new URL(file, root);
    u.searchParams.set('v', MICROPYTHON_VERSION);
    return u;
  };
  let engine: Promise<readonly [MicroPythonFactory, WebAssembly.Module]> | null = null;
  const load = async () => {
    const [mod, bytes] = await Promise.all([import(/* @vite-ignore */ at('micropython.mjs').href) as Promise<{ default: MicroPythonFactory }>, fetchGzip(at('micropython.wasm.gzip'))]);
    return [mod.default, await WebAssembly.compile(bytes)] as const;
  };
  return async (board) => {
    engine ??= load();
    try {
      const [factory, wasm] = await engine;
      return await MicroPythonVm.create(factory, wasm, board);
    } catch (e) {
      engine = null;
      throw e;
    }
  };
}
