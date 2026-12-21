import type { DebugInfo } from '../debug-info.js';
import { parseDiagnostics, type CompileDiagnostic } from './diagnostics.js';
import { readDebugInfo } from './dwarf.js';
import { elfSize, type ProgramSize } from './elf.js';
import { prepareSketch } from './sketch.js';
import { untar } from './tar.js';

/** Programas de la cadena avr-gcc compilados a WebAssembly. */
export type ToolName = 'cc1plus' | 'as' | 'ld' | 'objcopy';

export interface ToolRun {
  readonly exitCode: number;
  /** stdout y stderr juntos, en orden. */
  readonly output: string;
  /** Los archivos de `outputs` que el programa escribió. */
  readonly files: ReadonlyMap<string, Uint8Array>;
}

/**
 * Ejecuta un programa en una instancia nueva (GCC guarda estado global entre ejecuciones) con
 * los archivos dados en su sistema de archivos en memoria.
 */
export interface ToolHost {
  run(tool: ToolName, args: readonly string[], inputs: ReadonlyMap<string, Uint8Array>, outputs: readonly string[]): Promise<ToolRun>;
}

export interface LibraryInfo {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly source: string;
  /** Cabeceras relativas a la carpeta de la biblioteca. */
  readonly headers: readonly string[];
  readonly archive: string | null;
  readonly depends: readonly string[];
}

export interface SysrootManifest {
  readonly format: number;
  readonly core: string;
  readonly compiler: string;
  readonly libraries: readonly LibraryInfo[];
}

/** Cabeceras, bibliotecas y núcleo de Arduino (sysroot.tar.gzip descomprimido). */
export class Sysroot {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly manifest: SysrootManifest;
  readonly #headers: ReadonlyMap<string, Uint8Array>;

  constructor(files: ReadonlyMap<string, Uint8Array>) {
    this.files = files;
    const m = files.get('manifest.json');
    if (!m) throw new Error('Falta manifest.json en el sysroot');
    this.manifest = JSON.parse(new TextDecoder().decode(m)) as SysrootManifest;
    this.#headers = new Map([...files].filter(([p]) => p.endsWith('.h')).map(([p, d]) => [`${SYSROOT}/${p}`, d]));
  }

  static fromTar(tar: Uint8Array): Sysroot {
    return new Sysroot(new Map(untar(tar).map((e) => [e.path, e.data])));
  }

  /**
   * Sysroot de otro microcontrolador: las cabeceras comunes de este con los archivos de
   * `overlay` encima. Las bibliotecas de Arduino son solo las del nuevo.
   */
  extend(overlay: Uint8Array): Sysroot {
    const common = [...this.files].filter(([p]) => !p.startsWith('arduino/libraries/') && !p.endsWith('.a'));
    return new Sysroot(new Map([...common, ...untar(overlay).map((e): [string, Uint8Array] => [e.path, e.data])]));
  }

  get headers(): ReadonlyMap<string, Uint8Array> {
    return this.#headers;
  }

  /** Bibliotecas que proporcionan las cabeceras incluidas, con sus dependencias. */
  librariesFor(includes: readonly string[]): LibraryInfo[] {
    const byName = new Map(this.manifest.libraries.map((l) => [l.name, l]));
    const chosen = new Map<string, LibraryInfo>();
    const add = (lib: LibraryInfo) => {
      if (chosen.has(lib.name)) return;
      chosen.set(lib.name, lib);
      for (const d of lib.depends) {
        const dep = byName.get(d);
        if (dep) add(dep);
      }
    };
    for (const inc of includes) {
      const lib = this.manifest.libraries.find((l) => l.headers.includes(inc));
      if (lib) add(lib);
    }
    return [...chosen.values()];
  }
}

const SYSROOT = '/sysroot';
const WORK = '/work';
const FILE = 'sketch.ino';

export type CompileTarget = 'atmega328p' | 'attiny85';

interface TargetSpec {
  /** Familia del núcleo AVR: elige instrucciones, bibliotecas y guion del enlazador. */
  readonly arch: string;
  readonly defines: readonly string[];
  /** Comienzo de la SRAM en el espacio de direcciones del enlazador. */
  readonly data: string;
}

const TARGETS: Readonly<Record<CompileTarget, TargetSpec>> = {
  // Opciones del IDE de Arduino 1.8 para el Uno/Nano (arduino:avr 1.8.6), sin LTO.
  atmega328p: {
    arch: 'avr5',
    defines: ['-D__AVR_ATmega328P__', '-D__AVR_DEVICE_NAME__=atmega328p', '-DF_CPU=16000000L', '-DARDUINO=10819', '-DARDUINO_AVR_UNO', '-DARDUINO_ARCH_AVR'],
    data: '0x800100',
  },
  attiny85: {
    arch: 'avr25',
    defines: ['-D__AVR_ATtiny85__', '-D__AVR_DEVICE_NAME__=attiny85', '-DF_CPU=8000000L', '-DARDUINO=10819', '-DARDUINO_AVR_ATTINYX5', '-DARDUINO_ARCH_AVR'],
    data: '0x800060',
  },
};

/**
 * Para depurar: el sketch sin optimizar, con código para cada línea y todas sus variables en
 * memoria, y tablas DWARF. El núcleo y las bibliotecas siguen optimizados. El sketch ocupa más
 * y va más despacio que el normal.
 */
const DEBUG_FLAGS = ['-O0', '-gdwarf-4'];
const CXXFLAGS = [
  '-w',
  '-std=gnu++11',
  '-fpermissive',
  '-fno-exceptions',
  '-ffunction-sections',
  '-fdata-sections',
  '-fno-threadsafe-statics',
  '-Wno-error=narrowing',
  '-mn-flash=1',
  '-mno-skip-bug',
  '-fno-rtti',
  '-fno-enforce-eh-specs',
  '-fdiagnostics-color=never',
];

