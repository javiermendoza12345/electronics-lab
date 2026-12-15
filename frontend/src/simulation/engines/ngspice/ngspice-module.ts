/**
 * Tipos mínimos del módulo Emscripten generado por engines-build/ngspice
 * (ngspice.mjs + ngspice.wasm). Solo se declara lo que el motor usa.
 */
export interface NgspiceModule {
  _ngSpice_Init(sendChar: number, sendStat: number, controlledExit: number, sendData: number, sendInitData: number, bgThreadRunning: number, userData: number): number;
  _ngSpice_Circ(lines: number): number;
  _ngSpice_Command(command: number): number;
  _ngSpice_CurPlot(): number;
  _ngSpice_AllVecs(plot: number): number;
  _ngGet_Vec_Info(name: number): number;
  _malloc(size: number): number;
  _free(ptr: number): void;
  addFunction(fn: (...args: number[]) => number, signature: string): number;
  UTF8ToString(ptr: number): string;
  stringToUTF8(str: string, ptr: number, maxBytes: number): void;
  lengthBytesUTF8(str: string): number;
  HEAPF64: Float64Array;
  HEAPU32: Uint32Array;
  HEAP32: Int32Array;
}

export interface NgspiceModuleOptions {
  locateFile?: (path: string, prefix: string) => string;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
  wasmBinary?: ArrayBuffer | Uint8Array;
}

export type NgspiceFactory = (options?: NgspiceModuleOptions) => Promise<NgspiceModule>;
