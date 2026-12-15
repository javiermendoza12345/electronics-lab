import type { Diagnostic } from '@elab/netlist';
import { toAsyncIterable } from '../../core/async-iterable';
import type { InitOptions, RunRequest, SimulationEngine, SimulationEvent } from '../../core/engine';
import type { NgspiceFactory, NgspiceModule } from './ngspice-module';

/** Un vector de resultado de ngspice: `v(out)`, `i(v1)`, `time`, `frequency`... */
export interface SpiceVector {
  readonly name: string;
  /** Parte real (o valor, si el vector es real). */
  readonly real: Float64Array;
  /** Parte imaginaria; solo en análisis AC. */
  readonly imag?: Float64Array;
}

export interface SpiceResult {
  /** Nombre del plot de ngspice, por ejemplo 'op1', 'tran1', 'ac1'. */
  readonly plot: string;
  readonly vectors: Readonly<Record<string, SpiceVector>>;
}

/** Entrada del motor: netlist SPICE completa, incluida la línea de análisis y `.end`. */
export interface SpiceInput {
  readonly netlist: string;
}

// Disposición de `struct vector_info` en wasm32 (punteros e int de 4 bytes).
const VI = { name: 0, type: 4, flags: 8, realdata: 12, compdata: 16, length: 20 } as const;
const VF_COMPLEX = 1 << 1;