export type CompileStage = 'compile' | 'assemble' | 'link' | 'hex';

export type CompileResult =
  | {
      readonly ok: true;
      readonly hex: string;
      readonly size: ProgramSize;
      readonly libraries: readonly string[];
      readonly warnings: readonly CompileDiagnostic[];
      readonly log: string;
      /** Solo si se pidió compilar para depurar. */
      readonly debug?: DebugInfo;
    }
  | { readonly ok: false; readonly stage: CompileStage; readonly diagnostics: readonly CompileDiagnostic[]; readonly log: string };

export interface CompileOptions {
  readonly onStage?: (stage: CompileStage) => void;
  readonly target?: CompileTarget;
  readonly debug?: boolean;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

/** Compila un sketch de Arduino (un .ino) y devuelve el Intel HEX. El sysroot es el del microcontrolador elegido. */
export async function compileSketch(source: string, host: ToolHost, sysroot: Sysroot, options: CompileOptions = {}): Promise<CompileResult> {
  const mcu = options.target ?? 'atmega328p';
  const target = TARGETS[mcu];
  const prepared = prepareSketch(source, FILE);
  const libs = sysroot.librariesFor(prepared.includes);
  const libDir = (l: LibraryInfo) => `${SYSROOT}/arduino/libraries/${l.name}`;
  let log = '';
  const fail = (stage: CompileStage, output: string): CompileResult => {
    const diagnostics = parseDiagnostics(output, FILE, mcu);
    return {
      ok: false,
      stage,
      diagnostics: diagnostics.length > 0 ? diagnostics : [{ severity: 'error', line: 0, column: 0, message: output.trim() || `Falló el paso «${stage}»` }],
      log: log + output,
    };
  };

  options.onStage?.('compile');
  const cpp = `${WORK}/${FILE}.cpp`;
  const asm = `${WORK}/sketch.s`;
  const cc = await host.run(
    'cc1plus',
    [
      '-quiet',
      '-nostdinc',
      '-isystem',
      `${SYSROOT}/gcc/include`,
      '-isystem',
      `${SYSROOT}/gcc/include-fixed`,
      '-isystem',
      `${SYSROOT}/avr/include`,
      '-I',
      `${SYSROOT}/arduino/core`,
      ...libs.flatMap((l) => ['-I', libDir(l)]),
      '-imultilib',
      target.arch,
      ...target.defines,
      cpp,
      '-dumpbase',
      `${FILE}.cpp`,
      `-mmcu=${target.arch}`,
      '-auxbase-strip',
      `${WORK}/sketch.o`,
      ...(options.debug ? DEBUG_FLAGS : ['-Os']),
      ...CXXFLAGS,
      '-o',
      asm,
    ],
    new Map([...sysroot.headers, [cpp, enc.encode(prepared.cpp)]]),
    [asm],
  );
  log += cc.output;
  const asmText = cc.files.get(asm);
  if (cc.exitCode !== 0 || !asmText) return fail('compile', cc.output);
  const warnings = parseDiagnostics(cc.output, FILE).filter((d) => d.severity === 'warning');

  options.onStage?.('assemble');
  const obj = `${WORK}/sketch.o`;
  const as = await host.run('as', [`-mmcu=${target.arch}`, '-mno-skip-bug', '-o', obj, asm], new Map([[asm, asmText]]), [obj]);
  log += as.output;
  const objData = as.files.get(obj);
  if (as.exitCode !== 0 || !objData) return fail('assemble', as.output);

  options.onStage?.('link');
  const elf = `${WORK}/sketch.elf`;
  const lib = (p: string) => `${SYSROOT}/${p}`;
  const linkInputs = new Map<string, Uint8Array>([[obj, objData]]);
  const need = (p: string) => {
    const data = sysroot.files.get(p);
    if (!data) throw new Error(`Falta ${p} en el sysroot`);
    linkInputs.set(lib(p), data);
    return lib(p);
  };
  for (const p of ['lib/libgcc.a', 'lib/libc.a', 'lib/libm.a', `lib/lib${mcu}.a`]) need(p);
  const archives = libs.filter((l) => l.archive !== null).map((l) => need(`arduino/libraries/${l.name}/${l.archive ?? ''}`));
  const ld = await host.run(
    'ld',
    [
      `-m${target.arch}`,
      '-T',
      need(`lib/${target.arch}.xn`),
      '-Tdata',
      target.data,
      '-o',
      elf,
      need(`lib/crt${mcu}.o`),
      `-L${SYSROOT}/lib`,
      '--gc-sections',
      obj,
      '--start-group',
      ...archives,
      need('arduino/core.a'),
      '--end-group',
      '-lm',
      '--start-group',
      '-lgcc',
      '-lm',
      '-lc',
      `-l${mcu}`,
      '--end-group',
    ],
    linkInputs,
    [elf],
  );
  log += ld.output;
  const elfData = ld.files.get(elf);
  if (ld.exitCode !== 0 || !elfData) return fail('link', ld.output);

  options.onStage?.('hex');
  const hexPath = `${WORK}/sketch.hex`;
  const oc = await host.run('objcopy', ['-O', 'ihex', '-R', '.eeprom', elf, hexPath], new Map([[elf, elfData]]), [hexPath]);
  log += oc.output;
  const hex = oc.files.get(hexPath);
  if (oc.exitCode !== 0 || !hex) return fail('hex', oc.output);

  const debug = options.debug ? readDebugInfo(elfData, FILE) : null;
  return { ok: true, hex: dec.decode(hex), size: elfSize(elfData), libraries: libs.map((l) => l.name), warnings, log, ...(debug ? { debug } : {}) };
}
