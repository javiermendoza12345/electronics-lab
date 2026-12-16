import type { ToolHost, ToolName, ToolRun } from './toolchain.js';

/** Lo que usamos de un módulo Emscripten (MODULARIZE + EXPORT_ES6, con FS y callMain). */
export interface EmscriptenModule {
  readonly FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    analyzePath(path: string): { exists: boolean };
  };
  callMain(args: string[]): number | undefined;
}

export type EmscriptenFactory = (options: Record<string, unknown>) => Promise<EmscriptenModule>;

/** Programa listo para instanciar: la fábrica JS y el módulo WebAssembly ya compilado. */
export interface ToolBinary {
  readonly factory: EmscriptenFactory;
  readonly wasm: WebAssembly.Module;
}

function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

/**
 * Ejecuta los programas Emscripten: el .wasm se compila una vez y cada ejecución crea una
 * instancia nueva con su propio sistema de archivos en memoria.
 */
export class EmscriptenToolHost implements ToolHost {
  readonly #load: (tool: ToolName) => Promise<ToolBinary>;
  readonly #binaries = new Map<ToolName, Promise<ToolBinary>>();

  constructor(load: (tool: ToolName) => Promise<ToolBinary>) {
    this.#load = load;
  }

  /** Descarga y compila un programa sin ejecutarlo (para tenerlo listo antes de compilar). */
  binary(tool: ToolName): Promise<ToolBinary> {
    let b = this.#binaries.get(tool);
    if (!b) {
      b = this.#load(tool);
      b.catch(() => this.#binaries.delete(tool));
      this.#binaries.set(tool, b);
    }
    return b;
  }

  async run(tool: ToolName, args: readonly string[], inputs: ReadonlyMap<string, Uint8Array>, outputs: readonly string[]): Promise<ToolRun> {
    const bin = await this.binary(tool);
    let output = '';
    const mod = await bin.factory({
      thisProgram: tool,
      print: (s: string) => {
        output += `${s}\n`;
      },
      printErr: (s: string) => {
        output += `${s}\n`;
      },
      instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => {
        void WebAssembly.instantiate(bin.wasm, imports).then((instance) => done(instance, bin.wasm));
        return {};
      },
    });
    const dirs = new Set<string>();
    for (const [path, data] of inputs) {
      const d = dirname(path);
      if (!dirs.has(d)) {
        mod.FS.mkdirTree(d);
        dirs.add(d);
      }
      mod.FS.writeFile(path, data);
    }
    for (const path of outputs) mod.FS.mkdirTree(dirname(path));
    let exitCode: number;
    try {
      exitCode = mod.callMain([...args]) ?? 0;
    } catch (e) {
      // exit() de un programa Emscripten llega como ExitStatus; cualquier otra cosa es un fallo del programa.
      const status = (e as { name?: string; status?: number }).status;
      if ((e as { name?: string }).name === 'ExitStatus' && typeof status === 'number') exitCode = status;
      else {
        exitCode = 1;
        output += `${tool}: ${String(e)}\n`;
      }
    }
    const files = new Map<string, Uint8Array>();
    for (const path of outputs) if (mod.FS.analyzePath(path).exists) files.set(path, mod.FS.readFile(path));
    return { exitCode, output, files };
  }
}