/** Mensajes de stderr propios del entorno WASM que no indican un problema del circuito. */
const BENIGN_STDERR = [/can't find the initialization file spinit/i, /fopen\("\/proc\//i];
/**
 * Mensajes de stderr que invalidan el resultado. Incluye las líneas que ngspice
 * "ignora" al cargar: un elemento ignorado en silencio daría un resultado falso.
 */
const FATAL_STDERR = /error|fatal|aborted|ignored|not a valid|unknown|could not|cannot|timestep too small|singular|no convergence|not found/i;

/** Comandos de control permitidos dentro de la netlist; todo lo demás se rechaza. */
const ALLOWED_DOT = new Set(['.title', '.end', '.op', '.tran', '.ac', '.dc', '.model', '.param', '.ic', '.nodeset', '.options', '.option', '.subckt', '.ends', '.func', '.temp', '.global']);

/**
 * Motor analógico basado en ngspice compilado a WebAssembly. Usa la API compartida
 * de ngspice en modo síncrono (un solo hilo) dentro de un Worker.
 */
export class NgspiceEngine implements SimulationEngine<SpiceInput, SpiceResult> {
  readonly #factory: NgspiceFactory;
  #mod: NgspiceModule | null = null;
  #log: { stream: 'stdout' | 'stderr'; text: string }[] = [];
  #errors: string[] = [];
  #maxPoints = Number.POSITIVE_INFINITY;
  #exited = false;
  #loaded = false;

  constructor(factory: NgspiceFactory) {
    this.#factory = factory;
  }

  async init(options: InitOptions): Promise<void> {
    if (this.#mod) return;
    this.#maxPoints = options.limits.maxPoints;
    const wasmUrl = options.wasmUrl;
    const mod = await this.#factory(
      wasmUrl ? { locateFile: (path) => (path.endsWith('.wasm') ? wasmUrl : path) } : {},
    );

    // Las funciones de retorno de ngspice devuelven int; 0 significa "procesado".
    const sendChar = mod.addFunction((ptr: number) => {
      this.#onOutput(mod.UTF8ToString(ptr));
      return 0;
    }, 'iiii');
    const sendStat = mod.addFunction(() => 0, 'iiii');
    const controlledExit = mod.addFunction(() => {
      this.#exited = true;
      return 0;
    }, 'iiiiii');

    const rc = mod._ngSpice_Init(sendChar, sendStat, controlledExit, 0, 0, 0, 0);
    if (rc !== 0) throw new Error(`ngSpice_Init devolvió ${rc}`);
    this.#mod = mod;
  }

  async load(input: SpiceInput): Promise<readonly Diagnostic[]> {
    const mod = this.#require();
    const problems = validateNetlist(input.netlist);
    if (problems.length > 0) return problems;

    this.#resetLog();
    this.#command('destroy all');
    const lines = input.netlist.replace(/\r\n?/g, '\n').split('\n');
    const ptrs = lines.map((l) => this.#cstr(l));
    const arr = mod._malloc((ptrs.length + 1) * 4);
    ptrs.forEach((p, i) => (mod.HEAPU32[(arr >> 2) + i] = p));
    mod.HEAPU32[(arr >> 2) + ptrs.length] = 0;
    const rc = mod._ngSpice_Circ(arr);
    ptrs.forEach((p) => mod._free(p));
    mod._free(arr);

    if (rc !== 0 || this.#errors.length > 0 || this.#exited) {
      this.#loaded = false;
      return [engineDiagnostic('NETLIST_REJECTED', 'ngspice no pudo cargar el circuito.', this.#errors.join('\n'))];
    }
    this.#loaded = true;
    return [];
  }

  run(_request: RunRequest): AsyncIterable<SimulationEvent<SpiceResult>> {
    // ngspice se ejecuta de forma síncrona: los eventos se calculan al iterar.
    return toAsyncIterable(this.#execute());
  }

  *#execute(): Generator<SimulationEvent<SpiceResult>> {
    if (!this.#loaded) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'No hay un circuito cargado.' } };
      return;
    }
    this.#resetLog();
    const before = this.#currentPlotName();
    const rc = this.#command('run');
    const after = this.#currentPlotName();
    if (after === before) this.#errors.push('ngspice no generó resultados nuevos.');
    for (const entry of this.#log) yield { type: 'log', ...entry };
    if (rc !== 0 || this.#errors.length > 0 || this.#exited) {
      yield { type: 'error', error: { code: 'RUN_FAILED', message: 'ngspice no pudo completar el análisis.', detail: this.#errors.join('\n') } };
      return;
    }
    yield { type: 'done', result: this.#readCurrentPlot() };
  }

  stop(): void {
    // En modo síncrono, una ejecución no se puede interrumpir desde dentro; el
    // cliente aplica el límite de tiempo terminando el Worker.
  }

  async dispose(): Promise<void> {
    if (this.#mod) this.#command('destroy all');
    this.#mod = null;
    this.#loaded = false;
  }

  #onOutput(raw: string): void {
    const isErr = raw.startsWith('stderr ');
    const text = raw.replace(/^std(out|err) /, '');
    if (isErr && BENIGN_STDERR.some((re) => re.test(text))) return;
    this.#log.push({ stream: isErr ? 'stderr' : 'stdout', text });
    if (isErr && FATAL_STDERR.test(text)) this.#errors.push(text);
  }

  #require(): NgspiceModule {
    if (!this.#mod) throw new Error('El motor ngspice no está inicializado.');
    if (this.#exited) throw new Error('ngspice terminó de forma inesperada; reinicia el motor.');
    return this.#mod;
  }

  #resetLog(): void {
    this.#log = [];
    this.#errors = [];
  }

  #cstr(s: string): number {
    const mod = this.#require();
    const len = mod.lengthBytesUTF8(s) + 1;
    const ptr = mod._malloc(len);
    mod.stringToUTF8(s, ptr, len);
    return ptr;
  }

  #command(cmd: string): number {
    const mod = this.#require();
    const p = this.#cstr(cmd);
    try {
      return mod._ngSpice_Command(p);
    } finally {
      mod._free(p);
    }
  }

  #currentPlotName(): string {
    const mod = this.#require();
    return mod.UTF8ToString(mod._ngSpice_CurPlot());
  }

  #readCurrentPlot(): SpiceResult {
    const mod = this.#require();
    const plotPtr = mod._ngSpice_CurPlot();
    const plot = mod.UTF8ToString(plotPtr);
    const listPtr = mod._ngSpice_AllVecs(plotPtr);
    const vectors: Record<string, SpiceVector> = {};
    for (let i = 0; ; i++) {
      const namePtr = mod.HEAPU32[(listPtr >> 2) + i] ?? 0;
      if (namePtr === 0) break;
      const name = mod.UTF8ToString(namePtr);
      const full = this.#cstr(`${plot}.${name}`);
      const info = mod._ngGet_Vec_Info(full);
      mod._free(full);
      if (info === 0) continue;
      const u32 = (off: number): number => mod.HEAPU32[(info + off) >> 2] ?? 0;
      const length = Math.min(mod.HEAP32[(info + VI.length) >> 2] ?? 0, this.#maxPoints);
      const flags = mod.HEAP32[(info + VI.flags) >> 2] ?? 0;
      const real = new Float64Array(length);
      let imag: Float64Array | undefined;
      const realPtr = u32(VI.realdata);
      const compPtr = u32(VI.compdata);
      if ((flags & VF_COMPLEX) !== 0 && compPtr !== 0) {
        imag = new Float64Array(length);
        const base = compPtr >> 3;
        for (let k = 0; k < length; k++) {
          real[k] = mod.HEAPF64[base + 2 * k] ?? Number.NaN;
          imag[k] = mod.HEAPF64[base + 2 * k + 1] ?? Number.NaN;
        }
      } else if (realPtr !== 0) {
        real.set(mod.HEAPF64.subarray(realPtr >> 3, (realPtr >> 3) + length));
      }
      const key = name.toLowerCase();
      vectors[key] = imag ? { name: key, real, imag } : { name: key, real };
    }
    return { plot, vectors };
  }
}

function engineDiagnostic(code: string, message: string, detail: string): Diagnostic {
  return { source: 'engine', severity: 'error', code, message, ...(detail ? { hint: detail } : {}), targets: [] };
}

/**
 * Rechaza construcciones que permitirían a una netlist importada ejecutar comandos
 * o leer archivos: bloques `.control`, `.include`/`.lib` (sistema de archivos
 * virtual) y cualquier directiva fuera de la lista permitida.
 */
export function validateNetlist(netlist: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const lines = netlist.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, i) => {
    if (i === 0) return; // la primera línea de una netlist SPICE es siempre el título
    const t = line.trim().toLowerCase();
    if (!t.startsWith('.')) return;
    const directive = t.split(/\s+/)[0] ?? '';
    if (!ALLOWED_DOT.has(directive)) {
      out.push({
        source: 'engine',
        severity: 'error',
        code: 'DIRECTIVE_NOT_ALLOWED',
        message: `La directiva ${directive} no está permitida en el simulador.`,
        targets: [{ line: i + 1 }],
      });
    }
  });
  if (!lines.some((l) => l.trim().toLowerCase() === '.end')) {
    out.push({ source: 'engine', severity: 'error', code: 'MISSING_END', message: 'La netlist debe terminar con .end.', targets: [] });
  }
  return out;
}
